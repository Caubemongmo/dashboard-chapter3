// Kiểm tra giao diện trong Edge/Chrome thật, mở thẳng dist/index.html: node tests/browser.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { launch, until } = require('./cdp.cjs');

const URL = process.env.DASHBOARD_TEST_URL || pathToFileURL(path.join(__dirname, '../dist/index.html')).href;
const text = (sel) => document.querySelector(sel).textContent;
/** Đổi một ô điều khiển như người dùng: gán giá trị rồi phát sự kiện. */
const change = (id, value) => {
  const e = document.getElementById(id);
  if (e.type === 'checkbox') e.checked = value; else e.value = value;
  e.dispatchEvent(new Event(e.type === 'range' || e.type === 'text' ? 'input' : 'change', { bubbles: true }));
};
const click = (sel) => document.querySelector(sel).click();

/** Thao tác như người dùng: xem, rê chuột, bấm, gõ phím, lọc, tải CSV. */
const interactions = async (page) => {
  // Mặc định: 81 hãng, Emirates, ngưỡng 10, sáu thẻ điểm có CI
  assert.equal(await page.run(() => document.querySelectorAll('#airlineSelect option').length), 81);
  assert.match(await page.run(text, '#dataLabel'), /^61\.183 review của 81 hãng bay/);
  assert.equal(await page.run(text, '#minimumValue'), '10');
  assert.equal(await page.run(text, '#kpiPeers'), '80');
  assert.match(await page.run(text, '#profileSentence'), /^Mạnh nhất ở giải trí \(hạng 1\/80\), yếu nhất ở phục vụ trên khoang \(hạng 40\/81\)/);
  assert.equal(await page.run(text, '#profileChips'), '▲ 5 tiêu chí cao hơn trung vị● 1 chưa khác rõ trung vị');
  assert.deepEqual(await page.run(() => [...document.querySelectorAll('.score')].map((s) => s.querySelector('.score-value').textContent + s.querySelector('.score-ci').textContent)),
    ['3,49 / 5CI 95% 3,43–3,55', '3,21 / 5CI 95% 3,13–3,28', '3,29 / 5CI 95% 3,23–3,36', '4,05 / 5CI 95% 4,00–4,11', '3,13 / 5CI 95% 3,04–3,22', '3,32 / 5CI 95% 3,25–3,39']);
  assert.equal(await page.run(() => document.querySelectorAll('#mainChart .mark').length), 5 * 81 + 80);
  assert.equal(await page.run(() => document.querySelectorAll('.likert-group').length), 6);

  // Màn hình laptop: biểu đồ nằm trong màn hình đầu, bảng không bị cắt cột
  assert.ok(await page.run(() => document.getElementById('mainChart').getBoundingClientRect().top) < 520, 'biểu đồ chính bị đẩy xuống dưới màn hình đầu');
  assert.ok(await page.run(() => { const t = document.querySelector('.table-scroll'); return t.scrollWidth <= t.clientWidth; }), 'bảng bị cắt cột');

  // Rê chuột và nhấn chấm bằng chuột thật
  await page.run(click, '#reset');
  const at = await page.run(() => { const e = document.querySelector('#mainChart [data-key="seat_comfort"][data-id="Singapore Airlines"] .dot'); e.scrollIntoView({ block: 'center' }); const b = e.getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; });
  await page.mouse(...at);
  assert.match(await page.run(text, '#tooltip'), /^Singapore AirlinesGhế ngồiĐiểm TB 3,83 · CI 95% 3,76–3,90Hạng 8\/81/);
  assert.equal(await page.run(() => document.getElementById('tooltip').hidden), false);
  await page.mouse(...at, true);
  assert.equal(await page.run(() => document.getElementById('airlineSelect').value), 'Singapore Airlines');

  // Bàn phím: mỗi cột một điểm dừng Tab; mũi tên lên tới hãng xếp trên, Enter để chọn
  assert.equal(await page.run(() => document.querySelectorAll('#mainChart .mark[tabindex="0"]').length), 6);
  await page.run(() => document.querySelector('#mainChart .mark[tabindex="0"]').focus());
  await page.key('ArrowUp', 38);
  assert.match(await page.run(text, '#tooltip'), /^Aegean Airlines.*Hạng 7\/81/);
  await page.key('Enter', 13, '\r');
  assert.equal(await page.run(() => document.getElementById('airlineSelect').value), 'Aegean Airlines');
  assert.equal(await page.run(() => document.activeElement.dataset.id), 'Aegean Airlines');

  // Quá ít lượt chấm: không kết luận, không vẽ CI rộng bằng 0 (Finnair hạng First chỉ có 2 lượt, cùng điểm 4)
  await page.run(click, '#reset');
  await page.run(change, 'cabinSelect', await page.run(() => [...document.getElementById('cabinSelect').options].find((o) => o.text === 'First Class').value));
  await page.run(change, 'airlineSelect', 'Finnair');
  assert.match(await page.run(text, '.score'), /chưa tính được CI.*Dưới ngưỡng/);
  await page.run(change, 'minimum', '0');
  assert.match(await page.run(text, '.score'), /chưa tính được CI.*Chưa đủ dữ liệu để kết luận/);

  // Không còn hãng nào đủ ngưỡng
  await page.run(change, 'minimum', '18');
  assert.equal(await page.run(() => document.getElementById('emptyChart').checkVisibility()), true);
  await page.run(click, '#reset');
  assert.equal(await page.run(() => document.getElementById('emptyChart').checkVisibility()), false);
  assert.equal(await page.run(() => document.getElementById('airlineSelect').value), 'Emirates');

  // Bảng: tìm, sắp xếp, rồi tải tệp CSV thật và đọc lại
  await page.run(change, 'tableSearch', 'qatar');
  assert.equal(await page.run(() => document.querySelectorAll('#rankingBody tr').length), 1);
  await page.run(change, 'tableSearch', '');
  await page.run(click, '[data-sort="entertainment"]');
  assert.match(await page.run(text, '#rankingBody tr'), /^1Emirates1\.763.*4,054,00–4,11/);
  await page.run(click, '#exportButton');
  const file = path.join(page.downloads, 'airline-peer-summary.csv');
  await until(() => fs.existsSync(file) && fs.statSync(file).size > 0, 'tệp CSV');
  const table = (t) => t.replace(/^\ufeff/, '').trim().split(/\r?\n/).map((l) => l.split(',').map((c) => c.replace(/^"|"$/g, '')));
  const csv = fs.readFileSync(file, 'utf8'), [head, ...rows] = table(csv);
  assert.equal(csv.charCodeAt(0), 0xfeff, 'cần BOM để Excel đọc đúng UTF-8');
  assert.equal(rows.length, 81);
  const emirates = rows.find((r) => r[0] === 'Emirates'), value = (k) => emirates[head.indexOf(k)];
  assert.deepEqual([value('reviews'), value('rank_entertainment')], ['1763', '1']);
  // Điểm và số lượt chấm trong tệp tải về phải bằng kết quả pandas tính độc lập
  const pandas = table(fs.readFileSync(path.join(__dirname, '../data/processed/airline_category_summary.csv'), 'utf8')).filter((r) => r[0] === 'Emirates');
  assert.equal(pandas.length, 6);
  for (const [, key, mean, count] of pandas) assert.deepEqual([value(key), value(key + '_n')], [(+mean).toFixed(4), count], key);

  // Không tràn ngang ở các cỡ màn hình
  for (const width of [375, 768, 1024, 1366, 1920]) {
    await page.resize(width, 900);
    await page.run(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    assert.ok(await page.run(() => document.documentElement.scrollWidth <= innerWidth), `trang tràn ngang ở ${width}px`);
  }

  await page.run(click, '#helpButton');
  assert.equal(await page.run(() => document.getElementById('helpDialog').open), true);
};

/** Bố cục đúng với cả 81 hãng. */
const layout = async (page) => {
  // Với mọi hãng: nhãn và vạch CI của hãng đang xem không bị chấm xám che, nhãn không tràn sang cột bên
  const overlaps = await page.run(() => {
    const bad = [], g = groups();
    // Khung chữ của trình duyệt cao hơn nét chữ khoảng 3px ở mỗi phía, nên chỉ tính khi lấn quá 2,5px
    const hit = (a, b) => Math.min(a.right - b.left, b.right - a.left, a.bottom - b.top, b.bottom - a.top) > 2.5;
    for (const a of airlines) {
      state.selected = a.id;
      drawChart(g, a);
      const own = [...document.querySelectorAll('#mainChart .halo, #mainChart path')].map((e) => e.getBoundingClientRect());
      for (const m of document.querySelectorAll('#mainChart .mark')) {
        const box = m.querySelector('.dot').getBoundingClientRect();
        if (m.dataset.id !== a.id && own.some((b) => hit(b, box))) bad.push(`${a.id}: chấm ${m.dataset.key}/${m.dataset.id}`);
      }
      const seps = [...document.querySelectorAll('#mainChart line')].filter((l) => l.getAttribute('x1') === l.getAttribute('x2')).map((l) => l.getBoundingClientRect().left);
      for (const b of own) for (const x of seps) if (b.left < x && x < b.right) bad.push(`${a.id}: nhãn tràn cột`);
    }
    return bad;
  });
  assert.deepEqual(overlaps, []);
};

/** Không lỗi ở mọi bộ lọc. */
const filters = async (page) => {
  // Quét các bộ lọc, xoay vòng ngưỡng và kiểu biểu đồ: không lỗi, không có NaN/undefined trong hình
  const sweep = await page.run(() => {
    const bad = [], looks = [[0, 'jitter'], [4, 'unit'], [9, 'box'], [0, 'unit'], [4, 'box'], [9, 'jitter'], [0, 'box'], [4, 'jitter'], [9, 'unit']];
    let i = 0, slowest = 0;
    for (const cabin of [-1, ...DATA.cabins.keys()]) for (const traveller of [-1, 1]) for (const [from, to] of [[2002, 2019], [2010, 2010], [2002, 2004]]) {
      Object.assign(state, DEFAULTS, { cabin, traveller, from, to });
      recompute();
      for (let k = 0; k < 3; k++, i++) {
        const [minIdx, mode] = looks[i % looks.length], t = performance.now();
        Object.assign(state, { minIdx, mode, zero: i % 2 > 0, size: i % 4 > 1, selected: ['Emirates', 'Finnair', 'Spirit Airlines'][i % 3] });
        render();
        slowest = Math.max(slowest, performance.now() - t);
        if (/NaN|undefined|Infinity|null/.test(document.querySelector('main').innerHTML)) bad.push(JSON.stringify(state));
      }
    }
    return { bad, renders: i, slowest: Math.round(slowest) };
  });
  assert.deepEqual(sweep.bad, []);
  console.log(`  ${sweep.renders} lần vẽ qua các bộ lọc, chậm nhất ${sweep.slowest} ms`);
};

// Ba phần độc lập, mỗi phần một cửa sổ, chạy song song. Chỉ tính là đạt khi cả ba chạy đến cuối.
let finished = false;
process.on('exit', () => { if (!finished) { process.exitCode = 1; console.error('Chưa đạt: test không chạy đến cuối.'); } });
(async () => {
  const browser = await launch();
  const parts = await Promise.allSettled([interactions, layout, filters].map(async (steps) => {
    const page = await browser.page();
    await page.resize(1366, 768);
    await page.goto(URL);
    await steps(page);
    assert.deepEqual(page.errors, []);
  }));
  await browser.close();
  finished = true;
  const failed = parts.filter((p) => p.status === 'rejected');
  for (const p of failed) console.error(p.reason);
  if (failed.length) process.exitCode = 1; else console.log('Đạt: giao diện chạy đúng trong trình duyệt.');
})();

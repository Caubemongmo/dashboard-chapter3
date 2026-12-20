/* Giao diện dashboard: đọc trạng thái điều khiển, gọi DashboardStats, vẽ SVG/HTML. */
'use strict';

const S = DashboardStats;
const DATA = S.decode(SKYTRAX_DATA);
const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const STEPS = [1, 2, 3, 5, 10, 15, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2000];
const COUNT_BINS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2000, Infinity];
const LIKERT = ['#c8423b', '#ee9d93', '#d9dde3', '#8dbcf0', '#1f6fd1']; // 1 → 5 điểm, phân kỳ đỏ ↔ xanh, giữa xám
const C = { blue: '#1f6fd1', blueDark: '#0f4a96', band: '#e6eefa', median: '#5b7aa3', dot: '#a7b2c1', grid: '#edf0f4', axis: '#8794a6', ink: '#18263a', muted: '#56667c' };
const DEFAULTS = {
  selected: 'Emirates', minIdx: 4, size: false, zero: false, mode: 'jitter', funnel: 'seat_comfort',
  sort: 'seat_comfort', search: '', cabin: -1, traveller: -1, from: DATA.yearMin, to: DATA.yearMax,
};
const state = { ...DEFAULTS };
let airlines = [];   // tổng hợp theo nhóm so sánh hiện tại
let pooled = {};     // histogram gộp mọi review trong nhóm so sánh, theo tiêu chí

const fmt = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v)) ? '—'
  : v.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
const int = (v) => v.toLocaleString('vi-VN');
const esc = (v) => String(v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const minimum = () => STEPS[state.minIdx];
const metricOf = (key) => S.metrics.find((m) => m.key === key);
const digits = (key) => (key === 'recommend' ? 0 : key === 'overall' ? 1 : 2);
const fmtMetric = (key, v) => (v === null ? '—' : fmt(v, digits(key)) + (key === 'recommend' ? '%' : ''));
const fmtCI = (key, ci) => (!ci || ci.lo === null ? '—' : `${fmt(ci.lo, digits(key))}–${fmt(ci.hi, digits(key))}${key === 'recommend' ? '%' : ''}`);

function svg(parent, tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  parent.appendChild(e);
  return e;
}
function whisker(parent, x, y1, y2, color, width = 2, cap = 5) {
  svg(parent, 'line', { x1: x, y1, x2: x, y2, stroke: color, 'stroke-width': width });
  for (const yy of [y1, y2]) svg(parent, 'line', { x1: x - cap, y1: yy, x2: x + cap, y2: yy, stroke: color, 'stroke-width': width });
}
function message(text) { $('status').textContent = text; $('status').hidden = !text; }

/** So sánh CI 95% của hãng với trung vị nhóm: 'up' | 'down' | 'mid'. */
function verdict(a, key, median) {
  const ci = a.ci[key];
  if (!ci || ci.lo === null || median === null) return 'mid';
  if (ci.lo > median) return 'up';
  if (ci.hi < median) return 'down';
  return 'mid';
}

/* ---------- Dữ liệu theo nhóm so sánh ---------- */
function recompute() {
  airlines = S.aggregate(DATA, { cabin: state.cabin, traveller: state.traveller, from: state.from, to: state.to });
  pooled = {};
  for (const c of S.criteria) {
    pooled[c.key] = [0, 0, 0, 0, 0];
    for (const a of airlines) a.hist[c.key].forEach((x, i) => { pooled[c.key][i] += x; });
  }
  const byId = new Map(airlines.map((a) => [a.id, a]));
  for (const opt of $('airlineSelect').options) {
    const a = byId.get(opt.value);
    opt.textContent = `${opt.value} · ${a ? int(a.n) : 0} review`;
  }
}
function groups() {
  const g = {};
  for (const m of S.metrics) g[m.key] = S.eligible(airlines, m.key, minimum());
  return g;
}

/* ---------- Vẽ toàn bộ ---------- */
function render() {
  const g = groups(), sel = airlines.find((a) => a.id === state.selected);
  $('minimumValue').textContent = int(minimum());
  $('legendSelected').textContent = state.selected;
  for (const b of document.querySelectorAll('.segmented button')) b.setAttribute('aria-pressed', String(b.dataset.mode === state.mode));
  drawProfile(g, sel);
  drawChart(g, sel);
  drawScorecards(g, sel);
  drawFunnel(g, sel);
  drawLikert(sel);
  drawCounts(sel);
  drawTable(g);
  $('tooltip').hidden = true;
}

/* ---------- Hồ sơ hãng đang xem ---------- */
function drawProfile(g, sel) {
  const min = minimum(), qualified = airlines.filter((a) => a.n >= min);
  $('profileName').textContent = state.selected;
  $('kpiPeers').textContent = int(Math.max(0, qualified.length - (sel && sel.n >= min ? 1 : 0)));
  $('kpiPeersNote').textContent = `hãng khác đủ ${int(min)} review` + (airlines.length > qualified.length ? ` · ${int(airlines.length - qualified.length)} hãng bị loại` : '');
  if (!sel) {
    $('profileSentence').textContent = 'Hãng này không có review nào trong nhóm so sánh hiện tại. Hãy nới bộ lọc hạng ghế, loại khách hoặc năm.';
    $('profileChips').innerHTML = '';
    for (const id of ['kpiReviews', 'kpiOverall', 'kpiRecommend']) $(id).textContent = '—';
    $('kpiOverallCI').textContent = '/ 10'; $('kpiRecommendCI').textContent = '';
    return;
  }
  $('kpiReviews').textContent = int(sel.n);
  $('kpiOverall').textContent = fmt(sel.means.overall, 1);
  $('kpiOverallCI').textContent = `/ 10 · CI 95% ${fmtCI('overall', sel.ci.overall)}`;
  $('kpiRecommend').textContent = fmtMetric('recommend', sel.means.recommend);
  $('kpiRecommendCI').textContent = `review chọn “yes” · CI 95% ${fmtCI('recommend', sel.ci.recommend)}`;

  const rows = S.criteria.filter((c) => g[c.key].includes(sel)).map((c) => {
    const st = S.summary(g[c.key], c.key, sel.id);
    return { c, st, v: verdict(sel, c.key, st.median) };
  });
  const below = S.criteria.length - rows.length;
  if (!rows.length) {
    $('profileSentence').textContent = `Hãng chưa có tiêu chí nào đủ ${int(min)} lượt chấm, nên chưa xếp hạng được. Hãy giảm ngưỡng.`;
  } else {
    const best = rows.reduce((a, b) => (b.st.percentile > a.st.percentile ? b : a));
    const worst = rows.reduce((a, b) => (b.st.percentile < a.st.percentile ? b : a));
    const part = (r) => `<b>${r.c.vi.toLowerCase()}</b> (hạng ${r.st.rank}/${r.st.n})`;
    $('profileSentence').innerHTML = rows.length === 1
      ? `<b>${esc(sel.name)}</b> chỉ đủ lượt chấm để xếp hạng ở ${part(best)}.`
      : `<b>${esc(sel.name)}</b> mạnh nhất ở ${part(best)} và yếu nhất ở ${part(worst)} so với các hãng trong nhóm.`;
  }
  const count = (v) => rows.filter((r) => r.v === v).length;
  const chips = [];
  if (count('up')) chips.push(`<span class="chip up">▲ ${count('up')} tiêu chí cao hơn trung vị</span>`);
  if (count('mid')) chips.push(`<span class="chip">● ${count('mid')} ngang trung vị</span>`);
  if (count('down')) chips.push(`<span class="chip down">▼ ${count('down')} thấp hơn trung vị</span>`);
  if (below) chips.push(`<span class="chip">${below} tiêu chí dưới ngưỡng</span>`);
  $('profileChips').innerHTML = chips.join('');
}

/* ---------- 1 · Biểu đồ chính: jitter / unit histogram / box ---------- */
function drawChart(g, sel) {
  const chart = $('mainChart');
  chart.replaceChildren();
  const any = S.criteria.some((c) => g[c.key].length);
  chart.style.display = any ? 'block' : 'none';
  $('emptyChart').hidden = any;
  if (!any) { $('chartFootnote').textContent = ''; return; }

  const W = 1200, H = 540, left = 50, right = 56, top = 74, bottom = 506, cw = (W - left - right) / S.criteria.length;
  chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const plotted = S.criteria.flatMap((c) => g[c.key].map((a) => a.means[c.key]));
  if (sel) S.criteria.forEach((c) => { if (sel.means[c.key] !== null) plotted.push(sel.ci[c.key].lo ?? sel.means[c.key]); });
  const lo = state.zero ? 0 : Math.max(1, Math.floor(Math.min(...plotted) * 2) / 2), hi = 5;
  const y = (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const mode = state.mode;

  const tickStep = hi - lo > 1.5 ? 0.5 : 0.25;
  for (let t = lo; t <= hi + 1e-9; t += tickStep) {
    svg(chart, 'line', { x1: left, y1: y(t), x2: W - right, y2: y(t), stroke: Number.isInteger(t) ? '#e3e8ef' : C.grid });
    svg(chart, 'text', { x: left - 10, y: y(t) + 4, 'text-anchor': 'end', fill: C.axis, 'font-size': 12 }, fmt(t, tickStep < 0.5 ? 2 : 1));
  }
  svg(chart, 'text', { x: 2, y: top - 14, fill: C.axis, 'font-size': 11.5 }, 'Điểm TB');
  const hover = svg(chart, 'g', { 'pointer-events': 'none' });

  S.criteria.forEach((c, k) => {
    const x0 = left + k * cw, center = x0 + cw / 2, grp = g[c.key];
    const st = S.summary(grp, c.key, state.selected);
    svg(chart, 'text', { x: center, y: 24, 'text-anchor': 'middle', fill: C.ink, 'font-size': 15, 'font-weight': 650 }, c.vi);
    svg(chart, 'text', { x: center, y: 44, 'text-anchor': 'middle', fill: C.axis, 'font-size': 12 }, `${c.label} · ${grp.length} hãng`);
    if (k > 0) svg(chart, 'line', { x1: x0, y1: 56, x2: x0, y2: bottom + 10, stroke: '#e3e8ef' });
    if (!grp.length) { svg(chart, 'text', { x: center, y: (top + bottom) / 2, 'text-anchor': 'middle', fill: C.axis, 'font-size': 12 }, 'Không có hãng đủ ngưỡng'); return; }

    if (mode !== 'box') {
      svg(chart, 'rect', { x: x0 + 8, y: y(st.q3), width: cw - 16, height: Math.max(1, y(st.q1) - y(st.q3)), fill: C.band });
      svg(chart, 'line', { x1: x0 + 8, y1: y(st.median), x2: x0 + cw - 8, y2: y(st.median), stroke: C.median, 'stroke-width': 1.5, 'stroke-dasharray': '5 4' });
    }
    if (k === S.criteria.length - 1 && mode !== 'box') {
      // Nhãn trực tiếp cho dải tứ phân vị ở lề phải, tránh chồng nhau
      const ym = y(st.median), y3 = Math.min(y(st.q3), ym - 14), y1 = Math.max(y(st.q1), ym + 14);
      for (const [yy, t] of [[y3, 'Q3'], [ym, 'Trung vị'], [y1, 'Q1']]) svg(chart, 'text', { x: W - right + 6, y: yy + 4, fill: C.median, 'font-size': 11.5 }, t);
    }

    const maxCount = Math.max(...grp.map((a) => a.counts[c.key]));
    const sized = (a, base) => (state.size ? Math.max(2.5, Math.sqrt(a.counts[c.key] / maxCount) * 15) : base);
    const eligibleSel = sel && grp.includes(sel);
    let selX = center;

    if (mode === 'jitter') {
      const others = grp.filter((a) => a.id !== state.selected).sort((a, b) => b.counts[c.key] - a.counts[c.key]);
      for (const a of others) point(chart, hover, y, a, c, grp, center + (S.hash(a.id + ':' + c.key) - 0.5) * cw * 0.76, sized(a, 4.3), false);
    } else if (mode === 'unit') {
      const bins = new Map();
      for (const a of grp) {
        const b = Math.floor((a.means[c.key] - lo) / 0.1 + 1e-9);
        if (!bins.has(b)) bins.set(b, []);
        bins.get(b).push(a);
      }
      const pxPerBin = (bottom - top) / ((hi - lo) / 0.1), r = Math.max(2.4, Math.min(4.8, pxPerBin / 2 - 0.6));
      for (const [b, list] of bins) {
        list.sort((p, q) => p.means[c.key] - q.means[c.key]);
        const step = Math.min(2 * r + 1.6, (cw - 26) / list.length);
        list.forEach((a, j) => {
          const xx = x0 + 13 + r + j * step;
          if (a.id === state.selected) selX = xx;
          else point(chart, hover, y, a, c, grp, xx, r, false, y(lo + (b + 0.5) * 0.1));
        });
      }
    } else {
      const vals = grp.map((a) => a.means[c.key]), iqr = st.q3 - st.q1;
      const inside = vals.filter((v) => v >= st.q1 - 1.5 * iqr - 1e-10 && v <= st.q3 + 1.5 * iqr + 1e-10);
      const wlo = Math.min(...inside), whi = Math.max(...inside), bx = center - cw * 0.22, bw = cw * 0.44;
      whisker(chart, bx + bw / 2, y(wlo), y(whi), '#9fb3cb', 1.6, 12);
      svg(chart, 'rect', { x: bx, y: y(st.q3), width: bw, height: Math.max(2, y(st.q1) - y(st.q3)), fill: '#d3e1f3', stroke: '#9fb3cb', rx: 3 });
      svg(chart, 'line', { x1: bx, y1: y(st.median), x2: bx + bw, y2: y(st.median), stroke: '#40648d', 'stroke-width': 2.2 });
      grp.filter((a) => a.id !== state.selected && (a.means[c.key] < wlo - 1e-10 || a.means[c.key] > whi + 1e-10))
        .forEach((a) => point(chart, hover, y, a, c, grp, center + (S.hash(a.id + c.key) - 0.5) * 30, 4.3, false));
    }

    // Hãng đang xem: chấm xanh + khoảng tin cậy 95% + nhãn trực tiếp
    if (sel && sel.means[c.key] !== null) {
      const v = sel.means[c.key], yy = mode === 'unit' && eligibleSel ? y(lo + (Math.floor((v - lo) / 0.1 + 1e-9) + 0.5) * 0.1) : y(v);
      const ci = sel.ci[c.key];
      if (eligibleSel) {
        if (ci.lo !== null) whisker(chart, selX, y(ci.hi), y(ci.lo), C.blueDark, 2, 6);
        const r = state.size && mode === 'jitter' ? Math.max(6, sized(sel, 9)) : 8.5;
        point(chart, hover, y, sel, c, grp, selX, r, true, yy);
        const lx = mode === 'unit' ? x0 + cw - 10 : selX + r + 8, anchor = mode === 'unit' ? 'end' : 'start';
        svg(chart, 'text', { x: lx, y: yy - 2, 'text-anchor': anchor, fill: C.blueDark, 'font-size': 15, 'font-weight': 700, class: 'halo', 'pointer-events': 'none' }, fmt(v, 2));
        svg(chart, 'text', { x: lx, y: yy + 14, 'text-anchor': anchor, fill: C.muted, 'font-size': 11.5, class: 'halo', 'pointer-events': 'none' }, `hạng ${st.rank}/${st.n}`);
      } else {
        svg(chart, 'circle', { cx: center, cy: yy, r: 8, fill: '#fff', stroke: C.blue, 'stroke-width': 2, 'stroke-dasharray': '3 3' });
        svg(chart, 'text', { x: center + 14, y: yy + 4, fill: C.blueDark, 'font-size': 12, class: 'halo' }, `${fmt(v, 2)} · dưới ngưỡng`);
      }
    }
  });
  chart.appendChild(hover); // lớp CI khi rê chuột luôn nằm trên cùng

  $('chartDescription').textContent = {
    jitter: 'Mỗi chấm xám là điểm trung bình của một hãng; vị trí ngang chỉ để tách các chấm. Chấm xanh là hãng đang xem, vạch dọc qua chấm là khoảng tin cậy 95%.',
    unit: 'Mỗi chấm là một hãng, xếp vào khoảng điểm rộng 0,1. Hàng càng dài thì càng nhiều hãng có mức điểm đó.',
    box: 'Hộp là nửa giữa các hãng (Q1–Q3), vạch đậm là trung vị, râu kéo tới 1,5·IQR. Chỉ hãng nằm ngoài râu được vẽ riêng.',
  }[mode];
  $('chartFootnote').textContent = `Thang chấm 1–5; trục hiển thị ${fmt(lo, 1)}–5${state.zero ? ' (bắt đầu từ 0 nên các chấm bị dồn lại, như Hình 3.10)' : ''}. `
    + `Mỗi cột chỉ gồm hãng có từ ${int(minimum())} lượt chấm ở tiêu chí đó. `
    + (state.size && mode === 'jitter' ? 'Diện tích chấm tỷ lệ số lượt chấm (Hình 3.3). ' : '')
    + 'Rê chuột lên một chấm để xem khoảng tin cậy của hãng đó, nhấn để chọn hãng.';
}

function point(chart, hover, y, a, c, grp, x, r, selected, yy = y(a.means[c.key])) {
  const gEl = svg(chart, 'g', { class: 'mark', tabindex: 0, role: 'button', 'aria-label': `${a.name}, ${c.vi}: ${fmt(a.means[c.key])}, ${a.counts[c.key]} lượt chấm. Nhấn để chọn.` });
  svg(gEl, 'circle', { cx: x, cy: yy, r: r + 4, fill: 'transparent' }); // vùng rê chuột rộng hơn chấm
  svg(gEl, 'circle', {
    cx: x, cy: yy, r, class: 'dot',
    fill: selected ? C.blue : C.dot, 'fill-opacity': selected ? 1 : 0.75, stroke: '#fff', 'stroke-width': selected ? 2.5 : 1,
  });
  const enter = (ev) => {
    hover.replaceChildren();
    const ci = a.ci[c.key];
    if (!selected && ci.lo !== null) whisker(hover, x, y(ci.hi), y(ci.lo), '#33475f', 1.6, 5);
    if (!selected) svg(hover, 'circle', { cx: x, cy: yy, r: r + 1, fill: '#56667c', stroke: '#fff', 'stroke-width': 1.5 });
    showTooltip(a, c, grp, ev);
  };
  const leave = () => { hover.replaceChildren(); $('tooltip').hidden = true; };
  gEl.addEventListener('pointerenter', enter);
  gEl.addEventListener('pointermove', (ev) => placeTooltip(ev.clientX, ev.clientY));
  gEl.addEventListener('pointerleave', leave);
  gEl.addEventListener('focus', () => { const b = gEl.getBoundingClientRect(); enter({ clientX: b.right, clientY: b.top }); });
  gEl.addEventListener('blur', leave);
  gEl.addEventListener('click', () => select(a.id));
  gEl.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(a.id); } });
}

function showTooltip(a, c, grp, ev) {
  const st = S.summary(grp, c.key, a.id);
  $('tooltip').innerHTML = `<strong>${esc(a.name)}</strong><span class="muted">${c.vi}</span><br>`
    + `Điểm TB <b>${fmt(st.score, 2)}</b> · CI 95% ${fmtCI(c.key, a.ci[c.key])}<br>`
    + (st.rank ? `Hạng ${st.rank}/${st.n} · percentile ${fmt(st.percentile, 0)}<br>` : '')
    + `${int(a.counts[c.key])} lượt chấm · ${int(a.n)} review<br>`
    + `<span class="muted">${a.id === state.selected ? 'Hãng đang xem' : 'Nhấn để chọn hãng này'}</span>`;
  $('tooltip').hidden = false;
  placeTooltip(ev.clientX, ev.clientY);
}
function placeTooltip(x, y) {
  const t = $('tooltip'), r = t.getBoundingClientRect();
  t.style.left = Math.max(8, Math.min(x + 16, innerWidth - r.width - 10)) + 'px';
  t.style.top = Math.max(8, Math.min(y + 16, innerHeight - r.height - 10)) + 'px';
}

/* ---------- Thẻ điểm dưới biểu đồ chính ---------- */
function drawScorecards(g, sel) {
  $('metricCards').innerHTML = S.criteria.map((c) => {
    const grp = g[c.key], st = S.summary(grp, c.key, state.selected), ok = sel && grp.includes(sel);
    const name = `<div class="score-name">${c.vi}</div>`;
    if (!sel || sel.means[c.key] === null) return `<div class="score">${name}<div class="score-value">—</div><div class="verdict off">Không có lượt chấm</div></div>`;
    const head = `${name}<div class="score-value">${fmt(sel.means[c.key])} <small>/ 5</small></div><div class="score-ci">CI 95%: ${fmtCI(c.key, sel.ci[c.key])}</div>`;
    if (!ok) return `<div class="score">${head}<div class="verdict off">Dưới ngưỡng: ${int(sel.counts[c.key])} lượt chấm, không xếp hạng</div></div>`;
    const v = verdict(sel, c.key, st.median);
    const text = { up: '▲ Cao hơn trung vị', down: '▼ Thấp hơn trung vị', mid: '● Ngang trung vị' }[v];
    return `<div class="score">${head}`
      + `<div class="score-rank"><span>Hạng <b>${st.rank}</b>/${st.n}</span><span>Percentile <b>${fmt(st.percentile, 0)}</b></span></div>`
      + `<div class="pbar" title="Percentile ${fmt(st.percentile, 0)}"><i style="width:${st.percentile}%"></i><span class="mid"></span></div>`
      + `<div class="verdict ${v}">${text} (${fmt(st.median)})</div></div>`;
  }).join('');
}

/* ---------- 2 · Biểu đồ phễu: điểm theo số lượt chấm ---------- */
function drawFunnel(g, sel) {
  const chart = $('funnelChart'), key = state.funnel, c = metricOf(key), grp = g[key];
  chart.replaceChildren();
  const W = 1200, H = 420, left = 56, right = 170, top = 18, bottom = 370;
  chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const ps = S.histStats(pooled[key]);
  if (!grp.length || ps.sd === null) {
    svg(chart, 'text', { x: W / 2, y: H / 2, 'text-anchor': 'middle', fill: C.axis, 'font-size': 13 }, 'Không có hãng đủ ngưỡng ở tiêu chí này.');
    $('funnelNote').textContent = '';
    return;
  }
  const pts = [...grp];
  if (sel && !grp.includes(sel) && sel.counts[key] > 0) pts.push(sel);
  const nMin = Math.max(1, Math.min(...pts.map((a) => a.counts[key]))), nMax = Math.max(...pts.map((a) => a.counts[key]));
  // Trục log bao sát dữ liệu (thêm ~20% mỗi đầu) thay vì làm tròn tới lũy thừa 10
  const lx0 = Math.log10(Math.max(1, nMin / 1.25)), lx1 = Math.max(lx0 + 0.5, Math.log10(nMax * 1.25));
  const x = (n) => left + ((Math.log10(n) - lx0) / (lx1 - lx0)) * (W - left - right);
  const lim = (n, z) => [ps.mean - (z * ps.sd) / Math.sqrt(n), ps.mean + (z * ps.sd) / Math.sqrt(n)];
  const n0 = 10 ** lx0, n1 = 10 ** lx1;
  const vals = pts.map((a) => a.means[key]);
  const [l998] = lim(Math.max(nMin, 2), 3.09);
  const ylo = Math.max(1, Math.floor(Math.min(...vals, l998) * 2) / 2), yhi = Math.min(5, Math.ceil(Math.max(...vals, lim(Math.max(nMin, 2), 3.09)[1]) * 2) / 2);
  const y = (v) => bottom - ((Math.min(yhi, Math.max(ylo, v)) - ylo) / (yhi - ylo)) * (bottom - top);

  for (let t = ylo; t <= yhi + 1e-9; t += 0.5) {
    svg(chart, 'line', { x1: left, y1: y(t), x2: W - right, y2: y(t), stroke: C.grid });
    svg(chart, 'text', { x: left - 10, y: y(t) + 4, 'text-anchor': 'end', fill: C.axis, 'font-size': 12 }, fmt(t, 1));
  }
  for (let p = Math.floor(lx0); p <= Math.ceil(lx1); p++) for (const m of [1, 2, 5]) {
    const n = m * 10 ** p;
    if (n < n0 || n > n1) continue;
    svg(chart, 'line', { x1: x(n), y1: top, x2: x(n), y2: bottom, stroke: m === 1 ? '#e3e8ef' : C.grid });
    svg(chart, 'text', { x: x(n), y: bottom + 18, 'text-anchor': 'middle', fill: C.axis, 'font-size': 12 }, int(n));
  }
  svg(chart, 'text', { x: (left + W - right) / 2, y: bottom + 40, 'text-anchor': 'middle', fill: C.muted, 'font-size': 12.5 }, 'Số lượt chấm của hãng (thang log)');
  svg(chart, 'text', { x: 2, y: top - 4, fill: C.axis, 'font-size': 11.5 }, 'Điểm TB');

  // Vùng phễu 95% (tô) và đường 99,8% (gạch)
  const steps = 80, ns = Array.from({ length: steps + 1 }, (_, i) => 10 ** (lx0 + ((lx1 - lx0) * i) / steps));
  const upper95 = ns.map((n) => `${x(n)},${y(lim(n, 1.96)[1])}`), lower95 = ns.map((n) => `${x(n)},${y(lim(n, 1.96)[0])}`).reverse();
  svg(chart, 'polygon', { points: [...upper95, ...lower95].join(' '), fill: C.band });
  for (const side of [0, 1]) {
    svg(chart, 'polyline', { points: ns.map((n) => `${x(n)},${y(lim(n, 3.09)[side])}`).join(' '), fill: 'none', stroke: C.median, 'stroke-width': 1.2, 'stroke-dasharray': '5 4' });
  }
  svg(chart, 'line', { x1: left, y1: y(ps.mean), x2: W - right, y2: y(ps.mean), stroke: C.median, 'stroke-width': 1.6 });
  const ex = W - right + 8;
  svg(chart, 'text', { x: ex, y: y(ps.mean) + 4, fill: C.median, 'font-size': 12, 'font-weight': 600 }, `TB chung ${fmt(ps.mean)}`);
  svg(chart, 'text', { x: ex, y: Math.min(y(lim(n1, 3.09)[1]), y(ps.mean) - 16) + 4, fill: C.median, 'font-size': 11.5 }, 'Phễu 95% / 99,8%');

  const hover = svg(chart, 'g', { 'pointer-events': 'none' });
  const yFor = (a) => y(a.means[key]);
  const order = pts.filter((a) => a.id !== state.selected);
  for (const a of order) point(chart, hover, y, a, c, grp, x(Math.max(a.counts[key], n0)), 5, false, yFor(a));
  // Nhãn trực tiếp cho hãng cao nhất và thấp nhất
  const top1 = grp.reduce((p, q) => (q.means[key] > p.means[key] ? q : p)), bot1 = grp.reduce((p, q) => (q.means[key] < p.means[key] ? q : p));
  for (const a of [top1, bot1]) {
    if (a.id === state.selected) continue;
    const xx = x(a.counts[key]), right_ = xx > (W - right) * 0.8;
    svg(chart, 'text', { x: xx + (right_ ? -9 : 9), y: yFor(a) + 4, 'text-anchor': right_ ? 'end' : 'start', fill: C.muted, 'font-size': 11.5, class: 'halo' }, a.name);
  }
  if (sel && sel.counts[key] > 0) {
    const xx = x(sel.counts[key]), yy = yFor(sel), ci = sel.ci[key];
    if (ci.lo !== null) whisker(chart, xx, y(ci.hi), y(ci.lo), C.blueDark, 2, 6);
    point(chart, hover, y, sel, c, grp, xx, 8, true, yy);
    const right_ = xx > (W - right) * 0.8;
    svg(chart, 'text', { x: xx + (right_ ? -14 : 14), y: yy - 2, 'text-anchor': right_ ? 'end' : 'start', fill: C.blueDark, 'font-size': 14, 'font-weight': 700, class: 'halo' }, sel.name);
    svg(chart, 'text', { x: xx + (right_ ? -14 : 14), y: yy + 14, 'text-anchor': right_ ? 'end' : 'start', fill: C.muted, 'font-size': 11.5, class: 'halo' }, `${fmt(sel.means[key])} · ${int(sel.counts[key])} lượt chấm`);
  }
  chart.appendChild(hover);

  const out998 = grp.filter((a) => { const [l, h] = lim(a.counts[key], 3.09); return a.means[key] < l || a.means[key] > h; }).length;
  let selText = '';
  if (sel && sel.counts[key] > 0) {
    const [l, h] = lim(sel.counts[key], 1.96), v = sel.means[key];
    selText = v > h ? `${sel.name} nằm trên phễu 95%: cao hơn trung bình chung một cách rõ ràng.`
      : v < l ? `${sel.name} nằm dưới phễu 95%: thấp hơn trung bình chung một cách rõ ràng.`
        : `${sel.name} nằm trong phễu 95%: chưa đủ bằng chứng để nói hãng khác trung bình chung.`;
  }
  $('funnelNote').textContent = `${c.vi}: ${out998}/${grp.length} hãng nằm ngoài phễu 99,8%. ${selText} `
    + 'Phễu giả định các lượt chấm độc lập và cùng độ phân tán; review Skytrax là mẫu tự chọn nên kết quả chỉ mang tính tham khảo.';
}

/* ---------- 3 · Likert phân kỳ cho 6 tiêu chí ---------- */
function drawLikert(sel) {
  const rows = S.criteria.map((c) => {
    const own = sel ? sel.hist[c.key] : [0, 0, 0, 0, 0], all = pooled[c.key];
    const share = (h) => { const n = h.reduce((s, x) => s + x, 0); return { n, p: h.map((x) => (n ? x / n : 0)) }; };
    return { c, own: share(own), all: share(all) };
  });
  const side = (p) => Math.max(p[0] + p[1] + p[2] / 2, p[4] + p[3] + p[2] / 2);
  const maxSide = Math.max(0.5, ...rows.flatMap((r) => [side(r.own.p), side(r.all.p)]));
  const scale = 50 / maxSide; // % chiều rộng cho mỗi đơn vị tỷ lệ
  const bar = (p, who, n, cls) => {
    if (!n) return `<div class="likert-row"><div class="likert-track ${cls}"></div><span class="likert-who">không có dữ liệu</span></div>`;
    let x = 50 - (p[0] + p[1] + p[2] / 2) * scale;
    const segs = p.map((v, i) => {
      const s = `<span class="seg" style="left:${x}%;width:${v * scale}%;background:${LIKERT[i]}" title="${esc(who)} · ${i + 1} điểm: ${fmt(100 * v, 0)}%"></span>`;
      x += v * scale;
      return s;
    }).join('');
    return `<div class="likert-row"><div class="likert-track ${cls}">${segs}</div><span class="likert-who"><b>${fmt(100 * (p[3] + p[4]), 0)}%</b> 4–5đ</span></div>`;
  };
  $('likert').innerHTML = rows.map((r) => `<div class="likert-group"><div class="likert-name">${r.c.vi}<small>${esc(state.selected)} · ${int(r.own.n)} lượt<br>dưới: mọi review</small></div>`
    + bar(r.own.p, state.selected, r.own.n, '') + bar(r.all.p, 'Mọi review trong nhóm', r.all.n, 'peer') + '</div>').join('');
}

/* ---------- Histogram số review mỗi hãng (Hình 3.7) ---------- */
function drawCounts(sel) {
  const maxN = Math.max(0, ...airlines.map((a) => a.n));
  let bins = [];
  for (let i = 0; i < COUNT_BINS.length - 1; i++) {
    const a = COUNT_BINS[i], b = COUNT_BINS[i + 1] - 1;
    if (a > maxN) break;
    bins.push([a, b, airlines.filter((x) => x.n >= a && x.n <= b).length]);
  }
  const first = bins.findIndex((b) => b[2] > 0);
  if (first > 0) bins = bins.slice(first);
  const peak = Math.max(1, ...bins.map((b) => b[2]));
  $('countDistribution').innerHTML = '<div class="bars">' + bins.map(([a, b, n]) => {
    const has = sel && sel.n >= a && sel.n <= b;
    return `<div class="bar-row"><span>${b === Infinity ? int(a) + '+' : int(a) + '–' + int(b)} review</span>`
      + `<div class="bar-track"><div class="bar-fill ${has ? 'blue' : ''}" style="width:${(100 * n) / peak}%"></div></div>`
      + `<span class="bar-value">${n} hãng</span></div>`;
  }).join('') + '</div>'
    + `<p class="footnote">Trả lời câu hỏi của chương: đang so với bao nhiêu hãng, và mỗi hãng có bao nhiêu review phía sau điểm số. ${int(airlines.length)} hãng có review trong nhóm so sánh.</p>`;
}

/* ---------- 4 · Bảng xếp hạng ---------- */
function drawTable(g) {
  const min = minimum(), key = state.sort, grp = g[key];
  const q = state.search.trim().toLocaleLowerCase('vi');
  const rows = airlines.filter((a) => a.n >= min && a.name.toLocaleLowerCase('vi').includes(q))
    .sort((a, b) => {
      const ea = grp.includes(a), eb = grp.includes(b);
      if (ea !== eb) return ea ? -1 : 1;
      return (b.means[key] ?? -1) - (a.means[key] ?? -1) || a.name.localeCompare(b.name);
    });
  $('tableHead').innerHTML = '<th>Hạng</th><th>Hãng</th><th>Review</th>'
    + S.metrics.map((m) => `<th class="${m.key === key ? 'sorted' : ''}" data-sort="${m.key}" title="${m.vi} · nhấn để xếp">${m.label}${m.key === key ? ' ▼' : ''}</th>`).join('')
    + `<th>CI 95% (${metricOf(key).label})</th><th>Percentile</th>`;
  $('tableCaption').textContent = `Xếp theo ${metricOf(key).vi.toLowerCase()}. ${int(rows.length)} hãng có từ ${int(min)} review. Ô “—” là chỉ số có ít hơn ${int(min)} lượt chấm. Nhấn tiêu đề cột để đổi cách xếp, nhấn một hàng để chọn hãng.`;
  $('rankingBody').innerHTML = rows.map((a) => {
    const st = grp.includes(a) ? S.summary(grp, key, a.id) : null;
    return `<tr class="${a.id === state.selected ? 'selected' : ''}" data-select="${esc(a.id)}"><td>${st ? st.rank : '—'}</td>`
      + `<td><button data-select="${esc(a.id)}">${esc(a.name)}</button></td><td>${int(a.n)}</td>`
      + S.metrics.map((m) => `<td class="${m.key === key ? 'sorted' : ''}">${a.counts[m.key] >= min ? fmtMetric(m.key, a.means[m.key]) : '—'}</td>`).join('')
      + `<td class="ci">${st ? fmtCI(key, a.ci[key]) : '—'}</td><td>${st ? fmt(st.percentile, 1) : '—'}</td></tr>`;
  }).join('');
  $('tableEmpty').hidden = rows.length > 0;
  $('exportButton').disabled = !rows.length;
}

function exportTable() {
  const min = minimum(), g = groups(), key = state.sort, grp = g[key];
  const cell = (v) => { let s = String(v); if (/^[=+@\-\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const num = (v) => (v === null ? '' : v.toFixed(4));
  const lines = [['airline', 'reviews', ...S.metrics.flatMap((m) => [m.key, m.key + '_n', m.key + '_ci95_lo', m.key + '_ci95_hi']),
    'rank_' + key, 'percentile_' + key, 'min_ratings', 'cabin', 'traveller_type', 'year_from', 'year_to']];
  const cabin = state.cabin < 0 ? 'All' : DATA.cabins[state.cabin], trav = state.traveller < 0 ? 'All' : DATA.travellers[state.traveller];
  for (const a of airlines.filter((x) => x.n >= min)) {
    const st = grp.includes(a) ? S.summary(grp, key, a.id) : null;
    lines.push([a.name, a.n, ...S.metrics.flatMap((m) => [num(a.means[m.key]), a.counts[m.key], num(a.ci[m.key].lo), num(a.ci[m.key].hi)]),
      st ? st.rank : '', st ? st.percentile.toFixed(2) : '', min, cabin, trav, state.from, state.to]);
  }
  const blob = new Blob(['﻿' + lines.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = 'airline-peer-summary.csv'; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  message('Đã xuất bảng tổng hợp (kèm khoảng tin cậy 95%) của nhóm so sánh hiện tại.');
}

/* ---------- Điều khiển ---------- */
function select(id) { state.selected = id; $('airlineSelect').value = id; render(); }

function syncControls() {
  $('airlineSelect').value = state.selected;
  $('minimum').value = state.minIdx;
  $('sizeByCount').checked = state.size;
  $('zeroAxis').checked = state.zero;
  $('funnelCriterion').value = state.funnel;
  $('sortCriterion').value = state.sort;
  $('tableSearch').value = state.search;
  $('cabinSelect').value = state.cabin;
  $('travellerSelect').value = state.traveller;
  $('yearFrom').value = state.from;
  $('yearTo').value = state.to;
}

function init() {
  for (const name of DATA.airlines) $('airlineSelect').add(new Option(name, name));
  for (const c of S.criteria) $('funnelCriterion').add(new Option(c.vi, c.key));
  for (const m of S.metrics) $('sortCriterion').add(new Option('Xếp theo: ' + m.vi, m.key));
  $('cabinSelect').add(new Option('Mọi hạng ghế', -1));
  DATA.cabins.forEach((c, i) => $('cabinSelect').add(new Option(c, i)));
  $('travellerSelect').add(new Option('Mọi loại khách', -1));
  DATA.travellers.forEach((t, i) => $('travellerSelect').add(new Option(t, i)));
  for (let yr = DATA.yearMin; yr <= DATA.yearMax; yr++) { $('yearFrom').add(new Option(yr, yr)); $('yearTo').add(new Option(yr, yr)); }
  $('minimum').max = STEPS.length - 1;
  $('yearSpan').textContent = `${DATA.yearMin}–${DATA.yearMax}`;
  $('dataLabel').textContent = `${int(DATA.n)} review thật của ${DATA.airlines.length} hãng bay trên Skytrax. Chọn một hãng để xem điểm của hãng ở sáu tiêu chí, đặt cạnh các hãng còn lại, kèm khoảng tin cậy cho biết điểm đó chắc chắn đến đâu.`;

  $('airlineSelect').addEventListener('change', (e) => select(e.target.value));
  $('minimum').addEventListener('input', (e) => { state.minIdx = +e.target.value; render(); });
  $('sizeByCount').addEventListener('change', (e) => { state.size = e.target.checked; render(); });
  $('zeroAxis').addEventListener('change', (e) => { state.zero = e.target.checked; render(); });
  for (const b of document.querySelectorAll('.segmented button')) b.addEventListener('click', () => { state.mode = b.dataset.mode; render(); });
  $('funnelCriterion').addEventListener('change', (e) => { state.funnel = e.target.value; drawFunnel(groups(), airlines.find((a) => a.id === state.selected)); });
  $('sortCriterion').addEventListener('change', (e) => { state.sort = e.target.value; drawTable(groups()); });
  $('tableSearch').addEventListener('input', (e) => { state.search = e.target.value; drawTable(groups()); });
  $('tableHead').addEventListener('click', (e) => {
    const th = e.target.closest('th[data-sort]');
    if (th) { state.sort = th.dataset.sort; $('sortCriterion').value = state.sort; drawTable(groups()); }
  });
  const peer = () => {
    state.cabin = +$('cabinSelect').value; state.traveller = +$('travellerSelect').value;
    state.from = +$('yearFrom').value; state.to = +$('yearTo').value;
    if (state.from > state.to) { [state.from, state.to] = [state.to, state.from]; $('yearFrom').value = state.from; $('yearTo').value = state.to; }
    recompute(); render();
  };
  for (const id of ['cabinSelect', 'travellerSelect', 'yearFrom', 'yearTo']) $(id).addEventListener('change', peer);
  $('rankingBody').addEventListener('click', (e) => {
    const row = e.target.closest('[data-select]');
    if (row) { select(row.dataset.select); $('profileName').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  });
  $('reset').addEventListener('click', () => { Object.assign(state, DEFAULTS); syncControls(); message(''); recompute(); render(); });
  $('exportButton').addEventListener('click', exportTable);
  $('helpButton').addEventListener('click', () => $('helpDialog').showModal());
  $('closeHelp').addEventListener('click', () => $('helpDialog').close());
  $('helpDialog').addEventListener('click', (e) => {
    if (e.target !== $('helpDialog')) return;
    const r = e.target.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.target.close();
  });
  $('fullscreen').addEventListener('click', async () => {
    try { if (!document.fullscreenElement) await document.documentElement.requestFullscreen(); else await document.exitFullscreen(); }
    catch { message('Trình duyệt chưa cho phép toàn màn hình. Bạn có thể nhấn F11.'); }
  });
  document.addEventListener('scroll', () => { $('tooltip').hidden = true; }, true);

  syncControls();
  recompute();
  render();
}

init();

/* Giao diện dashboard: đọc trạng thái điều khiển, gọi DashboardStats, vẽ SVG/HTML. */
'use strict';

const S = DashboardStats;
const DATA = S.decode(SKYTRAX_DATA);
const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const STEPS = [1, 2, 3, 5, 10, 15, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2000];
const COUNT_BINS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2000, Infinity];
const DEFAULTS = {
  selected: 'Emirates', minIdx: 4, size: false, zero: false, mode: 'jitter',
  detail: 'seat_comfort', sort: 'seat_comfort', search: '',
  cabin: -1, traveller: -1, from: DATA.yearMin, to: DATA.yearMax,
};
const state = { ...DEFAULTS };
let airlines = [];   // kết quả tổng hợp theo nhóm so sánh hiện tại
let pooled = {};     // histogram gộp mọi review trong nhóm so sánh, theo tiêu chí

const fmt = (v, d = 2) => (v === null || v === undefined || !Number.isFinite(v)) ? '—'
  : v.toLocaleString('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d });
const int = (v) => v.toLocaleString('vi-VN');
const esc = (v) => String(v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const minimum = () => STEPS[state.minIdx];
const metricOf = (key) => S.metrics.find((m) => m.key === key);
const fmtMetric = (key, v) => key === 'recommend' ? (v === null ? '—' : fmt(v, 0) + '%') : fmt(v, key === 'overall' ? 1 : 2);

function svg(parent, tag, attrs = {}, text) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  parent.appendChild(e);
  return e;
}
function message(text, error = false) {
  $('status').textContent = text; $('status').hidden = !text;
  $('status').setAttribute('role', error ? 'alert' : 'status');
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
  const min = minimum(), g = groups();
  const sel = airlines.find((a) => a.id === state.selected);
  const qualified = airlines.filter((a) => a.n >= min);
  $('minimumValue').textContent = int(min);
  $('groupCount').textContent = int(qualified.length);
  $('excludedCount').textContent = int(airlines.length - qualified.length);
  $('selectedCount').textContent = sel ? int(sel.n) : '0';
  $('selectedOverall').textContent = sel ? fmt(sel.means.overall, 1) : '—';
  $('selectedRecommend').textContent = sel && sel.means.recommend !== null ? fmt(sel.means.recommend, 0) + '%' : '—';
  $('legendSelected').textContent = state.selected;

  let msg;
  if (!sel) msg = `${state.selected} không có review nào trong nhóm so sánh hiện tại. Hãy nới bộ lọc hạng ghế, loại khách hoặc năm.`;
  else {
    const below = S.criteria.filter((c) => !g[c.key].includes(sel));
    msg = `${state.selected} được đặt cạnh ${int(Math.max(0, qualified.length - (sel.n >= min ? 1 : 0)))} hãng khác. Mốc nhóm và vị trí tính trên các hãng đủ ngưỡng, gồm cả hãng chọn.`;
    if (below.length) msg += ` Dưới ngưỡng ${int(min)} lượt chấm ở: ${below.map((c) => c.vi.toLowerCase()).join(', ')}. Hãng không được xếp hạng ở các tiêu chí này.`;
  }
  $('selectionMessage').textContent = msg;

  drawChart(g, sel);
  drawMetrics(g, sel);
  drawResponses(sel);
  drawCounts(sel);
  drawTable(g);
  $('tooltip').hidden = true;
}

/* ---------- Biểu đồ chính: jitter / unit histogram / box ---------- */
function drawChart(g, sel) {
  const chart = $('mainChart');
  chart.replaceChildren();
  const any = S.criteria.some((c) => g[c.key].length);
  chart.style.display = any ? 'block' : 'none';
  $('emptyChart').hidden = any;
  if (!any) { $('chartFootnote').textContent = 'Không có hãng đủ ngưỡng nên không tính được trung vị, tứ phân vị hay thứ hạng.'; return; }

  const W = 1200, H = 470, left = 46, right = 10, top = 78, bottom = 440, cw = (W - left - right) / S.criteria.length;
  chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const plotted = S.criteria.flatMap((c) => g[c.key].map((a) => a.means[c.key]));
  if (sel) S.criteria.forEach((c) => { if (sel.means[c.key] !== null) plotted.push(sel.means[c.key]); });
  const lo = state.zero ? 0 : Math.max(1, Math.floor(Math.min(...plotted) * 2) / 2), hi = 5;
  const y = (v) => bottom - ((v - lo) / (hi - lo)) * (bottom - top);
  const mode = state.mode;
  svg(chart, 'title', {}, `Điểm trung bình của các hãng qua sáu tiêu chí, trục ${lo}–5.`);

  const tickStep = hi - lo > 1.5 ? 0.5 : 0.25;
  for (let t = lo; t <= hi + 1e-9; t += tickStep) {
    const yy = y(t);
    svg(chart, 'line', { x1: left, y1: yy, x2: W - right, y2: yy, stroke: Number.isInteger(t) ? '#dfe5ee' : '#eef1f6', 'stroke-width': 1 });
    svg(chart, 'text', { x: left - 10, y: yy + 4, 'text-anchor': 'end', fill: '#7c8da2', 'font-size': 11 }, fmt(t, tickStep < 0.5 ? 2 : 1));
  }
  svg(chart, 'text', { x: 0, y: 66, fill: '#7c8da2', 'font-size': 10 }, 'Điểm TB');

  S.criteria.forEach((c, k) => {
    const x0 = left + k * cw, center = x0 + cw / 2, grp = g[c.key];
    const st = S.summary(grp, c.key, state.selected);
    svg(chart, 'text', { x: center, y: 20, 'text-anchor': 'middle', fill: '#243e5b', 'font-size': 13.5, 'font-weight': 650 }, c.vi);
    svg(chart, 'text', { x: center, y: 37, 'text-anchor': 'middle', fill: '#8997aa', 'font-size': 10.5 }, `${c.label} · ${grp.length} hãng`);
    if (k > 0) svg(chart, 'line', { x1: x0, y1: 50, x2: x0, y2: bottom + 14, stroke: '#e0e7f0', 'stroke-dasharray': '3 4' });
    if (!grp.length) { svg(chart, 'text', { x: center, y: (top + bottom) / 2, 'text-anchor': 'middle', fill: '#8997aa', 'font-size': 11 }, 'Không có hãng đủ ngưỡng'); return; }

    if (mode !== 'box') {
      svg(chart, 'rect', { x: x0 + 8, y: y(st.q3), width: cw - 16, height: Math.max(1, y(st.q1) - y(st.q3)), fill: '#edf3fc' });
      svg(chart, 'line', { x1: x0 + 8, y1: y(st.median), x2: x0 + cw - 8, y2: y(st.median), stroke: '#6887ad', 'stroke-width': 1.4, 'stroke-dasharray': '5 4' });
    }
    const maxCount = Math.max(...grp.map((a) => a.counts[c.key]));
    const sized = (a, base) => state.size ? Math.max(2.2, Math.sqrt(a.counts[c.key] / maxCount) * 14) : base;
    const eligibleSel = sel && grp.includes(sel);

    if (mode === 'jitter') {
      const others = grp.filter((a) => a.id !== state.selected).sort((a, b) => b.counts[c.key] - a.counts[c.key]);
      for (const a of others) point(chart, a, c, grp, x0 + 20 + S.hash(a.id + ':' + c.key) * (cw - 40), y(a.means[c.key]), sized(a, 4.6), 'other');
    } else if (mode === 'unit') {
      const bins = new Map();
      for (const a of grp) {
        const b = Math.floor((a.means[c.key] - lo) / 0.1 + 1e-9);
        if (!bins.has(b)) bins.set(b, []);
        bins.get(b).push(a);
      }
      const pxPerBin = (bottom - top) / ((hi - lo) / 0.1), r = Math.max(2.4, Math.min(4.6, pxPerBin / 2 - 0.6));
      for (const [b, list] of bins) {
        list.sort((p, q) => p.means[c.key] - q.means[c.key]);
        const step = Math.min(2 * r + 1.6, (cw - 26) / list.length);
        list.forEach((a, j) => point(chart, a, c, grp, x0 + 13 + r + j * step, y(lo + (b + 0.5) * 0.1), a.id === state.selected ? r + 3 : r, a.id === state.selected ? 'selected-unit' : 'other'));
      }
    } else {
      const vals = grp.map((a) => a.means[c.key]), iqr = st.q3 - st.q1;
      const inside = vals.filter((v) => v >= st.q1 - 1.5 * iqr - 1e-10 && v <= st.q3 + 1.5 * iqr + 1e-10);
      const wlo = Math.min(...inside), whi = Math.max(...inside), bw = 30;
      svg(chart, 'line', { x1: center, y1: y(wlo), x2: center, y2: y(whi), stroke: '#91a9c5', 'stroke-width': 2 });
      for (const e of [wlo, whi]) svg(chart, 'line', { x1: center - 14, y1: y(e), x2: center + 14, y2: y(e), stroke: '#91a9c5', 'stroke-width': 2 });
      svg(chart, 'rect', { x: center - bw, y: y(st.q3), width: 2 * bw, height: Math.max(2, y(st.q1) - y(st.q3)), fill: '#c9daf1', stroke: '#87a7ce', rx: 3 });
      svg(chart, 'line', { x1: center - bw, y1: y(st.median), x2: center + bw, y2: y(st.median), stroke: '#40648d', 'stroke-width': 2.2 });
      grp.filter((a) => a.id !== state.selected && (a.means[c.key] < wlo - 1e-10 || a.means[c.key] > whi + 1e-10))
        .forEach((a) => point(chart, a, c, grp, center + (S.hash(a.id + c.key) - 0.5) * 28, y(a.means[c.key]), 4, 'other'));
    }

    // Ở unit histogram, hãng chọn đã nằm trong cột chấm của khoảng điểm; các kiểu khác vẽ riêng ở giữa cột.
    if (sel && sel.means[c.key] !== null && (mode !== 'unit' || !eligibleSel)) {
      const v = sel.means[c.key], yy = y(v);
      if (eligibleSel) {
        const r = state.size && mode === 'jitter' ? Math.max(6, sized(sel, 12)) : 12.5;
        point(chart, sel, c, grp, center, yy, r, 'selected');
        if (r >= 11) svg(chart, 'text', { x: center, y: yy + 4, 'text-anchor': 'middle', fill: '#fff', 'font-size': 10, 'font-weight': 700, 'pointer-events': 'none' }, fmt(v, 1));
        else svg(chart, 'text', { x: center, y: yy - r - 6, 'text-anchor': 'middle', fill: '#165ab9', 'font-size': 12, 'font-weight': 700, 'pointer-events': 'none' }, fmt(v, 2));
      } else {
        svg(chart, 'circle', { cx: center, cy: yy, r: 9, fill: 'none', stroke: '#1968d4', 'stroke-width': 2, 'stroke-dasharray': '3 3' });
        svg(chart, 'text', { x: center, y: yy - 15, 'text-anchor': 'middle', fill: '#165ab9', 'font-size': 10.5 }, `${fmt(v, 2)} · dưới ngưỡng`);
      }
    }
  });

  const desc = {
    jitter: 'Mỗi chấm là điểm trung bình (1–5) của một hãng ở một tiêu chí. Vị trí ngang chỉ để tách các chấm, không mang ý nghĩa.',
    unit: 'Mỗi chấm là một hãng. Điểm được gom vào các khoảng rộng 0,1 và xếp hàng ngang, dễ đếm số hãng ở từng mức điểm.',
    box: 'Hộp là khoảng Q1–Q3, đường đậm là trung vị, râu kéo tới 1,5·IQR. Chỉ các hãng nằm ngoài râu được vẽ riêng.',
  };
  $('chartDescription').textContent = desc[mode];
  $('chartFootnote').textContent = `Thang chấm Skytrax: 1–5. Trục đang hiển thị ${fmt(lo, 1)}–5${state.zero ? ', bắt đầu từ 0 nên các chấm bị dồn lại (Hình 3.10)' : ''}. `
    + `Mỗi cột chỉ gồm hãng có ít nhất ${int(minimum())} lượt chấm ở tiêu chí đó. `
    + (state.size && mode === 'jitter' ? 'Diện tích chấm tỷ lệ với số lượt chấm (kiểu “champagne bubbles”, Hình 3.3). ' : '')
    + 'Rê chuột hoặc dùng Tab để xem chi tiết, nhấn vào một chấm để chọn hãng đó.';
}

function point(chart, a, c, grp, x, yy, r, kind) {
  const selected = kind !== 'other';
  const gEl = svg(chart, 'g', {
    class: 'mark', tabindex: 0, role: 'button',
    'aria-label': `${a.name}, ${c.vi}: ${fmt(a.means[c.key])}, ${a.counts[c.key]} lượt chấm. Nhấn để chọn.`,
  });
  svg(gEl, 'circle', { cx: x, cy: yy, r: r + 4, fill: 'transparent' }); // vùng rê chuột lớn hơn chấm
  svg(gEl, 'circle', {
    cx: x, cy: yy, r,
    fill: selected ? '#1968d4' : '#9aa7b8', 'fill-opacity': selected ? 1 : 0.55,
    stroke: selected ? '#fff' : '#6f7f94', 'stroke-width': selected ? 2.5 : 0.8, class: 'dot',
  });
  gEl.addEventListener('pointerenter', (ev) => showTooltip(a, c, grp, ev));
  gEl.addEventListener('pointermove', (ev) => placeTooltip(ev.clientX, ev.clientY));
  gEl.addEventListener('pointerleave', () => { $('tooltip').hidden = true; });
  gEl.addEventListener('focus', () => { const b = gEl.getBoundingClientRect(); showTooltip(a, c, grp, { clientX: b.right, clientY: b.top }); });
  gEl.addEventListener('blur', () => { $('tooltip').hidden = true; });
  const choose = () => select(a.id);
  gEl.addEventListener('click', choose);
  gEl.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); choose(); } });
}

function showTooltip(a, c, grp, ev) {
  const st = S.summary(grp, c.key, a.id);
  $('tooltip').innerHTML = `<strong>${esc(a.name)}</strong><span class="tooltip-muted">${c.vi} · ${c.label}</span><br>`
    + `Điểm trung bình: <b>${fmt(st.score, 2)}</b> / 5<br>`
    + `Hạng: ${st.rank}/${st.n} · Percentile: ${fmt(st.percentile, 0)}%<br>`
    + `Lượt chấm tiêu chí: ${int(a.counts[c.key])}<br>Tổng review: ${int(a.n)}<br>`
    + `<span class="tooltip-muted">${a.id === state.selected ? 'Hãng đang chọn' : 'Nhấn để chọn hãng này'}</span>`;
  $('tooltip').hidden = false;
  placeTooltip(ev.clientX, ev.clientY);
}
function placeTooltip(x, y) {
  const t = $('tooltip'), r = t.getBoundingClientRect();
  t.style.left = Math.max(8, Math.min(x + 16, innerWidth - r.width - 10)) + 'px';
  t.style.top = Math.max(8, Math.min(y + 16, innerHeight - r.height - 10)) + 'px';
}

/* ---------- Thẻ KPI dưới biểu đồ ---------- */
function drawMetrics(g, sel) {
  $('metricCards').innerHTML = S.criteria.map((c) => {
    const grp = g[c.key], st = S.summary(grp, c.key, state.selected), ok = sel && grp.includes(sel);
    const score = sel ? sel.means[c.key] : null;
    const count = sel ? sel.counts[c.key] : 0;
    const delta = ok ? (Math.abs(st.delta) < 0.005 ? 'Bằng trung vị'
      : `<span class="${st.delta > 0 ? 'up' : 'down'}">${st.delta > 0 ? '+' : '−'}${fmt(Math.abs(st.delta))}</span> so với trung vị`) : (sel ? `Dưới ngưỡng (${int(count)} lượt chấm)` : 'Không có review');
    return `<div class="metric"><p class="metric-label">${c.vi}</p>`
      + `<div class="metric-score">${fmt(score)} <small>/ 5</small></div>`
      + `<div class="metric-meta"><span>Hạng <strong>${ok ? `${st.rank}/${st.n}` : '—'}</strong></span><span>Pctl <strong>${ok ? fmt(st.percentile, 0) + '%' : '—'}</strong></span></div>`
      + `<div class="metric-note">${delta}<br>Trung vị ${fmt(st.median)} · Q1 ${fmt(st.q1)} · Q3 ${fmt(st.q3)}<br>${int(count)} lượt chấm</div></div>`;
  }).join('');
}

/* ---------- Phân bố điểm 1–5 ---------- */
function drawResponses(sel) {
  const key = state.detail, c = metricOf(key);
  const h = sel ? sel.hist[key] : [0, 0, 0, 0, 0], hs = S.histStats(h), ps = S.histStats(pooled[key]);
  const pct = (x, n) => n ? (100 * x) / n : 0;
  $('responseDistribution').innerHTML = '<div class="distribution">' + h.map((x, i) => {
    const a = pct(x, hs.n), b = pct(pooled[key][i], ps.n);
    return `<div class="bar-row pair"><span>${i + 1} điểm</span>`
      + `<div class="bar-stack"><div class="bar-track"><div class="bar-fill blue" style="width:${a}%"></div></div>`
      + `<div class="bar-track thin"><div class="bar-fill" style="width:${b}%"></div></div></div>`
      + `<span class="bar-value">${fmt(a, 0)}%<small>${fmt(b, 0)}%</small></span></div>`;
  }).join('') + '</div>'
    + `<div class="score-stats"><div>Trung bình hãng<strong>${fmt(hs.mean)}</strong></div><div>Độ lệch chuẩn<strong>${fmt(hs.sd)}</strong></div>`
    + `<div>Lượt chấm<strong>${int(hs.n)}</strong></div><div class="muted-stat">Trung bình mọi review<strong>${fmt(ps.mean)}</strong></div></div>`;
  $('agreementNote').textContent = sel
    ? `${state.selected}: ${int(hs.n)} lượt chấm ở tiêu chí ${c.vi.toLowerCase()}. Một điểm trung bình 3 có thể đến từ nhiều điểm 3, hoặc từ một nửa điểm 1 và một nửa điểm 5. Biểu đồ này cho thấy điều mà con số trung bình che đi. Số bên phải: hãng chọn / toàn nhóm.`
    : 'Hãng chọn không có review trong nhóm so sánh hiện tại.';
}

/* ---------- Histogram số review mỗi hãng (Hình 3.7) ---------- */
function drawCounts(sel) {
  const N = airlines.length, maxN = Math.max(0, ...airlines.map((a) => a.n));
  let bins = [];
  for (let i = 0; i < COUNT_BINS.length - 1; i++) {
    const a = COUNT_BINS[i], b = COUNT_BINS[i + 1] - 1;
    if (a > maxN) break;
    bins.push([a, b, airlines.filter((x) => x.n >= a && x.n <= b).length]);
  }
  const first = bins.findIndex((b) => b[2] > 0);
  if (first > 0) bins = bins.slice(first); // bỏ các khoảng rỗng ở đầu
  const peak = Math.max(1, ...bins.map((b) => b[2]));
  $('countDistribution').innerHTML = '<div class="distribution">' + bins.map(([a, b, n]) => {
    const has = sel && sel.n >= a && sel.n <= b;
    return `<div class="bar-row wide"><span>${b === Infinity ? int(a) + '+' : int(a) + '–' + int(b)}</span>`
      + `<div class="bar-track"><div class="bar-fill ${has ? 'blue' : ''}" style="width:${(100 * n) / peak}%"></div></div>`
      + `<span class="bar-value">${n} hãng</span></div>`;
  }).join('') + '</div>'
    + `<p class="supporting-note">Nhãn trái: số review của một hãng. ${int(N)} hãng có review trong nhóm so sánh; ngưỡng hiện tại ${int(minimum())} lượt chấm. Biểu đồ trả lời câu hỏi của chương: hãng đang được so với 6 hãng hay 60 hãng, và mỗi hãng có bao nhiêu review phía sau điểm số. Số review nhiều không tự chứng minh dữ liệu đại diện.</p>`;
}

/* ---------- Bảng KPI ---------- */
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
    + S.metrics.map((m) => `<th class="${m.key === key ? 'sorted' : ''}" data-sort="${m.key}" title="${m.vi}">${m.label}</th>`).join('')
    + `<th>Percentile</th>`;
  $('tableCaption').textContent = `Xếp theo ${metricOf(key).vi.toLowerCase()}. ${int(rows.length)} hãng có từ ${int(min)} review trở lên. Ô “—” là chỉ số có ít hơn ${int(min)} lượt chấm. Nhấn tiêu đề cột để đổi cách xếp.`;
  $('rankingBody').innerHTML = rows.map((a) => {
    const st = grp.includes(a) ? S.summary(grp, key, a.id) : null;
    return `<tr class="${a.id === state.selected ? 'selected' : ''}" data-select="${esc(a.id)}"><td>${st ? st.rank : '—'}</td>`
      + `<td><button data-select="${esc(a.id)}">${esc(a.name)}</button></td><td>${int(a.n)}</td>`
      + S.metrics.map((m) => `<td class="${m.key === key ? 'sorted' : ''}">${a.counts[m.key] >= min ? fmtMetric(m.key, a.means[m.key]) : '—'}</td>`).join('')
      + `<td>${st ? fmt(st.percentile, 1) + '%' : '—'}</td></tr>`;
  }).join('');
  $('tableEmpty').hidden = rows.length > 0;
  $('exportButton').disabled = !rows.length;
}

function exportTable() {
  const min = minimum(), g = groups(), key = state.sort, grp = g[key];
  const cell = (v) => { let s = String(v); if (/^[=+@\-\t\r]/.test(s)) s = "'" + s; return '"' + s.replace(/"/g, '""') + '"'; };
  const lines = [['airline', 'reviews', ...S.metrics.flatMap((m) => [m.key, m.key + '_n']), 'rank_' + key, 'percentile_' + key,
    'min_ratings', 'cabin', 'traveller_type', 'year_from', 'year_to']];
  const cabin = state.cabin < 0 ? 'All' : DATA.cabins[state.cabin], trav = state.traveller < 0 ? 'All' : DATA.travellers[state.traveller];
  for (const a of airlines.filter((x) => x.n >= min)) {
    const st = grp.includes(a) ? S.summary(grp, key, a.id) : null;
    lines.push([a.name, a.n, ...S.metrics.flatMap((m) => [a.means[m.key] === null ? '' : a.means[m.key].toFixed(4), a.counts[m.key]]),
      st ? st.rank : '', st ? st.percentile.toFixed(2) : '', min, cabin, trav, state.from, state.to]);
  }
  const blob = new Blob(['﻿' + lines.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = 'airline-peer-summary.csv'; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  message('Đã xuất bảng tổng hợp của nhóm so sánh hiện tại.');
}

/* ---------- Điều khiển ---------- */
function select(id) { state.selected = id; $('airlineSelect').value = id; render(); }

function syncControls() {
  $('airlineSelect').value = state.selected;
  $('minimum').value = state.minIdx;
  $('sizeByCount').checked = state.size;
  $('zeroAxis').checked = state.zero;
  $('viewMode').value = state.mode;
  $('detailCriterion').value = state.detail;
  $('sortCriterion').value = state.sort;
  $('tableSearch').value = state.search;
  $('cabinSelect').value = state.cabin;
  $('travellerSelect').value = state.traveller;
  $('yearFrom').value = state.from;
  $('yearTo').value = state.to;
}

function init() {
  for (const name of DATA.airlines) $('airlineSelect').add(new Option(name, name));
  for (const c of S.criteria) $('detailCriterion').add(new Option(c.vi, c.key));
  for (const m of S.metrics) $('sortCriterion').add(new Option(m.vi, m.key));
  $('cabinSelect').add(new Option('Mọi hạng ghế', -1));
  DATA.cabins.forEach((c, i) => $('cabinSelect').add(new Option(c, i)));
  $('travellerSelect').add(new Option('Mọi loại khách', -1));
  DATA.travellers.forEach((t, i) => $('travellerSelect').add(new Option(t, i)));
  for (let y = DATA.yearMin; y <= DATA.yearMax; y++) { $('yearFrom').add(new Option(y, y)); $('yearTo').add(new Option(y, y)); }
  $('minimum').max = STEPS.length - 1;
  $('yearSpan').textContent = `${DATA.yearMin}–${DATA.yearMax}`;
  $('dataLabel').textContent = `Dữ liệu thật: ${int(DATA.n)} review Skytrax của ${DATA.airlines.length} hãng bay, ${DATA.yearMin}–${DATA.yearMax}. Đã bỏ dòng trống và review trùng lặp; điểm bỏ trống không được tính.`;

  $('airlineSelect').addEventListener('change', (e) => select(e.target.value));
  $('minimum').addEventListener('input', (e) => { state.minIdx = +e.target.value; render(); });
  $('sizeByCount').addEventListener('change', (e) => { state.size = e.target.checked; render(); });
  $('zeroAxis').addEventListener('change', (e) => { state.zero = e.target.checked; render(); });
  $('viewMode').addEventListener('change', (e) => { state.mode = e.target.value; render(); });
  $('detailCriterion').addEventListener('change', (e) => { state.detail = e.target.value; drawResponses(airlines.find((a) => a.id === state.selected)); });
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
    if (row) { select(row.dataset.select); $('mainChart').scrollIntoView({ behavior: 'smooth', block: 'center' }); }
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

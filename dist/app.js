/* Giao diện dashboard: đọc trạng thái điều khiển, gọi DashboardStats, vẽ SVG/HTML. */
'use strict';

const S = DashboardStats;
const DATA = S.decode(SKYTRAX_DATA);
const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';
const STEPS = [1, 2, 3, 5, 10, 15, 20, 30, 50, 75, 100, 150, 200, 300, 500, 750, 1000, 1500, 2000];
const COUNT_BINS = [1, 5, 10, 25, 50, 100, 250, 500, 1000, 2000, Infinity];
/* Mỗi màu một nghĩa: xanh dương = hãng đang xem, xám = các hãng khác, xanh ngọc = cao, nâu = thấp.
   Cặp xanh ngọc ↔ nâu vẫn phân biệt được khi mù màu đỏ–lục. */
const LIKERT = ['#9c5410', '#dcae66', '#e1e4e8', '#69bfb1', '#017a68']; // 1 → 5 điểm
const C = { blue: '#1f6fd1', blueDark: '#0f4a96', band: '#e8edf3', ref: '#56667c', dot: '#98a5b7', grid: '#edf0f4', line: '#dfe5ec', axis: '#66758a', ink: '#18263a', muted: '#56667c' };
const DEFAULTS = {
  selected: 'Emirates', minIdx: 4, size: false, zero: false, mode: 'jitter', funnel: 'seat_comfort',
  sort: 'seat_comfort', search: '', cabin: -1, traveller: -1, from: DATA.yearMin, to: DATA.yearMax,
};
const state = { ...DEFAULTS };
let airlines = [];   // tổng hợp theo nhóm so sánh hiện tại
let pooled = {};     // histogram gộp mọi review trong nhóm so sánh, theo tiêu chí

const FORMAT = [0, 1, 2].map((d) => new Intl.NumberFormat('vi-VN', { minimumFractionDigits: d, maximumFractionDigits: d }));
const fmt = (v, d = 2) => (Number.isFinite(v) ? FORMAT[d].format(v) : '—');
const int = (v) => fmt(v, 0);
const esc = (v) => String(v).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const minimum = () => STEPS[state.minIdx];
const metricOf = (key) => S.metrics.find((m) => m.key === key);
const digits = (key) => (key === 'recommend' ? 0 : key === 'overall' ? 1 : 2);
const fmtMetric = (key, v) => (v === null ? '—' : fmt(v, digits(key)) + (key === 'recommend' ? '%' : ''));
const fmtCI = (key, ci) => (!ci || ci.lo === null ? '—' : `${fmt(ci.lo, digits(key))}–${fmt(ci.hi, digits(key))}${key === 'recommend' ? '%' : ''}`);
const textCI = (key, ci) => (!ci || ci.lo === null ? 'chưa tính được CI' : `CI 95% ${fmtCI(key, ci)}`);

/* ---------- Tiện ích vẽ SVG ---------- */
function svg(parent, tag, attrs = {}, content) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (content !== undefined) e.textContent = content;
  parent.appendChild(e);
  return e;
}
const text = (parent, x, y, str, attrs = {}) => svg(parent, 'text', { x, y, fill: C.muted, 'font-size': 11.5, ...attrs }, str);
/** Bề rộng vẽ bằng đúng bề rộng khung, để cỡ chữ không bị co giãn theo màn hình.
    Chỉ đo lại khi cửa sổ đổi cỡ: đo giữa lúc vẽ buộc trình duyệt tính lại bố cục cả trang. */
const widths = new Map();
function widthOf(chart, min) {
  if (!widths.has(chart)) widths.set(chart, Math.round(chart.parentElement.clientWidth));
  return Math.max(min, widths.get(chart));
}
/** Vạch khoảng tin cậy hoặc râu hộp: một nét dọc và hai nét chặn. */
function whisker(parent, x, y1, y2, color, width = 2, cap = 5) {
  svg(parent, 'path', { d: `M${x - cap},${y1}H${x + cap}M${x},${y1}V${y2}M${x - cap},${y2}H${x + cap}`, fill: 'none', stroke: color, 'stroke-width': width, 'pointer-events': 'none' });
}

let toastTimer = 0;
function message(str) {
  $('status').textContent = str;
  $('status').hidden = !str;
  clearTimeout(toastTimer);
  if (str) toastTimer = setTimeout(() => { $('status').hidden = true; }, 5000);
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
  drawCounts(sel);
  drawLikert(sel);
  drawTable(g);
  $('tooltip').hidden = true;
}

/* ---------- Hồ sơ hãng đang xem ---------- */
function drawProfile(g, sel) {
  const min = minimum(), qualified = airlines.filter((a) => a.n >= min), out = airlines.length - qualified.length;
  $('profileName').textContent = state.selected;
  $('kpiPeers').textContent = int(Math.max(0, qualified.length - (sel && sel.n >= min ? 1 : 0)));
  $('kpiPeersNote').textContent = `hãng có từ ${int(min)} review` + (out ? `, loại ${int(out)} hãng` : '');
  if (!sel) {
    $('profileSentence').textContent = 'Hãng này không có review nào trong nhóm so sánh hiện tại. Hãy nới bộ lọc hạng ghế, loại khách hoặc năm.';
    $('profileChips').innerHTML = '';
    for (const id of ['kpiReviews', 'kpiOverall', 'kpiRecommend']) $(id).textContent = '—';
    $('kpiOverallCI').textContent = ''; $('kpiRecommendCI').textContent = '';
    return;
  }
  $('kpiReviews').textContent = int(sel.n);
  $('kpiOverall').textContent = fmt(sel.means.overall, 1);
  $('kpiOverallCI').textContent = textCI('overall', sel.ci.overall);
  $('kpiRecommend').textContent = fmtMetric('recommend', sel.means.recommend);
  $('kpiRecommendCI').textContent = textCI('recommend', sel.ci.recommend);

  const rows = S.criteria.filter((c) => g[c.key].includes(sel)).map((c) => {
    const st = S.summary(g[c.key], c.key, sel.id);
    return { c, st, p: Math.round(st.percentile), v: S.verdict(sel.ci[c.key], st) };
  });
  const ranked = rows.filter((r) => r.st.n > 1);
  // Hai tiêu chí cùng percentile (làm tròn) thì nêu cả hai, không chọn tùy tiện một tiêu chí
  const at = (p) => ranked.filter((r) => r.p === p).map((r) => `<b>${r.c.vi.toLowerCase()}</b> (hạng ${r.st.rank}/${r.st.n})`).join(', ');
  const hi = Math.max(...ranked.map((r) => r.p)), lo = Math.min(...ranked.map((r) => r.p));
  $('profileSentence').innerHTML = !rows.length ? `Chưa có tiêu chí nào đủ ${int(min)} lượt chấm, nên chưa xếp hạng được. Hãy giảm số lượt chấm tối thiểu.`
    : !ranked.length ? `Không có hãng nào khác đủ ${int(min)} lượt chấm để so sánh.`
      : ranked.length === 1 ? `Chỉ đủ lượt chấm để xếp hạng ở ${at(hi)}.`
        : hi === lo ? `Vị trí như nhau ở mọi tiêu chí xếp hạng được (percentile ${hi}).`
          : `Mạnh nhất ở ${at(hi)}, yếu nhất ở ${at(lo)}.`;

  const count = (v) => rows.filter((r) => r.v === v).length, below = S.criteria.length - rows.length;
  $('profileChips').innerHTML = [
    [count('up'), 'up', '▲', 'tiêu chí cao hơn trung vị'], [count('mid'), '', '●', 'chưa khác rõ trung vị'],
    [count('down'), 'down', '▼', 'thấp hơn trung vị'], [count('none'), '', '', 'chưa đủ dữ liệu để kết luận'], [below, '', '', 'dưới ngưỡng'],
  ].filter(([n]) => n).map(([n, cls, icon, label]) => `<span class="chip ${cls}">${icon} ${n} ${label}</span>`).join('');
}

/* ---------- 1 · Biểu đồ chính: jitter / unit histogram / box ---------- */
const spots = new Map(); // dãy vị trí thử (−0,5 … 0,5) của từng hãng ở từng tiêu chí, tính một lần
function spotsOf(id, key) {
  const k = key + ':' + id;
  if (!spots.has(k)) spots.set(k, Array.from({ length: 30 }, (_, t) => S.hash(`${t}:${k}`) - 0.5));
  return spots.get(k);
}
/** Vị trí ngang (jitter) được chọn sao cho các chấm ít đè nhau và chừa chỗ cho nhãn của hãng đang xem (zones).
    Mỗi hãng có một dãy vị trí thử cố định theo tên, nên hình không nhảy giữa các lần vẽ. */
function jitter(grp, key, y, radius, half, zones) {
  const dots = grp.map((a) => ({ id: a.id, x: 0, y: y(a.means[key]), r: radius(a) }));
  const blocked = (d, x) => zones.some((z) => x + d.r > z.x0 && x - d.r < z.x1 && d.y + d.r > z.y0 && d.y - d.r < z.y1);
  const place = (d, others, allowed) => {
    let best = -Infinity;
    for (const s of spotsOf(d.id, key)) {
      const x = s * 2 * half;
      if (!allowed(x)) continue;
      let gap = Infinity;
      for (const o of others) if (o !== d) gap = Math.min(gap, Math.hypot(o.x - x, o.y - d.y) - o.r - d.r);
      if (gap > best) { best = gap; d.x = x; }
      if (best >= 2) break; // cách chấm gần nhất 2px là đủ thoáng
    }
  };
  dots.forEach((d, i) => place(d, dots.slice(0, i), () => true));
  const drawn = dots.filter((d) => d.id !== state.selected);
  for (const d of drawn) if (blocked(d, d.x)) place(d, drawn, (x) => !blocked(d, x));
  return new Map(dots.map((d) => [d.id, d.x]));
}

function drawChart(g, sel) {
  const chart = $('mainChart'), mode = state.mode, any = S.criteria.some((c) => g[c.key].length);
  chart.replaceChildren();
  chart.toggleAttribute('hidden', !any);
  $('emptyChart').hidden = any;
  $('sizeByCount').disabled = mode !== 'jitter';
  $('chartFootnote').textContent = '';
  if (!any) return;

  const W = widthOf(chart, 1000), H = 492, left = 50, right = 56, top = 66, bottom = 474, cw = (W - left - right) / S.criteria.length;
  chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const plotted = S.criteria.flatMap((c) => g[c.key].map((a) => a.means[c.key]));
  if (sel) for (const c of S.criteria) if (sel.means[c.key] !== null) plotted.push(sel.ci[c.key].lo ?? sel.means[c.key]);
  const lo = state.zero ? 0 : Math.max(1, Math.floor(Math.min(...plotted) * 2) / 2), hi = 5;
  const y = (v) => bottom - ((Math.max(lo, v) - lo) / (hi - lo)) * (bottom - top);

  const tickStep = hi - lo > 1.5 ? 0.5 : 0.25;
  for (let t = lo; t <= hi + 1e-9; t += tickStep) {
    svg(chart, 'line', { x1: left, y1: y(t), x2: W - right, y2: y(t), stroke: Number.isInteger(t) ? C.line : C.grid });
    text(chart, left - 10, y(t) + 4, fmt(t, tickStep < 0.5 ? 2 : 1), { 'text-anchor': 'end', fill: C.axis, 'font-size': 12 });
  }
  text(chart, 2, top - 14, 'Điểm TB', { fill: C.axis });
  const hover = svg(chart, 'g', { 'pointer-events': 'none' });

  // Unit histogram: mọi cột dùng chung một bước chấm để so được độ dài hàng, và chừa mép phải cho CI
  const bins = Math.round((hi - lo) / 0.1), binOf = (v) => Math.min(bins - 1, Math.floor((v - lo) / 0.1 + 1e-9));
  let step = 0;
  if (mode === 'unit') {
    let longest = 1;
    for (const c of S.criteria) { const n = new Array(bins).fill(0); for (const a of g[c.key]) longest = Math.max(longest, ++n[binOf(a.means[c.key])]); }
    step = Math.min(9.8, (bottom - top) / bins, (cw - 86) / longest);
  }
  let belowThreshold = false;

  S.criteria.forEach((c, k) => {
    const key = c.key, x0 = left + k * cw, center = x0 + cw / 2, grp = g[key], ctx = { chart, hover, y, c, grp }, marks = [];
    const st = S.summary(grp, key, state.selected), has = sel && sel.means[key] !== null, isRanked = has && grp.includes(sel);
    text(chart, center, 20, c.vi, { 'text-anchor': 'middle', fill: C.ink, 'font-size': 15, 'font-weight': 650 });
    text(chart, center, 39, `${c.label} · ${grp.length} hãng`, { 'text-anchor': 'middle', fill: C.axis, 'font-size': 12 });
    if (k > 0) svg(chart, 'line', { x1: x0, y1: 50, x2: x0, y2: bottom + 10, stroke: C.line });
    if (!grp.length) text(chart, center, bottom - 12, 'Không có hãng đủ ngưỡng', { 'text-anchor': 'middle', fill: C.axis, 'font-size': 12 });

    if (grp.length && mode !== 'box') {
      svg(chart, 'rect', { x: x0 + 8, y: y(st.q3), width: cw - 16, height: Math.max(1, y(st.q1) - y(st.q3)), fill: C.band });
      svg(chart, 'line', { x1: x0 + 8, y1: y(st.median), x2: x0 + cw - 8, y2: y(st.median), stroke: C.ref, 'stroke-width': 1.5, 'stroke-dasharray': '6 4' });
      if (k === S.criteria.length - 1) { // nhãn trực tiếp ở lề phải, tách nhau ít nhất 14px
        const ym = y(st.median), y3 = Math.min(y(st.q3), ym - 14), y1 = Math.max(y(st.q1), ym + 14);
        for (const [yy, t] of [[y3, 'Q3'], [ym, 'Trung vị'], [y1, 'Q1']]) text(chart, W - right + 5, yy + 4, t, { fill: C.ref });
      }
    }

    const v = has ? sel.means[key] : null, ci = has ? sel.ci[key] : null, others = grp.filter((a) => a.id !== state.selected);
    const ciX = mode === 'unit' ? x0 + cw - 62 : mode === 'box' ? x0 + cw * 0.56 : center;
    let selR = 5.5;

    if (mode === 'jitter') {
      const maxCount = Math.max(1, ...grp.map((a) => a.counts[key]));
      const radius = (a) => (state.size ? Math.max(2.5, Math.sqrt(a.counts[key] / maxCount) * 14) : 4.3);
      if (isRanked) selR = Math.max(5.5, state.size ? radius(sel) : 0);
      const zones = !has ? [] : [
        { x0: -13, x1: 13, y0: y(ci.hi ?? v) - 4, y1: y(ci.lo ?? v) + 4 },
        { x0: -selR - 3, x1: Math.max(selR, 10) + 72, y0: y(v) - 15, y1: y(v) + 18 },
      ];
      const pos = jitter(grp, key, y, radius, cw / 2 - 14, zones);
      for (const a of [...others].sort((p, q) => q.counts[key] - p.counts[key])) marks.push(point(ctx, a, center + pos.get(a.id), y(a.means[key]), radius(a)));
    } else if (mode === 'unit') {
      const rows = new Map();
      for (const a of [...grp].sort((p, q) => p.means[key] - q.means[key])) { const b = binOf(a.means[key]); rows.set(b, [...(rows.get(b) || []), a]); }
      for (const [b, list] of rows) list.forEach((a, j) => marks.push(point(ctx, a, x0 + 14 + (j + 0.5) * step, y(lo + (b + 0.5) * 0.1), step / 2 - 0.5, false)));
    } else if (grp.length) {
      const vals = grp.map((a) => a.means[key]), iqr = st.q3 - st.q1, eps = 1e-10;
      const inside = vals.filter((t) => t >= st.q1 - 1.5 * iqr - eps && t <= st.q3 + 1.5 * iqr + eps);
      const wlo = Math.min(...inside), whi = Math.max(...inside), bw = cw * 0.3, bx = x0 + cw * 0.12, bc = bx + bw / 2;
      whisker(chart, bc, y(wlo), y(whi), '#a3b0c1', 1.6, 11);
      svg(chart, 'rect', { x: bx, y: y(st.q3), width: bw, height: Math.max(2, y(st.q1) - y(st.q3)), fill: '#dde3eb', stroke: '#a3b0c1', rx: 3 });
      svg(chart, 'line', { x1: bx, y1: y(st.median), x2: bx + bw, y2: y(st.median), stroke: C.ref, 'stroke-width': 2.2 });
      for (const a of others) if (a.means[key] < wlo - eps || a.means[key] > whi + eps) marks.push(point(ctx, a, bc + (S.hash(a.id + key) - 0.5) * 26, y(a.means[key]), 4.3));
    }

    // Hãng đang xem: chấm xanh, khoảng tin cậy 95% vẽ đè lên chấm để luôn nhìn thấy, và nhãn trực tiếp
    if (has) {
      const yy = y(v);
      if (mode === 'unit' && isRanked) svg(chart, 'circle', { cx: ciX, cy: yy, r: 3, fill: C.blueDark });
      else marks.push(point(ctx, sel, ciX, yy, isRanked ? selR : 6));
      if (ci.lo !== null) whisker(chart, ciX, y(ci.hi), y(ci.lo), C.blueDark, 2.2, mode === 'unit' ? 6 : 10);
      const lx = ciX + (mode === 'unit' ? 12 : Math.max(selR, 10) + 6), label = { class: 'halo', 'pointer-events': 'none' };
      text(chart, lx, yy - 1, fmt(v), { ...label, fill: C.ink, 'font-size': 15, 'font-weight': 700 });
      text(chart, lx, yy + 13, !isRanked ? 'dưới ngưỡng' : mode === 'unit' ? `hạng ${st.rank}` : `hạng ${st.rank}/${st.n}`, label);
      if (!isRanked) belowThreshold = true;
    }
    rove(marks, key);
  });
  chart.appendChild(hover); // lớp CI khi rê chuột luôn nằm trên cùng

  // Chỉ ghi chú khi hình có điều bất thường cần giải thích
  $('chartFootnote').textContent = (belowThreshold ? 'Vòng nét đứt: hãng đang xem chưa đủ số lượt chấm tối thiểu nên không xếp hạng. ' : '')
    + (state.zero ? 'Trục bắt đầu từ 0 làm các chấm bị dồn lại. ' : '')
    + (state.size && mode === 'jitter' ? 'Diện tích chấm tỷ lệ với số lượt chấm; chấm quá nhỏ được giữ cỡ tối thiểu để còn nhìn thấy. ' : '');
}

/** Một hãng trên biểu đồ. ctx = { chart, hover, y, c, grp }: lớp vẽ, trục tung và nhóm của cột. */
function point(ctx, a, x, yy, r, showCI = true) {
  const { chart, hover, y, c, grp } = ctx, selected = a.id === state.selected, ci = a.ci[c.key];
  const el = svg(chart, 'g', {
    class: 'mark', tabindex: -1, role: 'button', 'data-id': a.id, 'data-key': c.key,
    'aria-label': `${a.name}, ${c.vi}: ${fmt(a.means[c.key])}, ${int(a.counts[c.key])} lượt chấm. Nhấn để chọn.`,
  });
  svg(el, 'circle', { cx: x, cy: yy, r: r + 4, fill: 'transparent' }); // vùng rê chuột rộng hơn chấm
  svg(el, 'circle', {
    cx: x, cy: yy, r, class: 'dot',
    ...(!grp.includes(a) ? { fill: '#fff', stroke: C.blue, 'stroke-width': 2, 'stroke-dasharray': '3 2.5' }
      : { fill: selected ? C.blue : C.dot, 'fill-opacity': selected ? 1 : 0.8, stroke: '#fff', 'stroke-width': selected ? 1.5 : 1 }),
  });
  const enter = (ev) => {
    hover.replaceChildren();
    if (!selected) {
      const bar = showCI && ci.lo !== null;
      if (bar) whisker(hover, x, y(ci.hi), y(ci.lo), '#fff', 5, 9);
      svg(hover, 'circle', { cx: x, cy: yy, r: r + 1, fill: '#7d8ca1', stroke: '#fff', 'stroke-width': 1.5 });
      if (bar) whisker(hover, x, y(ci.hi), y(ci.lo), C.ink, 1.8, 8);
    }
    showTooltip(a, c, grp, ev);
  };
  const leave = () => { hover.replaceChildren(); $('tooltip').hidden = true; };
  el.addEventListener('pointerenter', enter);
  el.addEventListener('pointermove', (ev) => placeTooltip(ev.clientX, ev.clientY));
  el.addEventListener('pointerleave', leave);
  el.addEventListener('focus', () => { const b = el.getBoundingClientRect(); enter({ clientX: b.right, clientY: b.top }); });
  el.addEventListener('blur', leave);
  el.addEventListener('click', () => select(a.id));
  el.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    ev.preventDefault();
    select(a.id);
    chart.querySelector(`[data-key="${c.key}"][data-id="${CSS.escape(a.id)}"]`)?.focus();
  });
  return { el, a };
}

/** Phím Tab chỉ dừng một lần ở mỗi cột; mũi tên lên/xuống chuyển sang hãng có điểm liền kề. */
function rove(marks, key) {
  marks.sort((p, q) => q.a.means[key] - p.a.means[key]);
  marks.forEach((m, i) => m.el.addEventListener('keydown', (ev) => {
    const to = ev.key === 'ArrowUp' ? marks[i - 1] : ev.key === 'ArrowDown' ? marks[i + 1] : null;
    if (to) { ev.preventDefault(); to.el.focus(); }
  }));
  (marks.find((m) => m.a.id === state.selected) || marks[0])?.el.setAttribute('tabindex', 0);
}

function showTooltip(a, c, grp, ev) {
  const st = S.summary(grp, c.key, a.id);
  $('tooltip').innerHTML = `<strong>${esc(a.name)}</strong><span class="muted">${c.vi}</span><br>`
    + `Điểm TB <b>${fmt(a.means[c.key])}</b> · ${textCI(c.key, a.ci[c.key])}<br>`
    + (st.rank ? `Hạng ${st.rank}/${st.n} · percentile ${fmt(st.percentile, 0)}<br>` : 'Dưới ngưỡng, không xếp hạng<br>')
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
const VERDICT = { up: '▲ Cao hơn trung vị', down: '▼ Thấp hơn trung vị', mid: '● Chưa khác rõ trung vị', none: 'Chưa đủ dữ liệu để kết luận' };
function drawScorecards(g, sel) {
  $('metricCards').innerHTML = S.criteria.map((c) => {
    const grp = g[c.key], st = S.summary(grp, c.key, state.selected);
    const name = `<div class="score-name">${c.vi}</div>`;
    if (!sel || sel.means[c.key] === null) return `<div class="score">${name}<div class="score-value">—</div><div class="verdict">Không có lượt chấm</div></div>`;
    const head = `${name}<div class="score-value">${fmt(sel.means[c.key])} <small>/ 5</small></div><div class="score-ci">${textCI(c.key, sel.ci[c.key])}</div>`;
    if (!grp.includes(sel)) return `<div class="score">${head}<div class="verdict">Dưới ngưỡng<small>${int(sel.counts[c.key])} lượt chấm, không xếp hạng</small></div></div>`;
    const v = S.verdict(sel.ci[c.key], st);
    return `<div class="score">${head}`
      + `<div class="score-rank"><span>Hạng <b>${st.rank}</b>/${st.n}</span><span>Percentile <b>${fmt(st.percentile, 0)}</b></span></div>`
      + `<div class="pbar" aria-hidden="true"><i style="width:${st.percentile}%"></i><span class="mid"></span></div>`
      + `<div class="verdict ${v}">${VERDICT[v]}<small>trung vị các hãng ${fmt(st.median)}</small></div></div>`;
  }).join('');
}

/* ---------- 2 · Biểu đồ phễu: điểm theo số lượt chấm ---------- */
/** Đặt nhãn cạnh một chấm: thử bên phải, bên trái (ngang, chếch lên, chếch xuống), trên, dưới; lấy chỗ đè ít vật cản nhất. */
function placeLabel(obstacles, area, x, y, w, h, gap) {
  const beside = [y - h / 2, y - h, y].flatMap((y0) => [[x + gap, y0, 'start', x + gap], [x - gap - w, y0, 'end', x - gap]]);
  const options = [...beside, [x - w / 2, y - gap - h, 'middle', x], [x - w / 2, y + gap, 'middle', x]]
    .map(([x0, y0, anchor, tx]) => {
      const box = { x0, y0, x1: x0 + w, y1: y0 + h };
      const hits = obstacles.filter((o) => o.x1 > box.x0 && o.x0 < box.x1 && o.y1 > box.y0 && o.y0 < box.y1).length;
      const outside = box.x0 < area.x0 || box.x1 > area.x1 || box.y0 < area.y0 || box.y1 > area.y1;
      return { box, anchor, tx, cost: hits + (outside ? 100 : 0) };
    });
  const best = options.reduce((p, q) => (q.cost < p.cost ? q : p));
  obstacles.push(best.box);
  return best;
}

function drawFunnel(g, sel) {
  const chart = $('funnelChart'), key = state.funnel, c = metricOf(key), grp = g[key], ps = S.histStats(pooled[key]);
  chart.replaceChildren();
  const W = widthOf(chart, 620), H = 392, left = 40, right = 96, top = 28, bottom = 338;
  chart.setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (!grp.length || !ps.sd) {
    text(chart, W / 2, H / 2, 'Không có hãng đủ ngưỡng ở tiêu chí này.', { 'text-anchor': 'middle', 'font-size': 13 });
    return;
  }
  const pts = grp.filter((a) => a.id !== state.selected), has = sel && sel.counts[key] > 0;
  const all = has ? [...pts, sel] : pts, ns = all.map((a) => a.counts[key]), vals = all.map((a) => a.means[key]);
  // Trục log bao sát dữ liệu (thêm khoảng 25% mỗi đầu) thay vì làm tròn tới lũy thừa 10
  const lx0 = Math.log10(Math.max(1, Math.min(...ns) / 1.25)), lx1 = Math.max(lx0 + 0.5, Math.log10(Math.max(...ns) * 1.25));
  const x = (n) => left + ((Math.log10(n) - lx0) / (lx1 - lx0)) * (W - left - right), n0 = 10 ** lx0, n1 = 10 ** lx1;
  const lim = (n, z) => [ps.mean - (z * ps.sd) / Math.sqrt(n), ps.mean + (z * ps.sd) / Math.sqrt(n)];
  const [low, high] = lim(Math.max(2, Math.min(...ns)), 3.09);
  const ylo = Math.max(1, Math.floor(Math.min(...vals, low) * 2) / 2), yhi = Math.min(5, Math.ceil(Math.max(...vals, high) * 2) / 2);
  const y = (v) => bottom - ((Math.min(yhi, Math.max(ylo, v)) - ylo) / (yhi - ylo)) * (bottom - top);

  for (let t = ylo; t <= yhi + 1e-9; t += 0.5) {
    svg(chart, 'line', { x1: left, y1: y(t), x2: W - right, y2: y(t), stroke: C.grid });
    text(chart, left - 8, y(t) + 4, fmt(t, 1), { 'text-anchor': 'end', fill: C.axis, 'font-size': 12 });
  }
  for (let p = Math.floor(lx0); p <= Math.ceil(lx1); p++) for (const m of [1, 2, 5]) {
    const n = m * 10 ** p;
    if (n < n0 || n > n1) continue;
    svg(chart, 'line', { x1: x(n), y1: top, x2: x(n), y2: bottom, stroke: C.grid });
    text(chart, x(n), bottom + 18, int(n), { 'text-anchor': 'middle', fill: C.axis, 'font-size': 12 });
  }
  text(chart, 2, 12, 'Điểm TB', { fill: C.axis });
  text(chart, (left + W - right) / 2, bottom + 42, 'Số lượt chấm của hãng (thang log)', { 'text-anchor': 'middle', 'font-size': 12.5 });

  // Vùng phễu 95% (tô) và đường 99,8% (gạch), ghi nhãn ngay ở đầu rộng của phễu
  const grid = Array.from({ length: 81 }, (_, i) => 10 ** (lx0 + ((lx1 - lx0) * i) / 80));
  const edge = (z, side) => grid.map((n) => `${x(n)},${y(lim(n, z)[side])}`);
  svg(chart, 'polygon', { points: [...edge(1.96, 1), ...edge(1.96, 0).reverse()].join(' '), fill: C.band });
  for (const side of [0, 1]) svg(chart, 'polyline', { points: edge(3.09, side).join(' '), fill: 'none', stroke: C.ref, 'stroke-width': 1.2, 'stroke-dasharray': '6 4' });
  svg(chart, 'line', { x1: left, y1: y(ps.mean), x2: W - right, y2: y(ps.mean), stroke: C.ref, 'stroke-width': 1.5 });
  text(chart, W - right + 6, y(ps.mean) + 4, `TB chung ${fmt(ps.mean)}`, { fill: C.ref, 'font-size': 12, 'font-weight': 600 });
  for (const [z, label] of [[1.96, '95%'], [3.09, '99,8%']]) {
    const [l, h] = lim(n0 * 1.06, z);
    if (h < yhi) text(chart, left + 5, y(h) + (z < 2 ? 14 : -7), label, { fill: C.ref });
    else if (l > ylo) text(chart, left + 5, y(l) + (z < 2 ? -6 : 15), label, { fill: C.ref });
  }

  const hover = svg(chart, 'g', { 'pointer-events': 'none' }), ctx = { chart, hover, y, c, grp };
  const marks = pts.map((a) => point(ctx, a, x(a.counts[key]), y(a.means[key]), 4.5));
  const obstacles = all.map((a) => ({ x0: x(a.counts[key]) - 5, x1: x(a.counts[key]) + 5, y0: y(a.means[key]) - 5, y1: y(a.means[key]) + 5 }));
  const area = { x0: left, x1: W - right + 60, y0: 2, y1: bottom };
  if (has) {
    const n = sel.counts[key], ci = sel.ci[key], note = `${fmt(sel.means[key])} · ${int(n)} lượt chấm`;
    marks.push(point(ctx, sel, x(n), y(sel.means[key]), 5.5));
    if (ci.lo !== null) {
      whisker(chart, x(n), y(ci.hi), y(ci.lo), C.blueDark, 2.2, 10);
      obstacles.push({ x0: x(n) - 10, x1: x(n) + 10, y0: y(ci.hi), y1: y(ci.lo) });
    }
    const w = Math.max(sel.name.length * 7.6, note.length * 5.9), at = placeLabel(obstacles, area, x(n), y(sel.means[key]), w, 32, 15);
    const label = { 'text-anchor': at.anchor, class: 'halo', 'pointer-events': 'none' };
    text(chart, at.tx, at.box.y0 + 13, sel.name, { ...label, fill: C.ink, 'font-size': 14, 'font-weight': 700 });
    text(chart, at.tx, at.box.y0 + 28, note, label);
  }
  // Ghi tên hãng cao nhất và thấp nhất
  const byMean = [...grp].sort((p, q) => q.means[key] - p.means[key]);
  for (const a of new Set([byMean[0], byMean[byMean.length - 1]])) {
    if (a.id === state.selected) continue;
    const at = placeLabel(obstacles, area, x(a.counts[key]), y(a.means[key]), a.name.length * 6, 14, 9);
    text(chart, at.tx, at.box.y0 + 11, a.name, { 'text-anchor': at.anchor, class: 'halo', 'pointer-events': 'none' });
  }
  rove(marks, key);
  chart.appendChild(hover);
}

/* ---------- Số review mỗi hãng ---------- */
function drawCounts(sel) {
  const maxN = Math.max(0, ...airlines.map((a) => a.n));
  let bins = [];
  for (let i = 0; i < COUNT_BINS.length - 1; i++) {
    const a = COUNT_BINS[i], b = COUNT_BINS[i + 1] - 1;
    if (a > maxN) break;
    bins.push([a, b, airlines.filter((x) => x.n >= a && x.n <= b).length]);
  }
  bins = bins.slice(Math.max(0, bins.findIndex((b) => b[2] > 0)));
  const peak = Math.max(1, ...bins.map((b) => b[2]));
  $('countDistribution').innerHTML = bins.map(([a, b, n]) => {
    const has = sel && sel.n >= a && sel.n <= b;
    return `<div class="bar-row${has ? ' own' : ''}"><span>${b === Infinity ? `từ ${int(a)}` : `${int(a)}–${int(b)}`}</span>`
      + `<div class="bar-track"><div class="bar-fill" style="width:${(100 * n) / peak}%"></div></div><span class="bar-value">${n} hãng</span></div>`;
  }).join('');
}

/* ---------- 3 · Likert phân kỳ cho 6 tiêu chí ---------- */
function drawLikert(sel) {
  const share = (h) => { const n = h.reduce((s, x) => s + x, 0); return { n, p: h.map((x) => (n ? x / n : 0)) }; };
  const rows = S.criteria.map((c) => ({ c, own: share(sel ? sel.hist[c.key] : [0, 0, 0, 0, 0]), all: share(pooled[c.key]) }));
  const side = (p) => Math.max(p[0] + p[1] + p[2] / 2, p[4] + p[3] + p[2] / 2);
  const scale = 50 / Math.max(0.5, ...rows.flatMap((r) => [side(r.own.p), side(r.all.p)])); // % bề rộng cho mỗi đơn vị tỷ lệ
  const bar = ({ n, p }, who, cls) => {
    const name = `<span class="likert-who" title="${esc(who)}">${esc(who)}</span>`;
    if (!n) return `<div class="likert-row ${cls}">${name}<div class="likert-track"></div><span class="likert-top">—</span></div>`;
    let x = 50 - (p[0] + p[1] + p[2] / 2) * scale;
    const segs = p.map((v, i) => {
      const s = `<span class="seg" style="left:${x}%;width:${v * scale}%;background:${LIKERT[i]}" title="${esc(who)} · ${i + 1} điểm: ${fmt(100 * v, 0)}%"></span>`;
      x += v * scale;
      return s;
    }).join('');
    const spoken = p.map((v, i) => `${i + 1} điểm ${fmt(100 * v, 0)}%`).join(', ');
    return `<div class="likert-row ${cls}">${name}<div class="likert-track" role="img" aria-label="${esc(who)}: ${spoken}">${segs}</div><span class="likert-top">${fmt(100 * (p[3] + p[4]), 0)}%</span></div>`;
  };
  $('likert').innerHTML = rows.map((r) => `<div class="likert-group"><h3>${r.c.vi} <small>${int(r.own.n)} lượt chấm</small></h3>`
    + bar(r.own, state.selected, 'own') + bar(r.all, 'Mọi hãng gộp lại', 'peer') + '</div>').join('');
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
  $('tableHead').innerHTML = '<th scope="col" class="num">Hạng</th><th scope="col">Hãng</th><th scope="col" class="num">Review</th>'
    + S.metrics.map((m) => {
      const on = m.key === key;
      return `<th scope="col" class="num${on ? ' sorted' : ''}" aria-sort="${on ? 'descending' : 'none'}"><button data-sort="${m.key}" title="Xếp theo ${m.vi.toLowerCase()}, cao xuống thấp">${m.short}${on ? ' ▼' : ''}</button></th>`;
    }).join('') + '<th scope="col" class="num">Percentile</th>';
  const cell = (a, m) => {
    const on = m.key === key, shown = a.means[m.key] !== null && a.counts[m.key] >= min;
    return `<td class="num${on ? ' sorted' : ''}">${shown ? fmtMetric(m.key, a.means[m.key]) : '—'}${on && shown ? `<small>${fmtCI(m.key, a.ci[m.key])}</small>` : ''}</td>`;
  };
  $('rankingBody').innerHTML = rows.map((a) => {
    const st = grp.includes(a) ? S.summary(grp, key, a.id) : null;
    return `<tr class="${a.id === state.selected ? 'selected' : ''}" data-select="${esc(a.id)}"><td class="num">${st ? st.rank : '—'}</td>`
      + `<td><button data-select="${esc(a.id)}">${esc(a.name)}</button></td><td class="num">${int(a.n)}</td>`
      + S.metrics.map((m) => cell(a, m)).join('') + `<td class="num">${st ? fmt(st.percentile, 0) : '—'}</td></tr>`;
  }).join('');
  $('tableEmpty').hidden = rows.length > 0;
  $('exportButton').disabled = !airlines.some((a) => a.n >= min);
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
  const blob = new Blob(['\ufeff' + lines.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob), link = document.createElement('a');
  link.href = url; link.download = 'airline-peer-summary.csv'; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  message('Đã xuất bảng tổng hợp của nhóm so sánh hiện tại (airline-peer-summary.csv).');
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
  $('dataLabel').textContent = `${int(DATA.n)} review của ${DATA.airlines.length} hãng bay trên Skytrax, ${DATA.yearMin}–${DATA.yearMax}. Chọn một hãng để đặt điểm của hãng cạnh các hãng còn lại ở sáu tiêu chí.`;

  $('airlineSelect').addEventListener('change', (e) => select(e.target.value));
  $('minimum').addEventListener('input', (e) => { state.minIdx = +e.target.value; render(); });
  $('sizeByCount').addEventListener('change', (e) => { state.size = e.target.checked; render(); });
  $('zeroAxis').addEventListener('change', (e) => { state.zero = e.target.checked; render(); });
  for (const b of document.querySelectorAll('.segmented button')) b.addEventListener('click', () => { state.mode = b.dataset.mode; render(); });
  $('funnelCriterion').addEventListener('change', (e) => { state.funnel = e.target.value; drawFunnel(groups(), airlines.find((a) => a.id === state.selected)); });
  $('sortCriterion').addEventListener('change', (e) => { state.sort = e.target.value; drawTable(groups()); });
  $('tableSearch').addEventListener('input', (e) => { state.search = e.target.value; drawTable(groups()); });
  $('tableHead').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sort]');
    if (!b) return;
    state.sort = b.dataset.sort; $('sortCriterion').value = state.sort; drawTable(groups());
    $('tableHead').querySelector(`[data-sort="${state.sort}"]`).focus();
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
    if (row) { select(row.dataset.select); $('profile').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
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
  let width = innerWidth, frame = 0;
  addEventListener('resize', () => {
    if (innerWidth === width) return;
    width = innerWidth;
    widths.clear();
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  });

  syncControls();
  recompute();
  render();
}

init();

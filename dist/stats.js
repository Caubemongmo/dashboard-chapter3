/* Lõi thống kê của dashboard: giải mã dữ liệu, tổng hợp theo hãng, phân vị, hạng, percentile.
   Không phụ thuộc DOM, chạy được cả trong trình duyệt lẫn Node (tests/stats.test.cjs). */
(function (root) {
  'use strict';

  // Sáu tiêu chí chấm 1–5 của Skytrax: đóng vai trò bốn tiêu chí chấm speaker trong Chapter 3.
  const criteria = [
    { key: 'seat_comfort', label: 'Seat comfort', vi: 'Ghế ngồi', short: 'Ghế ngồi' },
    { key: 'cabin_service', label: 'Cabin service', vi: 'Phục vụ trên khoang', short: 'Phục vụ' },
    { key: 'food_bev', label: 'Food & beverage', vi: 'Đồ ăn, thức uống', short: 'Đồ ăn' },
    { key: 'entertainment', label: 'Entertainment', vi: 'Giải trí', short: 'Giải trí' },
    { key: 'ground_service', label: 'Ground service', vi: 'Dịch vụ mặt đất', short: 'Mặt đất' },
    { key: 'value_for_money', label: 'Value for money', vi: 'Đáng đồng tiền', short: 'Đáng tiền' },
  ];
  // Hai chỉ số khác thang, chỉ dùng trong bảng và thẻ tóm tắt (không vẽ chung trục 1–5).
  const extras = [
    { key: 'overall', label: 'Overall', vi: 'Điểm tổng thể', short: 'Tổng thể /10' },
    { key: 'recommend', label: 'Recommended', vi: 'Tỷ lệ khuyên dùng', short: 'Khuyên dùng' },
  ];
  const metrics = [...criteria, ...extras];

  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

  /** Phân vị nội suy tuyến tính tại vị trí (N-1)*p. */
  function quantile(values, p) {
    if (!values.length) return null;
    const a = [...values].sort((x, y) => x - y);
    const i = (a.length - 1) * p;
    const lo = Math.floor(i);
    return a[lo] + (a[Math.ceil(i)] - a[lo]) * (i - lo);
  }

  /** Số giả ngẫu nhiên cố định theo chuỗi, dùng làm độ lệch ngang (jitter) ổn định giữa các lần vẽ. */
  function hash(s) {
    let h = 2166136261;
    for (const ch of String(s)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); }
    return (h >>> 0) / 4294967296;
  }

  /** Giải mã chuỗi nén do scripts/prepare_data.py tạo thành các cột kiểu mảng số. */
  function decode(payload) {
    const W = payload.width, N = payload.rows.length / W, s = payload.rows;
    if (!Number.isInteger(N)) throw Error('Dữ liệu nén bị hỏng.');
    const cols = {
      airline: new Uint8Array(N), cabin: new Uint8Array(N), traveller: new Uint8Array(N),
      year: new Uint16Array(N), overall: new Uint8Array(N), recommend: new Uint8Array(N),
      scores: criteria.map(() => new Uint8Array(N)),
    };
    for (let i = 0, o = 0; i < N; i++, o += W) {
      cols.airline[i] = parseInt(s.substr(o, 2), 36);
      cols.cabin[i] = +s[o + 2];
      cols.traveller[i] = +s[o + 3];
      cols.year[i] = payload.yearBase + parseInt(s[o + 4], 36);
      for (let k = 0; k < criteria.length; k++) cols.scores[k][i] = +s[o + 5 + k];
      cols.overall[i] = parseInt(s[o + 11], 36);
      cols.recommend[i] = +s[o + 12]; // 0 thiếu, 1 no, 2 yes
    }
    return { ...payload, n: N, cols };
  }

  /** Mã hóa ngược một danh sách review (dùng cho kiểm thử). */
  function encode(rows, airlines, yearBase = 2000) {
    const b36 = (n, w) => n.toString(36).padStart(w, '0');
    return {
      width: 13, yearBase, airlines, cabins: ['Economy Class'], travellers: ['Solo Leisure'],
      rows: rows.map((r) => b36(airlines.indexOf(r.airline), 2) + (r.cabin || 0) + (r.traveller || 0)
        + b36((r.year || 2015) - yearBase, 1) + criteria.map((c) => r[c.key] || 0).join('')
        + b36(r.overall || 0, 1) + (r.recommend === undefined ? 0 : r.recommend + 1)).join(''),
    };
  }

  /** Phân vị 97,5% của phân phối t Student với df bậc tự do (dùng cho CI 95% hai phía). */
  function t975(df) {
    if (!(df >= 1)) return null;
    const exact = [12.706205, 4.302653, 3.182446, 2.776445, 2.570582, 2.446912, 2.364624, 2.306004, 2.262157, 2.228139];
    if (df <= 10) return exact[Math.floor(df) - 1];
    const z = 1.959964, z3 = z ** 3, z5 = z ** 5, z7 = z ** 7;
    // Khai triển Cornish–Fisher, sai lệch so với giá trị chính xác < 2e-4 khi df > 10
    return z + (z3 + z) / (4 * df) + (5 * z5 + 16 * z3 + 3 * z) / (96 * df ** 2)
      + (3 * z7 + 19 * z5 + 17 * z3 - 15 * z) / (384 * df ** 3);
  }

  /** CI 95% cho trung bình, tính từ histogram điểm (h[i] = số lượt chấm i+1 điểm).
      Không có CI khi chỉ có một lượt chấm hoặc mọi lượt chấm bằng nhau: mẫu không cho biết độ phân tán,
      và một khoảng rộng bằng 0 sẽ bị đọc nhầm là chắc chắn tuyệt đối. */
  function meanCI(h, min = 1, max = h.length) {
    const st = histStats(h);
    if (!st.sd) return { ...st, lo: null, hi: null, half: null };
    const half = (t975(st.n - 1) * st.sd) / Math.sqrt(st.n);
    return { ...st, half, lo: Math.max(min, st.mean - half), hi: Math.min(max, st.mean + half) };
  }

  /** Khoảng Wilson 95% cho tỷ lệ yes/n, trả về theo phần trăm. */
  function wilson(yes, n) {
    if (!n) return { lo: null, hi: null };
    const z = 1.959964, p = yes / n, d = 1 + (z * z) / n;
    const center = (p + (z * z) / (2 * n)) / d;
    const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
    return { lo: 100 * Math.max(0, center - half), hi: 100 * Math.min(1, center + half) };
  }

  /** Lọc review theo nhóm đồng hạng (hạng ghế, loại khách, khoảng năm) rồi tổng hợp theo hãng. */
  function aggregate(data, filter = {}) {
    const { cabin = -1, traveller = -1, from = 0, to = 9999 } = filter;
    const c = data.cols, K = criteria.length;
    const acc = data.airlines.map((name) => ({
      id: name, name, n: 0,
      hist: criteria.map(() => [0, 0, 0, 0, 0, 0]),
      overallHist: new Array(11).fill(0), recYes: 0, recN: 0,
    }));
    for (let i = 0; i < data.n; i++) {
      if (cabin >= 0 && c.cabin[i] !== cabin) continue;
      if (traveller >= 0 && c.traveller[i] !== traveller) continue;
      const y = c.year[i];
      if (y < from || y > to) continue;
      const a = acc[c.airline[i]];
      a.n++;
      for (let k = 0; k < K; k++) { const v = c.scores[k][i]; if (v) a.hist[k][v]++; }
      if (c.overall[i]) a.overallHist[c.overall[i]]++;
      if (c.recommend[i]) { a.recN++; if (c.recommend[i] === 2) a.recYes++; }
    }
    return acc.filter((a) => a.n > 0).map((a) => {
      const means = {}, counts = {}, hist = {}, ci = {};
      criteria.forEach((cr, k) => {
        const h = a.hist[k].slice(1), m = meanCI(h, 1, 5);
        hist[cr.key] = h;
        counts[cr.key] = m.n;
        means[cr.key] = m.mean;
        ci[cr.key] = { lo: m.lo, hi: m.hi };
      });
      const o = meanCI(a.overallHist.slice(1), 1, 10);
      counts.overall = o.n; means.overall = o.mean; ci.overall = { lo: o.lo, hi: o.hi };
      counts.recommend = a.recN;
      means.recommend = a.recN ? (100 * a.recYes) / a.recN : null;
      ci.recommend = wilson(a.recYes, a.recN);
      return { id: a.id, name: a.name, n: a.n, means, counts, hist, ci };
    });
  }

  /** Hãng đủ điều kiện ở một chỉ số: có ít nhất `minimum` lượt chấm cho chính chỉ số đó. */
  function eligible(airlines, key, minimum) {
    return airlines.filter((a) => a.counts[key] > 0 && a.counts[key] >= minimum);
  }

  /** Mốc nhóm (Q1, trung vị, Q3) và vị trí của hãng `id` trong nhóm. */
  function summary(group, key, id) {
    const vals = group.map((s) => s.means[key]);
    const q1 = quantile(vals, 0.25), median = quantile(vals, 0.5), q3 = quantile(vals, 0.75);
    const s = group.find((x) => x.id === id);
    if (!s) return { q1, median, q3, n: group.length };
    const v = s.means[key], eps = 1e-10;
    const less = vals.filter((x) => x < v - eps).length;
    const equal = vals.filter((x) => Math.abs(x - v) <= eps).length;
    const greater = vals.length - less - equal;
    return {
      q1, median, q3, iqr: q3 - q1, n: vals.length, score: v,
      rank: greater + 1, percentile: (100 * (less + 0.5 * equal)) / vals.length,
      less, equal, greater, delta: v - median,
    };
  }

  /** So CI 95% của một hãng với trung vị nhóm (st lấy từ summary).
      'up' / 'down': cả khoảng nằm trên / dưới trung vị. 'mid': khoảng chứa trung vị, tức chưa đủ bằng chứng
      là khác, không có nghĩa là bằng nhau. 'none': không có CI, hoặc không có hãng khác để so. */
  function verdict(ci, st) {
    if (!ci || ci.lo === null || st.n < 2) return 'none';
    return ci.lo > st.median ? 'up' : ci.hi < st.median ? 'down' : 'mid';
  }

  /** Độ lệch chuẩn mẫu (n-1) tính từ histogram điểm 1–5. */
  function histStats(h) {
    const n = h.reduce((s, x) => s + x, 0);
    if (!n) return { n, mean: null, sd: null };
    const m = h.reduce((s, x, i) => s + x * (i + 1), 0) / n;
    const ss = h.reduce((s, x, i) => s + x * (i + 1 - m) ** 2, 0);
    return { n, mean: m, sd: n > 1 ? Math.sqrt(ss / (n - 1)) : null };
  }

  const api = { criteria, extras, metrics, mean, quantile, hash, decode, encode, aggregate, eligible, summary, verdict, histStats, t975, meanCI, wilson };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DashboardStats = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);

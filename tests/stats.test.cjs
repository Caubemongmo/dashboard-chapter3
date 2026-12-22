// Kiểm tra lõi thống kê và dữ liệu Skytrax đã đóng gói. Chạy: node tests/stats.test.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const S = require('../dist/stats.js');

// Phân vị nội suy tuyến tính
assert.equal(S.quantile([1, 2, 3, 4], 0.25), 1.75);
assert.equal(S.quantile([1, 2, 3, 4], 0.5), 2.5);
assert.equal(S.quantile([], 0.5), null);

// Mã hóa -> giải mã -> tổng hợp trên dữ liệu nhỏ
const all = (v) => Object.fromEntries(S.criteria.map((c) => [c.key, v]));
const rows = [
  { airline: 'A', ...all(5), overall: 10, recommend: 1, year: 2015 },
  { airline: 'A', ...all(3), entertainment: 0, overall: 6, recommend: 0, year: 2018 },
  { airline: 'B', ...all(4), overall: 8, recommend: 1, year: 2015 },
  { airline: 'C', ...all(2), overall: 2, year: 2015 },
];
const data = S.decode(S.encode(rows, ['A', 'B', 'C']));
assert.equal(data.n, 4);
let airlines = S.aggregate(data);
const A = airlines.find((a) => a.id === 'A');
assert.equal(A.n, 2);
assert.equal(A.means.seat_comfort, 4);
assert.equal(A.counts.entertainment, 1, 'điểm thiếu không được tính vào số lượt chấm');
assert.equal(A.means.entertainment, 5);
assert.equal(A.means.overall, 8);
assert.equal(A.means.recommend, 50);
assert.equal(airlines.find((a) => a.id === 'C').counts.recommend, 0);
assert.deepEqual(A.hist.seat_comfort, [0, 0, 1, 0, 1]);

// Hạng kiểu 1,2,2,4 và percentile = (thấp hơn + 0.5 × đồng điểm) / N
let st = S.summary(airlines, 'seat_comfort', 'A');
assert.equal(st.rank, 1); assert.equal(st.equal, 2); assert.equal(st.percentile, 200 / 3); assert.equal(st.n, 3);
assert.equal(S.summary(airlines, 'seat_comfort', 'C').rank, 3);
assert.equal(S.summary([], 'seat_comfort', 'A').median, null);

// Ngưỡng số lượt chấm áp dụng riêng từng tiêu chí
assert.equal(S.eligible(airlines, 'seat_comfort', 2).length, 1);
assert.equal(S.eligible(airlines, 'entertainment', 2).length, 0);

// Bộ lọc năm
airlines = S.aggregate(data, { from: 2016, to: 2019 });
assert.equal(airlines.length, 1); assert.equal(airlines[0].n, 1);

// Độ lệch chuẩn mẫu từ histogram
const hs = S.histStats([0, 0, 1, 0, 1]);
assert.equal(hs.mean, 4); assert.equal(hs.sd, Math.SQRT2);
assert.equal(S.histStats([0, 0, 0, 0, 1]).sd, null);

// Khoảng tin cậy 95% (giá trị tham chiếu tính bằng scipy)
const near = (a, b, tol = 1e-4) => assert.ok(Math.abs(a - b) < tol, `${a} ≠ ${b}`);
near(S.t975(5), 2.5705818); near(S.t975(30), 2.0422725); near(S.t975(1000), 1.9623391);
const ci = S.meanCI([10, 20, 30, 25, 15]);
near(ci.lo, 2.9117353); near(ci.hi, 3.3882647);
assert.equal(S.meanCI([0, 0, 0, 1, 0]).lo, null, 'một lượt chấm thì không có CI');
assert.equal(S.meanCI([0, 0, 0, 0, 12]).lo, null, '12 lượt đều 5 điểm: không có CI rộng bằng 0');

// Kết luận so với trung vị nhóm
const vs = (lo, hi, n = 5) => S.verdict({ lo, hi }, { median: 3, n });
assert.equal(vs(3.1, 3.5), 'up'); assert.equal(vs(2.1, 2.9), 'down'); assert.equal(vs(2.9, 3.4), 'mid');
assert.equal(vs(null, null), 'none', 'không có CI thì không kết luận');
assert.equal(vs(3.1, 3.5, 1), 'none', 'không có hãng khác thì không kết luận');
const w = S.wilson(30, 50);
near(w.lo, 46.181438, 1e-3); near(w.hi, 72.391610, 1e-3);
assert.deepEqual(A.ci.seat_comfort, { lo: 1, hi: 5 }, 'n = 2: khoảng rất rộng, bị chặn trong thang 1–5');

// Dữ liệu thật: khớp với data/processed/airline_category_summary.csv do pandas tính
require('../dist/data.js');
const real = S.decode(globalThis.SKYTRAX_DATA);
assert.equal(real.n, 61183);
const agg = S.aggregate(real);
assert.equal(agg.length, 81);
assert.equal(agg.reduce((s, a) => s + a.n, 0), 61183);
// Mọi CI, ở mọi bộ lọc, phải rộng hơn 0 và chứa điểm trung bình
for (const f of [{}, { cabin: 0 }, { cabin: 1 }, { cabin: 2 }, { cabin: 3 }, { cabin: 3, traveller: 3 }, { from: 2010, to: 2010 }]) {
  for (const a of S.aggregate(real, f)) for (const m of S.metrics) {
    const { lo, hi } = a.ci[m.key], v = a.means[m.key];
    if (lo !== null) assert.ok(hi - lo > 1e-6 && lo <= v + 1e-9 && v <= hi + 1e-9, `${a.id} ${m.key} ${lo} ${v} ${hi}`);
  }
}
const csv = fs.readFileSync(path.join(__dirname, '../data/processed/airline_category_summary.csv'), 'utf8')
  .replace(/^﻿/, '').trim().split(/\r?\n/).slice(1);
for (const line of csv) {
  const parts = line.split(',');
  const [total, count, avg, category] = [+parts.pop(), +parts.pop(), +parts.pop(), parts.pop()];
  const airline = parts.join(',').replace(/^"|"$/g, '');
  const a = agg.find((x) => x.id === airline);
  assert.ok(a, airline);
  assert.equal(a.n, total, airline);
  assert.equal(a.counts[category], count, `${airline} ${category}`);
  assert.ok(Math.abs(a.means[category] - avg) < 1e-4, `${airline} ${category}`);
}
console.log(`Đạt: lõi thống kê + ${real.n.toLocaleString('vi-VN')} review Skytrax, ${agg.length} hãng; ${csv.length} ô hãng × tiêu chí khớp pandas.`);

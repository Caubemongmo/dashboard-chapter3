# Tái hiện Dashboard Chapter 3 với dữ liệu Skytrax

Tái hiện dashboard **Chapter 3 – Comparing Individual Performance with Peers** trong *The Big Book of Dashboards* (Wexler, Shaffer, Cotgreave). Bản gốc so sánh điểm của một speaker với các speaker khác ở cùng hội nghị. Bản này dùng dữ liệu thật **Skytrax Airline Reviews** để so sánh một hãng bay với 80 hãng còn lại.

## Chạy dashboard

Nhấp đúp **Mo-Dashboard.cmd**, hoặc chạy:

```powershell
python serve.py
```

Nếu máy không có Python, mở trực tiếp `dist/index.html`. Dashboard không cần cài thư viện, không cần Internet và không dùng CDN.

## Ánh xạ từ sách sang dữ liệu hãng bay

| Chapter 3 (speaker hội nghị) | Bản này (hãng bay) |
|---|---|
| Speaker | Hãng bay (81 hãng) |
| 4 tiêu chí chấm 1–5 | 6 tiêu chí Skytrax chấm 1–5: ghế ngồi, phục vụ trên khoang, đồ ăn và thức uống, giải trí, dịch vụ mặt đất, đáng đồng tiền |
| Số phiếu đánh giá (response count) | Số lượt chấm của hãng, đếm khi gom theo hãng, vì mỗi dòng là một review |
| Ô nhập speaker ID | Ô chọn hãng |
| Lọc "minimum number of reviews" | Thanh trượt "Số lượt chấm tối thiểu", áp dụng riêng cho từng tiêu chí |
| "Resize by response count" (Hình 3.3) | Công tắc "Cỡ chấm theo số lượt chấm" |
| Jitter plot + dải tứ phân vị + trung vị (Hình 3.1, 3.4) | Phần 1, kiểu "Jitter" |
| Unit histogram (Hình 3.14) | Phần 1, kiểu "Unit histogram" |
| Box plot (Hình 3.9, 3.16) | Phần 1, kiểu "Box plot" |
| Trục bắt đầu từ 0 (Hình 3.10) | Công tắc "Trục bắt đầu từ 0" để so sánh |
| Tooltip khi rê chuột (Hình 3.2) | Tooltip: điểm, CI 95%, hạng, percentile, số lượt chấm |
| Bảng KPI xếp hạng và percentile (Hình 3.5) | Thẻ điểm dưới biểu đồ, và bảng xếp hạng ở phần 4 |
| Histogram số phản hồi (Hình 3.7) | Panel "Số review mỗi hãng" |

## Bố cục

1. **Hồ sơ hãng đang xem**: một câu nhận xét tự động (tiêu chí mạnh nhất và yếu nhất), số tiêu chí cao hơn, ngang hoặc thấp hơn trung vị, cùng 4 KPI: số review, điểm tổng thể /10, tỷ lệ khuyên dùng, số hãng so sánh.
2. **Phần 1 · Vị trí của hãng ở từng tiêu chí**: jitter plot như trong sách. Hãng đang xem có vạch **khoảng tin cậy 95%** và nhãn điểm, hạng ghi thẳng trên biểu đồ. Rê chuột lên hãng khác thì hiện CI của hãng đó. Dưới mỗi cột là thẻ điểm gồm điểm, CI, hạng, thanh percentile và kết luận so với trung vị.
3. **Phần 2 · Biểu đồ phễu (funnel plot)**: điểm trung bình theo số lượt chấm (trục log), kèm giới hạn 95% và 99,8% quanh trung bình chung. Biểu đồ cho thấy hãng ít lượt chấm thì điểm kém chắc chắn hơn, và hãng nào khác trung bình chung một cách rõ ràng.
4. **Phần 3 · Phía sau điểm trung bình**: thanh Likert phân kỳ cho cả 6 tiêu chí. Mỗi tiêu chí có một thanh của hãng đang xem và một thanh của mọi review trong nhóm, để thấy điều mà con số trung bình che đi.
5. **Phần 4 · Bảng xếp hạng**: thêm cột CI 95% của chỉ số đang dùng để xếp.

Ngoài ra còn **bộ lọc nhóm so sánh** theo hạng ghế, loại hành khách và năm review. Ví dụ, chọn First Class: mỗi hãng chỉ còn vài chục lượt chấm nên CI rộng ra rõ rệt, và nhiều hãng chuyển sang "ngang trung vị".

## Khoảng tin cậy 95%

- Điểm 1–5 và điểm tổng thể /10: `trung bình ± t(0,975; n−1) × s / √n`, với `s` là độ lệch chuẩn mẫu của các lượt chấm. Giá trị t: tra bảng khi n−1 ≤ 10, dùng khai triển Cornish–Fisher khi lớn hơn (sai lệch < 2·10⁻⁴ so với scipy). CI được cắt trong thang điểm.
- Tỷ lệ khuyên dùng: khoảng Wilson.
- Kết luận trên thẻ điểm: "Cao hơn trung vị" khi cả CI nằm trên trung vị các hãng, "Thấp hơn trung vị" khi cả CI nằm dưới, và "Ngang trung vị" khi CI chứa trung vị.
- Biểu đồ phễu: `TB chung ± z·σ/√n`, với z = 1,96 (95%) và 3,09 (99,8%); σ là độ lệch chuẩn của mọi lượt chấm trong nhóm so sánh.
- CI chỉ phản ánh sai số do số lượt chấm có hạn. Nó không sửa được thiên lệch do review Skytrax là mẫu tự chọn.

## Dữ liệu

- Nguồn: Kaggle [efehandanisman/skytrax-airline-reviews](https://www.kaggle.com/datasets/efehandanisman/skytrax-airline-reviews), thu thập từ airlinequality.com vào mùa xuân 2019. Tệp `capstone_airline_reviews3.xlsx` gồm 131.895 dòng và 17 cột.
- Làm sạch (`scripts/prepare_data.py`, nhật ký ở `data/processed/cleaning_report.txt`):
  - Bỏ các dòng trống xen kẽ trong tệp gốc, còn 65.947 dòng.
  - Bỏ 4.764 review trùng lặp hoàn toàn, còn **61.183 review của 81 hãng, 2002–2019**.
  - Lấy năm từ `review_date` (dạng "8th May 2019").
  - Điểm bỏ trống được giữ là thiếu, không điền giá trị. Mỗi tiêu chí đếm số lượt chấm riêng: giải trí thiếu 34%, dịch vụ mặt đất thiếu 39%.
  - `cabin` và `traveller_type` bị thiếu được gán "Không rõ".
- Tệp đầu ra:
  - `dist/data.js`: dữ liệu nén khoảng 780 KB cho dashboard (13 ký tự cho mỗi review).
  - `data/processed/reviews_clean.csv`: từng review đã làm sạch, bỏ cột văn bản tự do. Dùng được trong Tableau hoặc Power BI.
  - `data/processed/airline_category_summary.csv`: bảng hãng × tiêu chí dạng long, gồm `avg_score`, `response_count`, `total_reviews`.

Để chạy lại bước làm sạch: tải tệp xlsx về `data/raw/` (không commit vì nặng 24 MB), rồi chạy:

```powershell
python scripts/prepare_data.py
```

Script cần `pandas` và `openpyxl`.

## Quy ước thống kê

- Mỗi hãng là một quan sát trong phân bố: hãng nhiều review không được trọng số lớn hơn khi tính phân vị.
- Ở mỗi tiêu chí, nhóm gồm các hãng có số lượt chấm ≥ ngưỡng. Hãng chọn dưới ngưỡng vẫn được vẽ bằng vòng nét đứt, nhưng không xếp hạng.
- Phân vị dùng nội suy tuyến tính tại `(N-1)*p`. Hạng = 1 + số hãng điểm cao hơn (đồng hạng kiểu 1, 2, 2, 4).
- Percentile rank = `100 × (số hãng thấp hơn + 0,5 × số hãng đồng điểm) / N`.
- Box plot có râu tới quan sát xa nhất trong khoảng `[Q1 − 1,5·IQR, Q3 + 1,5·IQR]`.
- Độ lệch chuẩn là độ lệch chuẩn mẫu (n − 1), tính từ histogram điểm 1–5.
- Review trên Skytrax do hành khách tự gửi, nên không phải mẫu đại diện cho mọi hành khách.

## Cấu trúc

```
dist/            index.html, style.css, app.js (giao diện), stats.js (thống kê), data.js (dữ liệu)
scripts/         prepare_data.py: làm sạch và đóng gói dữ liệu
data/processed/  CSV đã làm sạch và tổng hợp, nhật ký làm sạch
data/raw/        tệp xlsx gốc (bị .gitignore bỏ qua)
tests/           stats.test.cjs (Node), browser.test.cjs (Playwright, tùy chọn)
serve.py         server tĩnh chỉ lắng nghe 127.0.0.1, cổng 8763–8773
```

## Kiểm tra

```powershell
node tests/stats.test.cjs
```

Test này kiểm tra lõi thống kê (cả khoảng tin cậy, so với giá trị tính bằng scipy) và đối chiếu toàn bộ 486 ô hãng × tiêu chí mà dashboard tính với kết quả của pandas.

`tests/browser.test.cjs` cần Playwright. Khởi động `python serve.py --no-open` trước khi chạy. Có thể đặt `DASHBOARD_TEST_URL`, `DASHBOARD_BROWSER_CHANNEL=msedge` hoặc `PLAYWRIGHT_MODULE` để đổi cấu hình.

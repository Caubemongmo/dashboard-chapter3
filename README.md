# Tái hiện Dashboard Chapter 3 với dữ liệu Skytrax

Tái hiện dashboard **Chapter 3 – Comparing Individual Performance with Peers** trong *The Big Book of Dashboards* (Wexler, Shaffer, Cotgreave). Bản gốc so sánh điểm của một speaker với các speaker khác ở cùng hội nghị. Bản này dùng dữ liệu thật **Skytrax Airline Reviews** để so sánh một hãng bay với 80 hãng còn lại.

## Chạy dashboard

Nhấp đúp **Mo-Dashboard.cmd**, hoặc chạy:

```powershell
python serve.py
```

Nếu máy không có Python, mở trực tiếp `dist/index.html`. Dashboard không cần cài thư viện, không cần Internet và không dùng CDN.

Khi chạy bằng `python serve.py`, nhấn Ctrl+C để dừng. `Mo-Dashboard.cmd` chạy server ngầm nên đóng trình duyệt thì server vẫn còn; muốn tắt hẳn thì chạy:

```powershell
Get-CimInstance Win32_Process -Filter "Name='pythonw.exe'" | Where-Object CommandLine -like '*dashboard-chapter3*serve.py*' | ForEach-Object { Stop-Process -Id $_.ProcessId }
```

## Phần nào theo sách, phần nào mở rộng

| Theo Chapter 3 | Hình |
|---|---|
| Jitter plot: chấm xanh là hãng đang xem, chấm xám là các hãng khác; có ô chọn hãng và ngưỡng số lượt chấm | 3.1 |
| Chi tiết khi rê chuột | 3.2 |
| Công tắc "Cỡ chấm theo số lượt chấm" | 3.3 |
| Dải Q1–Q3 và đường trung vị | 3.4 |
| Hạng và percentile trên thẻ điểm dưới biểu đồ | 3.5 |
| Biểu đồ "Số review mỗi hãng" | 3.7 |
| Kiểu "Box plot" | 3.9, 3.16 |
| Công tắc "Trục bắt đầu từ 0" | 3.10 |
| Kiểu "Unit histogram" | 3.14 |

| Mở rộng, không có trong Chapter 3 | Để làm gì |
|---|---|
| Khoảng tin cậy 95% và kết luận so với trung vị | Biết điểm chắc chắn đến đâu, hãng có khác trung vị rõ ràng hay không |
| Biểu đồ phễu | Tách hãng thật sự khác mức chung khỏi hãng lệch do ít lượt chấm |
| Phân bố điểm 1–5 | Thấy điều mà điểm trung bình che đi |
| Bảng xếp hạng đầy đủ, xuất CSV | Tra số liệu chính xác của mọi hãng |
| Tóm tắt hãng; bộ lọc hạng ghế, loại hành khách, năm | So sánh trong nhóm review tương đồng |

Các hình không tái hiện:

- Hình 3.6 (cột số phiếu của từng người): đã có Hình 3.7 và tooltip.
- Hình 3.8 (các chấm chồng lên nhau): sách nêu là không hợp ở đây vì quá nhiều chấm đè lên nhau.
- Hình 3.11–3.13 và 3.15: ví dụ minh họa với dữ liệu khác. Hình 3.13 khuyên ẩn tên người khác khi so sánh nhân viên; tên hãng bay là thông tin công khai nên ở đây tooltip vẫn hiện tên.

## Từ speaker sang hãng bay

| Chapter 3 | Bản này |
|---|---|
| Speaker | Hãng bay (81 hãng) |
| 4 tiêu chí chấm 1–5 | 6 tiêu chí Skytrax chấm 1–5: ghế ngồi, phục vụ trên khoang, đồ ăn và thức uống, giải trí, dịch vụ mặt đất, đáng đồng tiền |
| Số phiếu của speaker (response count) | Số lượt chấm của hãng, đếm khi gom theo hãng, vì mỗi dòng dữ liệu là một review |
| Ô nhập speaker ID | Ô chọn hãng |
| Lọc "minimum number of reviews" | Thanh trượt "Số lượt chấm tối thiểu", áp dụng riêng cho từng tiêu chí |

## Bố cục

1. **Hàng điều khiển**: hãng đang xem, hạng ghế, loại hành khách, năm đánh giá, số lượt chấm tối thiểu.
2. **Tóm tắt hãng**: tiêu chí mạnh nhất và yếu nhất, số tiêu chí cao hơn, chưa khác rõ hoặc thấp hơn trung vị, số review, điểm tổng thể /10, tỷ lệ khuyên dùng, số hãng so sánh.
3. **Phần 1 · Vị trí của hãng ở từng tiêu chí**: jitter plot, unit histogram hoặc box plot. Hãng đang xem có vạch CI 95%, điểm và hạng ghi thẳng trên biểu đồ. Rê chuột lên hãng khác để xem CI của hãng đó. Dưới mỗi cột là thẻ điểm.
4. **Phần 2 · Điểm đáng tin đến đâu?**: biểu đồ phễu, điểm trung bình theo số lượt chấm (trục log), kèm giới hạn 95% và 99,8% quanh trung bình chung. Bên cạnh là số review mỗi hãng.
5. **Phần 3 · Phía sau điểm trung bình**: tỷ lệ lượt chấm từ 1 đến 5 điểm của hãng đang xem, đặt cạnh mọi hãng gộp lại.
6. **Phần 4 · Bảng xếp hạng**: mọi chỉ số của mọi hãng, kèm CI 95% của chỉ số đang dùng để xếp.

## Khoảng tin cậy 95%

- Điểm 1–5 và điểm tổng thể /10: `trung bình ± t(0,975; n−1) × s / √n`, với `s` là độ lệch chuẩn mẫu của các lượt chấm. Giá trị t: tra bảng khi n−1 ≤ 10, dùng khai triển Cornish–Fisher khi lớn hơn (sai lệch < 2·10⁻⁴ so với scipy). CI được cắt ở hai đầu thang điểm.
- Tỷ lệ khuyên dùng: khoảng Wilson.
- Không tính CI cho điểm trung bình khi hãng chỉ có một lượt chấm hoặc mọi lượt chấm bằng nhau. Khi đó không biết được độ phân tán, và một khoảng rộng bằng 0 sẽ bị hiểu nhầm là chắc chắn tuyệt đối.

Kết luận trên thẻ điểm so CI của hãng với trung vị các hãng:

| CI của hãng | Kết luận |
|---|---|
| Nằm hoàn toàn trên trung vị | Cao hơn trung vị |
| Nằm hoàn toàn dưới trung vị | Thấp hơn trung vị |
| Chứa trung vị | Chưa khác rõ trung vị: chưa đủ bằng chứng là khác, không có nghĩa là bằng nhau |
| Không tính được | Chưa đủ dữ liệu để kết luận |

Càng ít lượt chấm thì càng khó kết luận. Với ngưỡng 10 lượt chấm:

| Tính trên các ô hãng × tiêu chí | Mọi hạng ghế | First Class |
|---|---:|---:|
| Số lượt chấm (trung vị) | 445 | 32 |
| Nửa bề rộng CI (trung vị) | 0,125 điểm | 0,382 điểm |
| Tỷ lệ ô "chưa khác rõ trung vị" | 24% | 45% |

Biểu đồ phễu vẽ `trung bình chung ± z·σ/√n`, với z = 1,96 (95%) và 3,09 (99,8%); σ là độ lệch chuẩn của mọi lượt chấm trong nhóm so sánh.

Hai điều cần nhớ khi đọc:

- CI chỉ phản ánh sai số do số lượt chấm có hạn. Nó không sửa được thiên lệch do review Skytrax là mẫu tự chọn.
- Mức 95% áp dụng cho từng ô. Khi xem hàng trăm ô cùng lúc, một số kết luận "cao hơn" hoặc "thấp hơn" có thể chỉ do ngẫu nhiên.

## Dữ liệu

- Nguồn: Kaggle [efehandanisman/skytrax-airline-reviews](https://www.kaggle.com/datasets/efehandanisman/skytrax-airline-reviews), thu thập từ airlinequality.com vào mùa xuân 2019. Tệp `capstone_airline_reviews3.xlsx` gồm 131.895 dòng và 17 cột.
- Làm sạch (`scripts/prepare_data.py`, nhật ký ở `data/processed/cleaning_report.txt`):
  - Bỏ các dòng trống xen kẽ trong tệp gốc, còn 65.947 dòng.
  - Bỏ 4.764 review trùng lặp hoàn toàn, còn **61.183 review của 81 hãng, 2002–2019**.
  - Lấy năm từ `review_date` (dạng "8th May 2019").
  - Điểm bỏ trống được giữ là thiếu, không điền giá trị. Mỗi tiêu chí đếm số lượt chấm riêng: giải trí thiếu 34%, dịch vụ mặt đất thiếu 39%.
  - `cabin` và `traveller_type` bị thiếu được gán "Không rõ".
- Còn lại trong dữ liệu sạch:
  - 1.713 review không chấm tiêu chí nào. Trong đó 1.695 review vẫn có điểm tổng thể hoặc khuyên dùng; 18 review không có điểm nào, chỉ được tính vào số review.
  - Khoảng 20 review gần trùng nhau (0,03%), ví dụ cùng hãng, cùng nội dung nhưng khác ngày hoặc khác điểm. Số này được giữ lại vì quá ít để đổi kết quả.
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

## Cấu trúc

```
dist/            index.html, style.css, app.js (giao diện), stats.js (thống kê), data.js (dữ liệu)
scripts/         prepare_data.py: làm sạch và đóng gói dữ liệu
data/processed/  CSV đã làm sạch và tổng hợp, nhật ký làm sạch
data/raw/        tệp xlsx gốc (bị .gitignore bỏ qua)
tests/           stats.test.cjs (thống kê), browser.test.cjs (giao diện), cdp.cjs (điều khiển trình duyệt)
serve.py         server tĩnh chỉ lắng nghe 127.0.0.1, cổng 8763–8773
```

## Kiểm tra

Cần Node 22 trở lên, không phải cài thêm gói nào.

```powershell
node tests/stats.test.cjs
```

Kiểm tra lõi thống kê (cả khoảng tin cậy, so với giá trị tính bằng scipy) và đối chiếu toàn bộ 486 ô hãng × tiêu chí mà dashboard tính với kết quả của pandas.

```powershell
node tests/browser.test.cjs
```

Mở dashboard trong Edge hoặc Chrome có sẵn trên máy, ở chế độ ẩn với hồ sơ tạm riêng. Test này thử rê chuột, nhấn, bàn phím, bộ lọc và tải CSV; kiểm tra nhãn không bị chấm che ở cả 81 hãng, 108 lần vẽ qua các bộ lọc và năm cỡ màn hình từ 375 đến 1920 px. Nếu trình duyệt nằm ở chỗ khác, đặt biến môi trường `DASHBOARD_BROWSER` là đường dẫn tới tệp chạy.

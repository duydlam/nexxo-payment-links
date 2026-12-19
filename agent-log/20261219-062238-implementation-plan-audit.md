<!-- nexxo-fp: 9f5f552f -->

# Audit kế hoạch triển khai Payment Links

Đã đối chiếu [kế hoạch](../implementation-plan.md) với [requirements](../requirements.md) và [solution](../solution.md). Cả 45 mã AC xuất hiện đúng một lần trong bảng nghiệm thu. Một số task có thể được đánh dấu xong khi chưa có đủ thành phần để chạy tình huống mà task hứa kiểm tra.

## 1. Bốn điểm ưu tiên trước khi giao việc

### 1. T14 yêu cầu dừng worker trước khi tích hợp

[T14](../implementation-plan.md#L67) chỉ chờ T13. [T16](../implementation-plan.md#L69) vẫn dùng service giả cho đến T18. Vì vậy T14 có thể kiểm tra gọi lại mock với cùng `paymentAttemptId` và lưu phản hồi, nhưng chưa đủ căn cứ xác nhận [AC-20](../requirements.md#L186) qua hai worker thật. Nếu bắt T14 chờ T18, sẽ tạo vòng T14 → T15 → T18 → T14.

**Đề xuất.** Giữ kiểm thử service ở T14. Giao T24 kiểm thử tích hợp sau T18 và T21. Dừng A ngay sau charge nhưng trước lúc lưu phản hồi, rồi thử riêng sau khi lưu và trước khi áp dụng. B tiếp quản đúng attempt. Đếm số lần gọi, số charge, mã giao dịch, số lần chuyển trạng thái và kiểm tra giữ mốc nhận nếu đã lưu. Bổ sung T24 vào [nhóm AC-20](../implementation-plan.md#L119).

### 2. T20 chưa đủ đầu vào để chứng minh kết quả của A sau khi B thanh toán

[T20](../implementation-plan.md#L80) chỉ chờ T10 và T13. T13 mới tạo attempt `pending`. Theo [thứ tự của A](../implementation-plan.md#L25), T20 còn đứng trước T18. Có thể dùng dữ liệu dựng sẵn để kiểm tra truy vấn, nhưng chưa chứng minh luồng xử lý thật theo [AC-39](../requirements.md#L215). Ép T20 chờ T18 trong khi vẫn bắt A hoàn thành T20 trước T18 sẽ khiến hai việc chờ nhau.

**Đề xuất.** T20 giữ các ca tranh chấp tại DB. T19 hoặc T28 chạy lại từ đầu qua API và web. Để A mất phản hồi và thất bại, gửi lại key A cả khi B còn `pending` và sau khi B đã `paid`. API trả kết quả A, invoice giữ trạng thái của B, không có attempt thứ ba. Khi đã `paid`, tab A không hiện lỗi cũ.

### 3. Chưa có phép thử phân biệt lúc B đến với lúc B lấy được khóa

[T13](../implementation-plan.md#L66) và T20 có kiểm tra hai key nhưng chưa yêu cầu cố tình giữ khóa. Nếu chỉ đọc trạng thái sau khi lấy khóa, hệ thống có thể nhận B sai sau khi A thất bại và invoice đã trở về `unpaid`. Xem [quy tắc chờ khóa](../solution.md#L540) và [AC-22](../requirements.md#L188).

**Đề xuất.** T02 chứng minh cơ chế đồng bộ ở mức thử nghiệm độc lập. T03 và T13 phải tiếp nhận kết quả của T02, phân biệt thời điểm đến trước khi chờ khóa với thời điểm tạo attempt. T24 chạy lại ở mức tích hợp. Cho B đến khi A còn `pending`, chỉ nhả khóa sau khi A thất bại. B vẫn bị từ chối, có audit và không có attempt. Gửi lại key B giữ quyết định từ chối. Người trả phải chủ động dùng key mới để được xét thanh toán.

### 4. T29 thay đổi đầu vào phát hành sau đợt nghiệm thu

[T27–T30](../implementation-plan.md#L99) đặt việc sửa workflow, Deployment và script sau khi chạy kiểm thử. [Release hiện chạy khi push main](../.github/workflows/release.yml#L4). Nếu đưa thay đổi lên main trước khi script và migration sẵn sàng, lần phát hành có thể chạy với các thành phần chưa đồng bộ. Bằng chứng ở T28 cũng có thể thuộc commit khác với bản nộp theo [checklist](../solution.md#L630).

**Đề xuất.** Tách chuẩn bị phát hành khỏi thực thi phát hành. Chuẩn bị và rà workflow, script, migration và hai vai trò của image backend trước T27. T27–T28 kiểm tra phiên bản dự kiến phát hành. T29 chỉ phát hành khi được phép, ghi nhận commit, image và rollout tương ứng. Nếu phiên bản thay đổi, chạy lại kiểm tra bị ảnh hưởng trước khi dùng bằng chứng cũ. T30 xác nhận luồng công khai theo đúng phiên bản.

## 2. Những điểm cần làm rõ trong checklist

| Task                                                | Khoảng trống và cách kiểm chứng                                                                                                                                                                                                                                                                  |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| [T02–T03](../implementation-plan.md#L40)            | Thử nghiệm diễn ra trước migration và worker. Ghi rõ dùng hai kết nối và dữ liệu tối thiểu độc lập. Khi có ứng dụng thật, T23 phải kiểm tra lại request trước hạn, transaction chưa commit, rollback đã xác nhận và chưa rõ kết quả commit theo [thiết kế](../solution.md#L515).                 |
| [T12](../implementation-plan.md#L60)                | T06 mới nêu route và mẫu. T12 cần trang công khai đọc API thật ở cửa sổ ẩn danh. Giao phần xem link cho C sớm hoặc cho T12 chờ T17 và T07 nếu dùng Compose. Kiểm tra cả link sai và link của invoice 0.                                                                                          |
| [T16 và T21](../implementation-plan.md#L69)         | Tách lấy lô khỏi transaction nghiệp vụ. Tại đúng `lockedUntil`, chặn A ghi ngay cả khi B chưa tiếp quản. Thử A ghi cả kết quả và lịch retry sau khi B có claim mới. Lỗi Redis trước và sau mốc timeout phải được kiểm lại với worker thật ở T24. [Quyền xử lý](../solution.md#L389)              |
| [T18 và T23](../implementation-plan.md#L71)         | T23 có thể bắt đầu cùng lúc với T18 trong khi cần cả API và lịch quét đã nối. Chỉ định A giữ controller, B giữ service, Lead giữ điểm đăng ký worker. Phần kiểm thử xuyên suốt T23 chờ T18.                                                                                                      |
| [T15, T23 và T24](../implementation-plan.md#L68)    | Thêm các mốc [AC-32–34](../requirements.md#L208), gồm chờ khóa 10 giây, 29.999/30.000/30.001 giây, nhận trước hạn nhưng commit ở giây 35, rollback có hoặc không có phản hồi khác, thay đổi cấu hình cũ/mới. Tách delay dự kiến khỏi thời điểm thực nhận. [Bảng kiểm chứng](../solution.md#L340) |
| [T25 và bảng audit](../implementation-plan.md#L121) | T25 có thể xong trước T23–T24, nên chưa đủ lịch sử hết hạn và phục hồi để xác nhận [AC-23](../requirements.md#L189). Giữ phần API đối soát độc lập. Chốt kiểm tra toàn bộ lịch sử ở T27, kể cả từ chối trước transaction, retry và phản hồi lặp.                                                 |
| [T09–T11](../implementation-plan.md#L57)            | Ghi rõ kiểm tra TTL JWT cấu hình được, không gia hạn khi tải lại, link công khai khó đoán tách khỏi mã nội bộ và tab tạm dừng lúc đăng xuất. Đối chiếu thao tác sao chép ở mọi trạng thái trên UI thật, kể cả `paid` giá trị 0. [Phiên](../solution.md#L58) và [link](../solution.md#L92)        |
| [T27–T28](../implementation-plan.md#L99)            | T27 yêu cầu chạy E2E đã bổ sung, T28 mới liệt kê ma trận 16 trường hợp. Chưa phân công rõ ai viết bộ tự động trước T27 và phần nào bắt buộc đạt trong CI. Tạo dữ liệu độc lập cho 16 kết quả nhưng giữ nguyên link từ lần thất bại sang lần thử lại của [AC-09](../requirements.md#L165).        |

## 3. Kiểm tra cấu trúc và giới hạn

- Kiểm tra 30 task thuộc 6 phase, mỗi task được giao đúng một lần. Không có vòng trong dependency khai báo hoặc khi thêm thứ tự đề xuất của từng người. Mọi task đều đi tới T30. Kiểm tra 18 liên kết nội bộ và đối chiếu 45 mã AC với bảng gốc.
- Mô phỏng bằng bộ sắp xếp topo, giữ thứ tự từng người. Khi T12 chờ thêm T07 và T17, T23 chờ thêm T18, đồng thời chuyển các phép thử tích hợp muộn như trên, đồ thị vẫn không có vòng. Có 14 đợt nếu gom tất cả task sẵn sàng vào cùng một đợt. Đây là kết quả về thứ tự, chưa đủ để ước lượng 3–4 giờ.
- Công cụ và model là Codex / GPT-6. Chỉ tạo `agent-log/20261219-062238-implementation-plan-audit.md`. Kiểm tra fingerprint, Prettier và liên kết của nhật ký. Đối chiếu tiền tố SHA-256 trước và sau audit cho `implementation-plan.md` (`2f9c91841693`), `requirements.md` (`3e0ed49e6697`) và `solution.md` (`086f691e222d`).
- Chưa thay đổi kế hoạch, tài liệu nguồn hay ứng dụng. Chưa chạy test nghiệp vụ, CI hoặc deploy. Các đề xuất trên phục vụ lần cập nhật kế hoạch sau.

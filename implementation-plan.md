<!-- nexxo-fp: f5b18eb5 -->

# Payment Links — Kế hoạch triển khai

**Trạng thái phát hành** — T27–T28 ghi nhận [kiểm thử local và ảnh Chrome](docs/ACCEPTANCE.md#chrome-review-of-this-branch) của PR #3 tại `4bad92a`. T29–T30 đã hoàn tất trên [bản phát hành `9fc7547`](https://github.com/duydlam/nexxo-payment-links/pull/3#issuecomment-7881279435). Các thay đổi sau đó có [kết quả local riêng](docs/ACCEPTANCE.md#local-boundary-review). Mỗi lần phát hành mới phải kiểm tra lại T27–T30 theo SHA tương ứng. [Requirements](requirements.md) quy định 45 tiêu chí. [Solution](solution.md) mô tả thiết kế và giới hạn.

Mục tiêu đầu tiên là merchant tạo invoice, chia sẻ link, người trả chọn **Charge Fail**, thử lại bằng **Charge Success** và cả hai bấm **Làm mới** để thấy `paid`. Trước khi bàn giao phải chứng minh luồng này vẫn đúng khi mất phản hồi, có yêu cầu đồng thời hoặc worker dừng giữa chừng.

## Cách chia việc

Khung 3–4 giờ của đề bài là mục tiêu làm việc tập trung. Rủi ro lớn nhất là chờ khóa sát hạn và phục hồi sau lỗi. Vì vậy, kiểm chứng hai phần này sớm bằng PostgreSQL và Redis thật trong môi trường kiểm thử. Không mặc định toàn bộ phạm vi sẽ vừa khung giờ nếu các kiểm chứng này thất bại.

| Vai trò                | Phạm vi phụ trách                                                                                          | Bàn giao cho nhóm                                                           |
| ---------------------- | ---------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| **Lead**               | Hợp đồng API, schema, migration, cấu hình chung, khởi động API/worker, Compose, CI/CD và kiểm tra tích hợp | Ví dụ request/response, dữ liệu mẫu, môi trường chạy, kết quả kiểm tra chéo |
| **Agent A · Merchant** | NestJS auth, invoice, quyền truy cập, truy vấn công khai và đối soát                                       | API quản lý và đọc dữ liệu, kiểm thử quyền và tiền                          |
| **Agent B · Payment**  | Quy tắc chuyển trạng thái dùng chung, transaction, mock provider, xử lý kết quả và phục hồi                | Service dùng chung cho API và worker, kiểm thử thời gian và đồng thời       |
| **Agent C · Web**      | React, MUI, Axios, điều hướng, biểu mẫu, phiên, trang thanh toán và đối soát                               | UI, kiểm thử component và kiểm tra thủ công bằng Chrome DevTools            |

### Phạm vi kiểm thử

Xem [checklist 26 AC](#checklist-kiểm-thử-chi-tiết-cho-26-ac) khi nhận task. Các ca trong checklist dùng lại đầu vào và bằng chứng của từng phase.

- **Backend.** A và B viết integration tests trong các task nghiệp vụ với PostgreSQL và Redis thật ở môi trường kiểm thử. Lead đưa các bộ này vào GitHub Actions ở T27. Dùng mock provider trong ứng dụng và dữ liệu mô phỏng.
- **Giao diện.** C kiểm tra thủ công bằng Chrome DevTools. Dùng Network để đối chiếu thao tác, số request, trạng thái HTTP và dữ liệu nghiệp vụ. Kiểm tra đầy đủ ở local, ghi kết quả theo AC và đính kèm ảnh hoặc video đã loại dữ liệu nhạy cảm vào Pull Request (PR) trước khi merge vào `main`. Sau deploy, kiểm tra lại luồng chính trên production. Giữ các kiểm thử unit và component hiện có. Chưa dùng Playwright hoặc bộ E2E tự động.

### Thứ tự đề xuất cho từng người

| Chủ trì | Thứ tự làm việc khi đủ đầu vào                            |
| ------- | --------------------------------------------------------- |
| Lead    | T01 → T02 → T03 → T07 → T12 → T16 → T21 → T27 → T29 → T30 |
| A       | T04 → T09 → T10 → T20 → T18 → T25                         |
| B       | T05 → T08 → T13 → T14 → T15 → T22 → T23 → T24             |
| C       | T06 → T11 → T17 → T19 → T26 → T28                         |

**Cách giao task.** Sau T01, Lead có thể giao T04, T05 và T06 cho ba subagent song song trong khi làm T02–T03. Mỗi dòng ghi chủ trì và các task phải xong trước. Các phase có thể chồng thời gian khi dependency đã đạt. Nếu đang chờ, có thể chuyển sang task khác đủ đầu vào. Ưu tiên ghép T18 ngay khi có API, service và worker để C chạy T19. Chỉ bắt đầu nghiệm thu T27 sau khi T19, T20, T24 và T26 đều đạt.

- Lead là đầu mối sửa manifest, lockfile, migration, module gốc, hợp đồng chung và cấu hình chạy. Agent gửi nhu cầu thay đổi cho Lead trước khi dùng. C phụ trách toàn bộ điểm ghép UI. A gọi quy tắc của B khi hủy hoặc đọc invoice cần xử lý trạng thái. Lead nối lịch quét với service của B.
- Mỗi agent nhận mã task, phạm vi file, ví dụ đầu vào/đầu ra và cách kiểm tra. Khi bàn giao, báo file đã đổi, lệnh và kết quả, trường hợp chưa kiểm chứng, hạn chế và đường dẫn nhật ký riêng. Lead kiểm tra diff và chạy lại ca rủi ro trước khi tích hợp.
- Áp dụng [AGENTS.md](AGENTS.md) cho mọi agent, gồm fingerprint, nhật ký UTC, dấu nhận diện commit và bảo vệ dữ liệu nhạy cảm. Không đọc hay phát tán file chứa bí mật. Chỉ dùng mẫu cấu hình đã duyệt. Bằng chứng không chứa JWT, key, URL thanh toán đầy đủ hay thông tin đăng nhập.

## Phase 0 — Thống nhất đầu vào và kiểm chứng rủi ro

Tận dụng [API NestJS](apps/api/src/app/app.module.ts), [guard JWT](apps/api/src/auth/jwt-auth.guard.ts), kiểm tra sức khỏe PostgreSQL/Redis, [web hiện có](apps/web/src/app/app.tsx) và [Compose](compose.yaml). Hiện TypeORM tắt cả đồng bộ schema và tự chạy migration. Cần lập bước migration rõ ràng trước khi chạy nghiệp vụ.

- [x] **T01 · Lead · Bắt đầu.** Ghi nhận kết quả kiểm tra scaffold ban đầu. Chốt với các agent bản đồ thao tác merchant/public, DTO, lỗi, quyền, phạm vi key và ví dụ từ [mục 3–5](solution.md#L48). Phân biệt kết quả attempt với trạng thái invoice hiện tại. Chuẩn bị mẫu thành công, từ chối, mất phản hồi và A thất bại sau đó B thành công. FE và BE phải cùng đọc được các mẫu này.
- [x] **T02 · Lead · Sau T01.** Chuẩn bị môi trường kiểm thử tách biệt với hai kết nối PostgreSQL, Redis, đồng hồ điều khiển được và điểm dừng trước/sau commit. Trước khi có migration và worker, dùng hai kết nối với dữ liệu tối thiểu để mô phỏng một request trước hạn còn giữ transaction và một bên xét hết hạn. Thử cả commit lẫn rollback. Chứng minh worker chờ đúng request, nhường khóa invoice, không chốt sai hoặc chờ mãi sau khi API dừng. Ghi phương án đồng bộ đã kiểm chứng vào bàn giao cho B.
- [x] **T03 · Lead · Sau T02.** Tạo migration và ràng buộc theo [dữ liệu tối thiểu](solution.md#L120), gồm merchant, invoice/link, key, attempt, Outbox, phản hồi có thứ tự, đối soát và audit. Kiểm tra chạy từ DB trống, chạy lại không áp dụng trùng, chặn hai attempt cùng `pending` hoặc hai lần thành công cho một invoice. Bàn giao schema và cách dựng dữ liệu kiểm thử.

**Điều kiện qua phase** — Có ví dụ API dùng chung, kết quả thử tranh chấp trên hai kết nối và migration chạy được. Nếu T02 chưa đạt, giữ các thay đổi ghi tiền ở mức thử nghiệm. Các task chỉ cần hợp đồng vẫn tiếp tục.

## Phase 1 — Nền tảng dùng chung và ba nhánh song song

- [x] **T04 · A · Sau T01.** Chuẩn bị validation và kiểm thử tài khoản, mô tả, tiền và quyền dựa trên hợp đồng. API chỉ nhận chuỗi chữ số không âm theo đơn vị nhỏ nhất. Đọc bằng `BigInt`, từ chối kiểu số JSON, thập phân và tràn `BIGINT`. Kiểm tra đúng thông báo ở mục 1.1 và 1.2 của requirements.
- [x] **T05 · B · Sau T01.** Lập bảng kiểm thử chuyển trạng thái invoice/link và attempt riêng với idempotency. Bao gồm invoice 0, hủy, hết hạn, thử lại, mốc nhận request, tạo thành công attempt và nhận kết quả. Bàn giao cho A giao diện gọi service và cho Lead các điểm worker cần gọi.
- [x] **T06 · C · Sau T01.** Chuẩn bị route, Axios và dữ liệu mẫu. Tách request quản lý có Bearer khỏi request công khai. Kiểm tra định dạng tiền hai chữ số bằng chuỗi, `1234.5 USD` ↔ `"123450"`, chữ số dư bằng 0, số khoa học, số âm và biên lưu trữ. Bàn giao phần xem link công khai chỉ đọc cho T12. Trang phải mở trực tiếp khi chưa đăng nhập, hiển thị đúng sáu trường và xử lý link sai.
- [x] **T07 · Lead · Sau T03, T05.** Bổ sung lệnh khởi động worker trong image API, cập nhật Compose local và production, chạy migration trước API và worker. Khai báo qua dotenv thời hạn link 10 phút, delay mock 5 giây, timeout 30 giây, một lịch BullMQ quét mỗi 5 giây và các tham số retry, tiếp quản, phục hồi theo mục 6. Giữ kiểm tra sức khỏe hiện có. Chứng minh hai replica cùng dùng một lịch, mỗi lượt giao một worker, lượt kế tiếp có thể bắt đầu khi lượt trước chưa xong.
- [x] **T08 · B · Sau T03, T05.** Bàn giao phần dùng chung cho ghi key, audit và chuyển trạng thái trong transaction. Khóa key theo phạm vi, tiếp theo invoice, attempt và Outbox khi cần. Kiểm tra cùng key cùng payload trả kết quả cũ trước khi xét yêu cầu mới, khác payload bị từ chối. Rollback không để lại ghi nhận thanh toán dở dang. Retry và từ chối nghiệp vụ vẫn có lịch sử riêng.

**Điều kiện qua phase** — A và C đối chiếu cùng bộ mẫu tiền và lỗi. A, B và Lead dùng chung quy tắc ghi dữ liệu. Worker chạy được độc lập với API. Ghi rõ phần nào vẫn dùng dữ liệu mẫu.

## Phase 2 — Đăng nhập, tạo invoice và chia sẻ link

- [x] **T09 · A · Sau T03, T04.** Hoàn thiện đăng ký, đăng nhập, đăng xuất và danh tính trong request. Băm mật khẩu theo thiết kế, kiểm tra JWT cùng phiên Redis còn hiệu lực, TTL mặc định 1 giờ. Kiểm thử email trùng, sai thông tin đăng nhập, hai thiết bị và thu hồi đúng phiên. Token demo không có quyền merchant.
- [x] **T10 · A · Sau T08, T09.** Tạo invoice bất biến và link, danh sách theo chủ sở hữu, sao chép mọi trạng thái, hủy và đọc link công khai. Dùng key riêng theo merchant. Kiểm tra hóa đơn 0 lập tức `paid` có link, không có attempt hoặc Outbox. Link hợp lệ trả đúng sáu trường. Link sai trả lỗi chung, truy cập quản lý chéo không tiết lộ dữ liệu.
- [x] **T11 · C · Sau T06.** Hoàn thiện màn hình tài khoản và quản lý invoice bằng dữ liệu mẫu. JWT lưu trong `localStorage`. Với mỗi merchant trong mỗi tab, giữ tối đa một yêu cầu tạo chưa rõ kết quả trong `sessionStorage`. Kiểm thử reload, JWT tự hết hạn, A → B → A kể cả cùng key và đăng xuất mọi tab cùng phiên. B vẫn tạo được invoice riêng. Mất phản hồi chỉ cho gửi lại thủ công với key và payload gốc.
- [x] **T12 · Lead · Sau T07, T10, T11.** Ghép UI với API thật ở local. Dùng phần xem link của T06 để kiểm tra trước khi tích hợp charge. Từ hai tài khoản, tạo invoice, tải lại danh sách, mở link ở cửa sổ ẩn danh và thử hủy hai lần. Mô phỏng mất phản hồi sau commit và hai request tạo đồng thời. Đối chiếu đúng một invoice, link và hạn ban đầu, không lộ dữ liệu merchant khác.

**Điều kiện qua phase** — Một merchant đăng ký được, tạo và chia sẻ invoice thật ở local. Người nhận đọc đúng thông tin. Invoice bất biến. Invoice 0 có link, đã `paid` và không có attempt khi tạo. T18 kiểm tra riêng việc từ chối lệnh charge sau khi ghép API.

## Phase 3 — Thanh toán với mock provider

- [x] **T13 · B · Sau T08.** Dùng invoice mẫu từ T03 để kiểm thử độc lập với T10. Nhận thanh toán với key bắt buộc, duy nhất toàn hệ thống payment. Kiểm tra hạn theo lúc backend nhận request, lấy tiền và currency từ invoice. Ghi quyết định key, invoice và attempt `pending`, audit, `MOCK_PROVIDER_RESULT` và `PAYMENT_TIMEOUT` trong cùng transaction. Đúng một cặp Outbox khi commit, không có cặp nào khi rollback. Request khác key bị chặn lúc `pending` không tự chạy lại.
- [x] **T14 · B · Sau T13.** Mô phỏng charge theo `paymentAttemptId`, giữ mã giao dịch ổn định khi gọi lại. Lưu phản hồi trong transaction riêng trước xử lý, giữ `receivedAt` và `receiptSequence`. Kiểm thử service khi gọi lại sau charge và khi đã lưu phản hồi. Ca dừng worker thật kiểm tra ở T24. Có thể gọi kỹ thuật nhiều lần nhưng chỉ một lần charge.
- [x] **T15 · B · Sau T14.** Áp dụng kết quả bằng service chung theo [mục 6](solution.md#L204) và [mục 7](solution.md#L571). Ưu tiên thời điểm nhận rồi sequence, chờ transaction tiếp nhận kết thúc. Phản hồi đúng hạn hoàn tất attempt, vô hiệu claim cũ, đánh dấu timeout `SKIPPED`. Kiểm tra thành công, thất bại khi link còn/hết hạn và timeout đúng giây 30.
- [x] **T16 · Lead · Sau T07, T13.** Cho worker lấy lô bằng `FOR UPDATE SKIP LOCKED`, ghi `PROCESSING`, `claimId` và `lockedUntil`. Hết 15 giây có thể tiếp quản ngay ở lượt đủ điều kiện. Xác nhận worker cũ mất quyền ghi, hai lượt quét không cùng hoàn tất một bản ghi. Dùng service giả trong kiểm thử riêng cho đến T18.
- [x] **T17 · C · Sau T06.** Bổ sung thao tác thanh toán vào trang T06 cho Credit/Debit Card, Bank Transfer, QR Code và E-Wallet với VND/USD. Chỉ hai nút charge. Tách **Thử gửi lại** giữ key/payload, **Làm mới** chỉ hỏi trạng thái và **Thử lại** dùng key mới. Khi `pending` khóa đổi phương thức và thanh toán. Không polling. Chỉ báo lỗi ở tab gửi lệnh khi bấm làm mới. Nếu B đã trả thành công, tab A chỉ hiện `paid`.
- [x] **T18 · A · Sau T10, T15, T16.** Nối API thanh toán, API đọc và worker với service của B qua điểm ghép do Lead quản lý. Viết integration tests BE cho 4 phương thức × 2 loại tiền × 2 kết quả trên 16 invoice độc lập. Kiểm tra `pending`, kết quả attempt, trạng thái invoice, audit và số lần charge. Sau thất bại còn hạn, thử lại trên cùng link với key mới và xác nhận chỉ một lần `paid`. Thử gửi lại sau mất phản hồi, 5xx hoặc timeout với cùng key và payload. Kiểm tra kết quả cũ của A khi B đang xử lý và khi B đã trả thành công. Dùng tham chiếu tạm của link A trên link B, xác nhận không trả kết quả của A. Kiểm tra tham chiếu đúng link chỉ trả kết quả của đúng attempt. API đọc áp dụng được phản hồi đúng hạn đã lưu, kể cả trước timeout.
  - [x] **AC-20 · Commit.** Dùng hai kết nối PostgreSQL. Nhận lệnh gốc trước hạn 1 ms, tạm dừng trước commit. Gửi lại cùng key và payload sau hạn 1 ms. Kiểm tra chưa trả lỗi hết hạn khi transaction còn mở. Cho commit, giữ mock chưa trả kết quả. Cả hai nhận cùng attempt `pending`, chỉ có một cặp Outbox. Sau khi mock hoàn tất, đối chiếu một charge và audit của lần gửi lại.
- [x] **T19 · C · Sau T12, T17, T18.** Kiểm tra thủ công qua Nginx bằng Chrome. Tạo invoice, mở link trong cửa sổ ẩn danh, chọn **Charge Fail**, bấm **Làm mới**, đổi phương thức, chọn **Charge Success** rồi làm mới cả hai phía. Dùng Network xác nhận không polling và **Làm mới** không gửi lệnh charge. Thử riêng việc đóng tab khi `pending` rồi mở lại link. Xác nhận worker vẫn hoàn tất, trang không hiện lỗi cũ và invoice `paid` không cho charge thêm.

**Điều kiện qua phase** — Luồng chính chạy qua web, API, PostgreSQL, Redis và worker thật với mock provider trong app. Không còn phụ thuộc dữ liệu mẫu trên đường thanh toán.

## Phase 4 — Đồng thời, phục hồi và đối soát

Các nhánh dưới đây có thể bắt đầu ngay khi task tiền nhiệm đã bàn giao. Giữ lỗi giả lập trong kiểm thử, không thêm nút hay endpoint công khai để gây lỗi.

- [x] **T20 · A · Sau T10, T13.** Kiểm thử PostgreSQL hai kết nối cho tạo trùng, cùng key khác payload, dùng lại key cho invoice khác, hai key cùng link, hủy đua với thanh toán và truy vấn lại kết quả cũ trên dữ liệu dựng sẵn. Kiểm tra số dòng, trạng thái, lý do từ chối, audit và kết quả trả cho từng bên.
- [x] **T21 · Lead · Sau T16.** Hoàn thiện retry kỹ thuật và kiểm thử mất quyền xử lý. Mặc định 3 retry sau lần đầu, backoff 5/10/20 giây. Sau một lần tiếp quản, lỗi kỹ thuật tiếp theo chờ 10 giây trước retry thứ hai. Tiếp quản sau crash tiêu tốn một retry, không chờ backoff thêm. Thử hết lượt và bảo toàn thông tin lỗi. Xác nhận không đánh đồng Outbox `FAILED` với attempt `failed`.
  - [x] Kiểm tra quyền ghi ngay trước, đúng và sau `lockedUntil`. Từ đúng hạn, worker cũ không được ghi kết quả, audit nghiệp vụ, đối soát hay lịch retry, kể cả khi chưa ai tiếp quản. Thử lại sau khi đổi `claimId`. Rollback lúc nhận việc không tốn retry. Worker dừng ở retry cuối thì khi hết hạn chỉ ghi `FAILED`, không có lần nhận thứ năm.
- [x] **T22 · B · Sau T15.** Hoàn thiện phân loại phản hồi và ghi đối soát. Integration tests BE tự tạo tình huống bằng cách đưa phản hồi mô phỏng qua service, độc lập với seed local. Lặp cùng mã và kết quả chỉ ghi audit. Thành công sau thất bại là `Late Success`. Thành công thứ hai khác mã là `Potential Duplicate Payment`. Đảo thứ tự xử lý và thử trùng `receivedAt`. Đối chiếu lịch sử và số mục đối soát trong DB. Giữ nguyên kết quả cuối, không ảnh hưởng attempt mới hoặc nhân đôi mục đối soát.
- [x] **T23 · B · Sau T18.** Xử lý hết hạn qua API và cùng lịch quét, kể cả không có lượt xem. Kiểm chứng request trước hạn còn chờ khóa, rollback sau crash, mất phản hồi sau commit, đúng hạn và sau hạn. Chỉ chuyển `unpaid` sang `expired` một lần khi không còn yêu cầu hợp lệ cần phân xử. Giữ nguyên cấu hình thời gian của invoice và attempt đã tạo. Thử hai lệnh hợp lệ trước hạn, một rollback trong khi lệnh còn lại đang chờ khóa. Không chốt hết hạn khi chưa phân xử xong lệnh còn lại.
  - [x] **AC-32 · Rollback.** Lặp lại ca hai kết nối của T18 nhưng rollback lệnh gốc khi lần gửi lại còn chờ. Kiểm tra lần gửi lại bị từ chối vì hết hạn, có audit kèm lý do và không có attempt, Outbox hay charge. Khi không còn lệnh hợp lệ khác, API và worker chỉ ghi một sự kiện hết hạn. Kiểm tra riêng khi lần gửi lại đến sau rollback và khi lệnh mới đến đúng hạn.
- [x] **T24 · B · Sau T18, T21, T22, T23.** Hoàn thiện phục hồi theo bảng dưới. Chạy integration tests với hai worker, dừng worker đầu sau charge và trước khi lưu phản hồi, rồi thử riêng sau khi lưu nhưng trước khi áp dụng. Xác nhận worker tiếp quản giữ nguyên giao dịch và thời điểm nhận nếu đã lưu. Ghi audit và trạng thái Outbox cùng transaction với kết quả. Kiểm tra riêng trường hợp B tới khi A còn `pending` nhưng chỉ lấy được khóa sau khi A thất bại. B vẫn bị từ chối, gửi lại key cũ không tạo attempt. Chạy thử khi chỉ API hoạt động, chỉ worker hoạt động và khi cả hai tranh chấp. Không tạo thêm charge, attempt hoặc ghi nhận thanh toán lần hai.
  - [x] **Gián đoạn sau khi ghép worker thật.** Dừng riêng API từ giây 3 đến 35, cho worker nhận thành công ở giây 5 và kiểm tra invoice `paid`. Thử riêng khi toàn bộ worker dừng hoặc Redis gián đoạn và kết quả đầu tiên thực sự đến ở giây 35. Với timeout 30 giây, A phải `failed` và thành công muộn vào đối soát. Đối chiếu với AC-33 khi nhận đúng hạn nhưng commit trễ.
  - [x] **Phục hồi đồng thời.** Ngoài lịch quét không có truy cập trong bảng, cho API đọc phản hồi đúng hạn trước khi hết lượt phục hồi. Xác nhận API áp dụng ngay và worker không ghi lặp. Thử lại trên ca khác sau khi hết lượt, API chỉ trả `pending`. Cho hai worker cùng phục hồi giao dịch muộn, chỉ có một mục đối soát.
- [x] **T25 · A · Sau T10, T22.** Trả danh sách đối soát chỉ đọc, giới hạn theo merchant. Đối chiếu đủ bảy nhóm thông tin với [mục 1.5](requirements.md#L69). Rà sự kiện theo [mục 2.4](requirements.md#L134), kể cả retry, từ chối không tạo attempt và phản hồi lặp. Không có API quản lý công khai cho lịch sử hay hoàn tiền.
  - [x] **Một tệp seed local.** Agent A chuẩn bị sẵn dữ liệu, Lead khai báo hai lệnh ở thư mục gốc. Sau migration, chạy `pnpm seed:local` không cần tham số để tạo merchant mẫu A và hai giao dịch đối soát. Dùng VND cho `Late Success` sau timeout, USD cho `Potential Duplicate Payment` với hai mã giao dịch khác nhau trên cùng attempt. Không tạo charge hay việc chờ cho worker.
  - [x] **Dọn dữ liệu.** `pnpm seed:local:clean` chỉ xóa bản ghi do tệp seed tạo, kể cả dữ liệu liên quan. Giữ merchant mẫu nếu đã có dữ liệu người dùng tạo thêm. Không xóa theo email, xóa toàn bảng hoặc reset volume. Cả hai lệnh chỉ chạy thủ công trên DB local, không chạy trong Compose lúc khởi động, migration, CI hay production.
  - [x] **Kiểm tra seed và cleanup.** Chạy seed hai lần vẫn đúng hai mục. Chạy cleanup hai lần vẫn sạch dữ liệu mẫu và giữ nguyên invoice tự tạo. Seed lại được sau cleanup. Nếu trùng dữ liệu ngoài seed hoặc gặp lỗi giữa chừng, rollback thao tác, không ghi đè hay xóa nhầm dữ liệu.
- [x] **T26 · C · Sau T07, T11, T25.** Chạy `pnpm seed:local` rồi kiểm tra giao diện qua API thật trên Chrome. Merchant mẫu A thấy hai lý do, đủ bảy nhóm thông tin và chỉ có quyền xem. Merchant B và người mở link công khai không thấy dữ liệu đối soát của A. Ghi lại kết quả bằng ảnh hoặc video, sau đó chạy `pnpm seed:local:clean`. Dùng kết quả T22 để đánh giá logic phân loại.

| Kịch bản bắt buộc của T24                                          | Kết quả cần chứng minh                                                                                                                                                             |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Không có phản hồi đúng hạn, timeout bị kẹt                         | Khôi phục một lần. Nếu `PAYMENT_TIMEOUT` đang `FAILED`, chỉ bản ghi đó chuyển sang `RECOVERED`. Invoice về `unpaid` hoặc `expired`.                                                |
| Có phản hồi đúng hạn, hai Outbox lần lượt `FAILED` ở giây 40 và 70 | Lịch quét đúng nhịp thử ở giây 130, 190, 250 nếu còn lỗi, kể cả đảo thứ tự hai bản ghi. Thành công thì áp dụng thời điểm nhận gốc, bản ghi kết quả `RECOVERED`, timeout `SKIPPED`. |
| Cả ba lần trên đều thất bại                                        | Hai bản ghi vẫn `FAILED`. Invoice và attempt vẫn `pending`. Làm mới nhiều lần không cấp thêm lượt, chờ xử lý thủ công.                                                             |
| Chưa ghi được đối soát cho thành công muộn                         | Tính riêng từ khi `MOCK_PROVIDER_RESULT` chuyển `FAILED`, mặc định 60/120/180 giây. Phục hồi tối đa một mục cho giao dịch, giữ nguyên invoice và attempt.                          |

**Điều kiện qua phase** — Có kết quả tái lập được cho từng tranh chấp, mốc thời gian và tình huống phục hồi. Đối chiếu dữ liệu lưu với phản hồi API và UI. Không dựa riêng vào ảnh chụp để xác nhận số lần charge.

## Phase 5 — Nghiệm thu, phát hành và bàn giao

**Thứ tự bắt buộc** — Nhánh làm việc → PR vào `main` → CI và kiểm tra đầy đủ ở local → đính kèm ảnh hoặc video vào PR → merge → deploy → kiểm tra luồng chính trên production. Không push trực tiếp vào `main`.

- [x] **T27 · Lead · Sau T19, T20, T24, T26.** Chuẩn bị bản kiểm tra trên nhánh làm việc. Cập nhật README, đồng bộ [CI](.github/workflows/ci.yml) với [release](.github/workflows/release.yml), chuẩn bị Deployment worker và script Waterbase trước khi chốt phiên bản. Mở PR vào `main` và ghi nhận SHA của commit mới nhất trên nhánh PR.
  - [x] Từ bản sao sạch của commit đó với volume PostgreSQL mới, chạy `docker compose up --build`. Xác minh migration, PostgreSQL, Redis, API, worker, web và health. Sau migration, DB chưa có dữ liệu nghiệp vụ mẫu. Kiểm tra đăng ký, tạo invoice và thanh toán mà chưa chạy seed. Khởi động lại với cùng volume phải giữ dữ liệu đã tạo. README hướng dẫn riêng hai lệnh seed và cleanup tùy chọn cùng cách truy cập merchant mẫu.
  - [x] Chạy `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`. CI chạy integration tests BE với PostgreSQL và Redis, gồm 16 trường hợp T18, tranh chấp, retry, phục hồi và audit. Không bỏ qua test khi thiếu dịch vụ. CI không cần khởi chạy trình duyệt.
- [x] **T28 · C · Sau T27.** Kiểm tra thủ công toàn bộ UI bằng Chrome DevTools ở local trên đúng commit của PR. Đối chiếu từng nhóm bên dưới với bảng nghiệm thu. Ghi kết quả riêng cho từng ca, kể cả khi dùng chung một video minh họa.
  - [x] **Merchant.** Đăng ký, đăng nhập, tạo invoice, kiểm tra tiền và lỗi nhập liệu, tải lại danh sách, sao chép link ở mọi trạng thái, hủy, đối soát và phân quyền. Kiểm tra đổi tài khoản, JWT tự hết hạn và đăng xuất nhiều tab. Đối chiếu số tiền hiển thị và chuỗi trong Network với kết quả kiểm tra DB ở [mục 4](solution.md#L133).
  - [x] **Đối soát.** Sau khi kiểm tra khởi động sạch ở T27, lặp lại T26 trên DB local của commit PR. Xác nhận sau cleanup cả hai mục mẫu đã biến mất và invoice tạo ở T27 vẫn còn nguyên. Đính kèm ảnh hoặc video của cả hai loại đối soát vào PR, ghi rõ dùng seed local để kiểm tra hiển thị và phân quyền theo AC-43. Dẫn riêng kết quả integration tests BE của T22 cho AC-17 và AC-40 đến AC-42.
  - [x] **Người trả.** Mở link trực tiếp trong cửa sổ ẩn danh. Kiểm tra link sai, invoice 0 và các trạng thái cuối. Thử cả hai nút charge trên 8 cặp phương thức và loại tiền. Kiểm tra trạng thái `pending` và làm mới thủ công. Sau thất bại, mở lại link trước khi thử lại trên cùng link theo AC-08. Thử riêng đóng tab khi còn `pending`.
  - [x] **Mất phản hồi.** Thử gửi lại sau mất mạng, đối chiếu các ca 5xx và timeout với kiểm thử BE. Kiểm tra cả tạo invoice và thanh toán trên Chrome theo AC-18 và AC-19, không tự gửi lại. Với AC-39, kiểm tra lúc B đang xử lý và sau khi B thành công, tab A chỉ hiện `paid` sau khi B trả xong.
  - [x] **Bằng chứng trước khi merge.** Đính kèm ảnh chụp màn hình **hoặc** video trực tiếp vào mô tả hay bình luận của PR. Minh họa luồng tạo và chia sẻ invoice, charge thất bại, thử lại và xác nhận `paid` ở cả hai phía. Ghi kèm SHA đã kiểm tra, môi trường local, mã AC, kết quả thực tế và liên kết đến báo cáo CI. Chỉ dùng dữ liệu mô phỏng. Kiểm tra toàn bộ khung hình trước khi đăng để tránh lộ URL thanh toán, thông tin đăng nhập, token, key hoặc dữ liệu nhạy cảm trong DevTools.
- [x] **T29 · Lead · Sau T28, khi được phép phát hành.** Kiểm tra CI đạt, các ca local đã đạt và ảnh hoặc video trong PR mở được, đúng phiên bản. Nếu thiếu bằng chứng hoặc có lỗi, dừng trước khi merge. Nếu PR có commit mới, kiểm tra lại trên commit đó và cập nhật bằng chứng trước khi merge.
  - [x] Merge PR vào `main`. Đối chiếu SHA trên PR với commit sau merge và lần chạy Actions tương ứng. Release kiểm tra chất lượng trước khi đẩy image riêng tư lên GHCR. Actions gọi script qua SSH để chạy migration trước rollout.
  - [x] Xác nhận phiên bản web, API và worker trên K3s. API và worker dùng cùng image, khác Deployment. Nếu migration hoặc readiness lỗi, dừng phát hành và kiểm tra tương thích schema trước khi quay lại phiên bản ổn định.
- [x] **T30 · Lead · Sau T29.** Sau khi deploy thành công, dùng Chrome kiểm tra lại luồng chính trên [production](https://nexxo-payment-links.waterbase.io.vn) với dữ liệu mô phỏng. Đăng ký merchant, tạo invoice, sao chép link, mở ở cửa sổ ẩn danh, chọn **Charge Fail**, bấm **Làm mới**, thử lại trên cùng link với **Charge Success** rồi xác nhận cả hai phía thấy `paid` khi làm mới. Ghi kết quả production và phiên bản đã deploy riêng với bằng chứng local trước merge.
  - [x] Đối chiếu README, lý do chọn cơ chế xác thực và mật mã, đánh đổi, cải thiện, phần ứng viên can thiệp, giấy phép, link repo, ứng dụng, PR, kết quả kiểm thử và nhật ký agent theo [checklist bàn giao](solution.md#L630).

**Điều kiện hoàn tất** — 45 tiêu chí có bằng chứng truy về phiên bản đã phát hành. Ghi rõ tiêu chí còn lỗi hoặc chưa chạy. Nếu luồng chính trên production lỗi, chưa đánh dấu hoàn tất cho đến khi kiểm tra lại thành công.

## Checklist kiểm thử chi tiết cho 26 AC

Các ca dưới đây bổ sung cho [bảng nghiệm thu](#đối-chiếu-nghiệm-thu). Mỗi mã có một ô kiểm. Các task ghi cạnh mã cùng cung cấp bằng chứng, mỗi người kiểm tra phần mình phụ trách. Chỉ đánh dấu sau khi **tất cả biến thể** đạt. Hai ca gửi lại sát hạn khi transaction gốc còn mở đã có ở T18 và T23.

- **BE** dùng integration tests với DB và Redis kiểm thử. Tách dữ liệu giữa các ca. Ghi số lượng bản ghi trước và sau từng thao tác theo invoice hoặc attempt. Tách số lần gọi kỹ thuật khỏi số charge và số lần ghi `paid`.
- **Chrome** kiểm tra thủ công ở local. Với mất phản hồi, dùng điểm dừng của môi trường kiểm thử để phân biệt chưa tới API với đã commit nhưng mất phản hồi. Chỉ ghi kết quả so sánh key và payload, không lưu giá trị nhạy cảm trong bằng chứng.
- **Ghi kết quả** cho từng biến thể gồm mã AC, task, điều kiện, kết quả mong đợi và thực tế, bằng chứng BE hoặc Chrome và phiên bản đã kiểm tra. Ca chưa chạy phải để trống. Giữ dữ liệu seed đối soát tách khỏi các phép thử nghiệp vụ.

### Tài khoản, phân quyền và link công khai

- [x] **[AC-02](requirements.md#L158) · Truy cập chéo merchant** — T10, T25, T28 · BE và Chrome. Tạo invoice và mục đối soát cho A. Đăng nhập lại bằng A để kiểm tra danh sách và trạng thái hiện tại. Dùng phiên B thử đọc, hủy và xem đối soát của A rồi lặp lại với mã không tồn tại. Với từng thao tác, so sánh mã HTTP và nội dung lỗi công khai. B không phân biệt được hai trường hợp, không thấy dữ liệu A và không làm thay đổi invoice. B vẫn mở được link công khai như người trả.
- [x] **[AC-03](requirements.md#L159) · Chuyển tiếp link** — T06, T12, T28 · BE và Chrome. Hai người chưa đăng nhập lần lượt mở cùng link sau khi chuyển tiếp. Mở thêm trên trình duyệt đã đăng nhập merchant khác. Cả ba request công khai đều không gửi Bearer. Đối chiếu response và UI chỉ có sáu trường invoice gồm tên hiển thị, mô tả, số tiền, loại tiền, trạng thái và hạn thanh toán. Không lộ ID quản lý, email, lịch sử, đối soát hoặc quyền quản lý.
- [x] **[AC-25](requirements.md#L196) · Đăng ký đồng thời** — T04, T09 · BE. Dùng email khác nhau cho bốn trường hợp tên hiển thị gồm chuỗi rỗng, toàn khoảng trắng, 100 và 101 ký tự có nội dung. Chỉ tên 100 ký tự được nhận. Gửi đồng thời hai đăng ký hợp lệ cùng email mới, sau đó thử lại. Đúng một tài khoản được lưu. Mọi lần trùng trả “Email đã được sử dụng”, kể cả khi hai request cùng vượt qua kiểm tra ban đầu.
- [x] **[AC-27](requirements.md#L198) · Đổi tài khoản trong cùng tab** — T11, T28 · Kiểm thử FE và Chrome. Cho A mất phản hồi tạo invoice, JWT tự hết hạn, B đăng nhập, tạo invoice rồi đăng xuất. A đăng nhập lại chỉ thấy yêu cầu của mình và phải chủ động gửi lại. Thử riêng khi A và B dùng cùng giá trị key và cả hai request đều gặp timeout HTTP. Ở một ca khác, cho phản hồi A về trễ khi B đang dùng tab. Không hiện dữ liệu A hoặc xóa yêu cầu B. Kiểm tra thêm thông báo đăng xuất đến muộn từ phiên cũ không xóa dữ liệu phiên mới. Mỗi merchant lấy lại đúng link riêng, mỗi bên có một invoice. Link công khai vẫn hoạt động.
- [x] **[AC-28](requirements.md#L199) · Link không hợp lệ** — T06, T10, T28 · BE và Chrome. Mở lần lượt link sai định dạng, đúng định dạng nhưng không tồn tại và link bị sửa thành mã không hợp lệ. Cả ba cùng hiện “Payment link không tồn tại hoặc không hợp lệ”, không trả thông tin merchant hoặc invoice và không cho charge. Dùng link đã hết hạn làm đối chứng, vẫn xem được thông tin và trạng thái `expired`.

### Số tiền, invoice và hủy

- [x] **[AC-05](requirements.md#L161) · Tổng tiền bằng 0** — T10, T18, T28 · BE và Chrome. Tạo riêng `0 VND` và `0.00 USD`. Cả hai lập tức `paid`, có link sao chép được, hiển thị `0.00` kèm currency và không cho thanh toán. Ở T18, gọi trực tiếp API thanh toán với key hợp lệ. Yêu cầu bị từ chối, số attempt, bản ghi Outbox thanh toán, lần gọi mock provider và charge đều bằng 0.
- [x] **[AC-06](requirements.md#L162) · Dữ liệu bất biến** — T13, T18, T28 · BE và Chrome. Kiểm tra trước và sau chia sẻ đều không có quyền sửa. Với các invoice giống nhau, thử gửi lệnh thanh toán kèm tổng tiền thấp hơn, cao hơn hoặc currency khác, mỗi lần chỉ đổi một trường. Đọc lại invoice và đối chiếu dữ liệu charge nếu có. Không ghi đè thông tin gốc, không thu một phần, sai đơn vị hoặc thêm phí. Lệnh hợp lệ trên invoice đối chứng thu đúng toàn bộ số tiền gốc.
- [x] **[AC-29](requirements.md#L200) · Mô tả khoản thu** — T04, T10, T28 · BE và Chrome. Thử chuỗi rỗng, toàn khoảng trắng, chuỗi có nội dung dài 255 và 256 ký tự. Thử trên form rồi gửi trực tiếp tới API để kiểm tra độc lập. Chỉ chuỗi 255 ký tự hợp lệ tạo invoice và link. Đọc lại đủ nội dung, không cắt ngắn đầu vào sai để nhận.
- [x] **[AC-11](requirements.md#L172) · Hủy tranh chấp với thanh toán** — T20 · BE. Dùng hai kết nối PostgreSQL trên invoice còn hạn, điều khiển thứ tự khóa và commit. Nếu hủy trước, invoice `cancelled`, thanh toán bị từ chối, không có attempt hoặc Outbox. Nếu thanh toán trước, giữ phản hồi mock lại, quan sát `pending` với một attempt và hai Outbox, lệnh hủy bị từ chối. Đối chiếu audit của cả bên thắng và bên bị từ chối.
- [x] **[AC-35](requirements.md#L211) · Hủy lặp và trạng thái cuối** — T10, T12, T23, T28 · BE và Chrome. Hủy invoice `unpaid` còn hạn hai lần. Lần hai trả `cancelled`, chỉ một chuyển trạng thái và có lịch sử gửi lại. Gọi API hủy riêng với `paid` và `expired`. Cả hai bị từ chối đúng lý do, giữ nguyên trạng thái, không tạo thêm sự kiện chuyển sang `cancelled`.

### Gửi lại, thử lại và phạm vi key

- [x] **[AC-08](requirements.md#L164) · Lỗi trên tab thanh toán** — T17, T19, T28 · Chrome. Với từng cặp phương thức và currency, chọn **Charge Fail** khi link còn hạn. Chờ BE ghi nhận thất bại. Khi chưa bấm **Làm mới**, không có thông báo lỗi. Sau khi bấm, chỉ tab gửi lệnh báo lỗi và cho thử lại. Trước khi thử lại, mở link ở tab khác rồi tải lại tab gốc. Cả hai thấy `unpaid` và hai nút charge, không nhắc lỗi cũ. Không phát sinh lệnh mới cho tới khi người trả chủ động bấm. Đối chiếu một attempt `failed` qua kết quả BE.
- [x] **[AC-18](requirements.md#L184) · Gửi lại yêu cầu tạo invoice** — T11, T12, T18, T28 · BE và Chrome. Bỏ key thì từ chối, không có invoice. Thử riêng request chưa tới backend và mất phản hồi sau commit, gồm mất mạng, HTTP 5xx và timeout. FE báo lỗi, không tự gửi lại. Trước và sau reload, chặn tạo invoice thứ hai trong cùng tab của merchant này. Khi bấm **Thử gửi lại**, giữ nguyên key và nội dung. Nhánh đầu tạo một lần, nhánh sau trả đúng ID, link và hạn gốc. Khi có kết quả xác định, dữ liệu tạm được xóa và merchant mới được tạo tiếp với key mới. Thử đăng xuất từ tab khác cùng phiên khi tab gốc tạm dừng. Khi hoạt động lại, tab gốc không được khôi phục yêu cầu đã xóa.
- [x] **[AC-19](requirements.md#L185) · Gửi lại lệnh thanh toán** — T17, T18, T28 · BE và Chrome. Thiếu key bị từ chối, không có attempt. Gây mất mạng, HTTP 5xx và timeout HTTP trước khi FE biết kết quả. FE hiển thị lỗi kết nối và không tự gửi lại, kể cả khi có mạng trở lại. Mỗi lần bấm **Thử gửi lại** phải giữ đúng link, key, phương thức và kết quả mock. Nếu chưa tới BE, xét hạn tại lần gửi lại. Nếu đã commit, trả đúng attempt kể cả `failed`. Không phát sinh attempt thứ hai hoặc charge trùng. Timeout HTTP không tự kết thúc attempt.
- [x] **[AC-21](requirements.md#L187) · Cùng key, khác nội dung** — T08, T20 · BE. Giữ nguyên key và invoice. Lần lượt đổi riêng phương thức, đổi riêng thành công thành thất bại và thử chiều ngược lại trên ca độc lập. Từ chối từng thay đổi. Gửi lại payload gốc vẫn trả đúng attempt. Không đổi kết quả mock, không tạo thêm Outbox hoặc charge.
- [x] **[AC-37](requirements.md#L213) · Key tạo invoice theo merchant** — T08, T12, T20 · BE. Cùng nội dung, A tạo với hai key khác nhau, B dùng lại key đầu của A. Đếm đúng ba ID và ba link khác nhau. A chỉ quản lý hai invoice của A, B chỉ quản lý một invoice của B. Gửi lại key đầu trên từng tài khoản phải trả đúng invoice của tài khoản đó.
- [x] **[AC-38](requirements.md#L214) · Key payment toàn hệ thống** — T13, T20 · BE. Dùng key đã thanh toán invoice X để gửi lệnh cho Y, giữ phương thức và kết quả mock. Thử Y cùng merchant và Y khác merchant. Cả hai đều bị từ chối, không trả dữ liệu của X. X không đổi, Y không có attempt, Outbox hoặc charge mới.

### Hạn link, timeout và cấu hình

Dùng đồng hồ kiểm thử của T02 để điều khiển thời gian nhận thực tế. Ghi riêng lúc backend nhận request, lúc tạo thành công attempt, lúc nhận phản hồi và lúc commit. Delay mock chỉ xác định thời điểm sớm nhất có thể nhận phản hồi.

- [x] **[AC-14](requirements.md#L175) · Thành công sau hạn link** — T15, T23, T24 · BE. Nhận lệnh và tạo attempt trước hạn link 2 giây, timeout 30 giây. Cho worker xét hết hạn khi đang `pending`. Backend nhận thành công ở giây 5 của attempt. Trong lúc chờ không có sự kiện `expired`. Sau đó chỉ ghi `paid` một lần, timeout `SKIPPED`, không có `Late Success`.
- [x] **[AC-15](requirements.md#L176) · Thất bại sau hạn link** — T15, T23, T24 · BE. Lặp lại mốc trên với phản hồi thất bại ở giây 5. Invoice giữ `pending` tới khi có kết quả, sau đó chuyển thẳng sang `expired`. Attempt `failed`, timeout `SKIPPED`. Mở link vẫn xem được, gửi lệnh mới bị từ chối.
- [x] **[AC-16](requirements.md#L177) · Timeout trước phản hồi** — T15, T24 · BE. Đặt delay 40 giây, timeout 30 giây. Dùng hai invoice, một link còn hạn và một link đã hết hạn ở giây 30. Khi timeout, attempt đều `failed`, invoice lần lượt `unpaid` và `expired`, chỉ invoice đầu cho thử lại. Kiểm tra vẫn còn công việc nhận kết quả mock. Phản hồi ở giây 40 được ghi nhận theo AC-17 và không đảo kết quả timeout.
- [x] **[AC-33](requirements.md#L209) · Biên timeout và chờ commit** — T15, T22, T24 · BE. Trên bốn invoice độc lập, nhận lệnh ở giây 0, chờ khóa 10 giây rồi tạo attempt với timeout 30 giây. Đưa phản hồi thành công vào đúng các mốc bên dưới. Chạy riêng phép thử transaction tiếp nhận còn mở.
- [x] **[AC-34](requirements.md#L210) · Thay đổi cấu hình khi đang xử lý** — T07, T23, T24 · BE. Tạo invoice hạn 10 phút, bắt đầu A với delay 5 giây và timeout 30 giây. Khi A còn `pending`, đổi cấu hình kiểm thử thành 30 phút, 8 giây và 45 giây. A giữ mốc 5/30. Cho A thất bại khi link còn hạn rồi bắt đầu B trên cùng invoice. B dùng 8/45 nhưng link vẫn hết hạn sau 10 phút tính từ lúc tạo invoice. Invoice mới dùng hạn 30 phút. Khôi phục cấu hình kiểm thử sau ca này.

| AC-33 · Từ lúc tạo attempt | Từ lúc backend nhận lệnh | Kết quả                                                |
| -------------------------- | ------------------------ | ------------------------------------------------------ |
| 25 giây                    | 35 giây                  | Invoice `paid`, timeout `SKIPPED`.                     |
| 29.999 giây                | 39.999 giây              | Invoice `paid`, không ghi đối soát muộn.               |
| 30.000 giây                | 40.000 giây              | Timeout, attempt `failed`, một mục `Late Success`.     |
| 30.001 giây                | 40.001 giây              | Cùng kết quả timeout, kể cả khi worker chưa kịp xử lý. |

Với hai ca timeout, đối chiếu trạng thái invoice theo AC-16. Thử tiếp với `receivedAt` ở giây 29.999 của attempt nhưng đến giây 35 transaction tiếp nhận mới kết thúc. Worker timeout phải chờ. Nếu commit, ghi `paid` một lần. Nếu rollback, xét phản hồi đúng hạn khác đã lưu. Chỉ timeout khi không còn phản hồi hợp lệ trước hạn. Đổi thứ tự worker đọc hai Outbox không được đổi kết quả.

### Phản hồi muộn, lặp và đối soát

Dùng phản hồi giả lập trong integration tests của T22. Đối chiếu bảng đối soát, audit, trạng thái invoice và từng attempt ở DB. Không tạo thêm nút, endpoint công khai hoặc dùng seed local làm bằng chứng phân loại.

- [x] **[AC-17](requirements.md#L178) · A đã timeout** — T22, T24 · BE. Chạy độc lập sáu tổ hợp trong bảng dưới, mỗi lần bắt đầu với A đã `failed` và link còn hạn. Mỗi phản hồi muộn phải có lịch sử và không thay đổi A. Nếu đã có B, giữ nguyên kết quả, mốc thời gian và Outbox của B.
- [x] **[AC-40](requirements.md#L221) · Phản hồi lặp** — T22, T24 · BE. Gửi lại cùng attempt, mã giao dịch và kết quả sau khi đã xử lý, thử cả giao dịch đã có trong đối soát. Mỗi lần provider gửi thật tăng một sự kiện nhận. Trạng thái invoice và attempt không đổi. Số mục đối soát và số lần chuyển `paid` không tăng. Thử crash sau khi lưu phản hồi và cho worker khác đọc lại cùng bản ghi. Lần đọc lại không tạo sự kiện nhận mới.
- [x] **[AC-41](requirements.md#L222) · Cùng mã, kết quả trái ngược** — T22 · BE. Cho hai phản hồi đến ở giây 5 và 6 khi link còn hạn, xử lý theo thứ tự ngược. Thất bại trước rồi thành công thì attempt `failed`, invoice `unpaid`, một mục `Late Success`. Thành công trước rồi thất bại thì invoice `paid`, thất bại chỉ ghi lịch sử. Đối chiếu lịch sử của từng phản hồi. Lặp lại cả hai ca với `receivedAt` bằng nhau, xét `receiptSequence` nhỏ hơn trước. Đổi mốc nhận lệch 1 ms để xác nhận thời điểm nhận ưu tiên hơn sequence.

| AC-17 · Trạng thái khi nhận phản hồi A | A báo thành công muộn                                     | A báo thất bại muộn                |
| -------------------------------------- | --------------------------------------------------------- | ---------------------------------- |
| Chưa có B                              | Giữ `unpaid`, thêm một `Late Success` kèm mã giao dịch A. | Giữ `unpaid`, chỉ ghi lịch sử.     |
| B đang xử lý                           | Giữ `pending`, thêm một `Late Success` của A.             | Giữ `pending`, chỉ ghi lịch sử.    |
| B đã thanh toán                        | Giữ `paid` nhờ B, thêm một `Late Success` của A.          | Giữ `paid` nhờ B, chỉ ghi lịch sử. |

### Audit và đối chiếu sau tích hợp

- [x] **[AC-23](requirements.md#L189) · Lịch sử chuyển trạng thái** — T23, T24, T25, T27 · BE. Chạy các luồng độc lập gồm tạo rồi hủy, hết hạn không có lượt xem, thanh toán thất bại rồi thành công, timeout rồi nhận phản hồi muộn và phục hồi. Đối chiếu từng chuyển trạng thái với đúng một sự kiện có đủ [trường liên quan](requirements.md#L134). Cho transaction nghiệp vụ rollback, kiểm tra không có sự kiện chuyển trạng thái chưa commit. Phản hồi đã lưu riêng vẫn còn. Khi API và worker cùng xử lý, không ghi hai lần thay đổi. T27 tổng hợp sau T24 và T26. UI không hiển thị lịch sử audit.
- [x] **[AC-44](requirements.md#L225) · Từng retry và từ chối** — T08, T20, T23, T24, T27 · BE. Gửi lại hai lần yêu cầu tạo invoice đã thành công, rồi hai lần lệnh thanh toán đã có attempt. Đếm hai lần retry cho mỗi thao tác, vẫn một invoice và một attempt. Dùng dữ liệu riêng cho từng lý do từ chối gồm đang `pending`, hết hạn, khác payload và thiếu key. Gửi từng trường hợp hai lần. Đếm đúng hai lần từ chối cho mỗi lý do, kể cả khi bị chặn trước transaction nghiệp vụ. Không thêm invoice, attempt, Outbox hoặc charge. Không ghi key, token hoặc URL thanh toán đầy đủ vào audit.

## Kiểm tra bổ sung sau PR #3

Các dòng dưới đây ghi nhận [kết quả local](docs/ACCEPTANCE.md#local-boundary-review) trên nhánh `codex/payment-boundary-audit`. Bằng chứng triển khai của T29 và T30 chỉ áp dụng cho bản `9fc7547`.

- [x] **P1 · T13, T23, AC-32.** [Test tiếp nhận](apps/api/tests/payment/payment-admission.integration.spec.ts) giữ body chưa hoàn tất qua hạn, kiểm tra worker chờ và xét lại trạng thái. Thử sweep trước khi đăng ký khóa, khi hết chỗ, lúc client đóng và khi hết hạn đọc body.
- [x] **P2 · T23.** Hai lệnh hợp lệ trước hạn cùng chờ một invoice. Ép rollback riêng A tại PostgreSQL. B tạo đúng một attempt và hai Outbox. Không có sự kiện hết hạn sớm. Gửi lại B sau hạn trả thành công.
- [x] **P2 · T24, AC-20.** [Hai process độc lập](apps/api/tests/payment/worker-crash.integration.spec.ts) với SIGKILL sau charge hoặc sau khi commit receipt. Đếm charge, receipt, sự kiện, kiểm tra claim cũ và thời điểm gốc.
- [x] **P2 · T06, T17, AC-13, AC-32.** [Test checkout](apps/web/src/app/checkout-time.spec.tsx) và Chrome với đồng hồ lệch hai chiều, qua hạn khi tab mở, giữ pending, thử gửi lại và làm mới thủ công.
- [x] **P3 · T29–T30, AC-24, AC-45.** Cập nhật tài liệu và liên kết [proof production PR #3](https://github.com/duydlam/nexxo-payment-links/pull/3#issuecomment-7881279435), giữ riêng kết quả PR #2.

- [x] **T17, T19 · Khôi phục tab.** [Chrome local](docs/ACCEPTANCE.md#checkout-after-a-suspended-tab) kiểm tra tab bị đóng băng, đồng hồ tạm dừng, mất mạng, mở lại trước hạn và pending qua hạn. [Test FE](apps/web/src/app/checkout-time.spec.tsx) kiểm tra sự kiện trùng, chặn charge khi xác minh và giữ nguyên key khi thử gửi lại.

## Đối chiếu nghiệm thu

Dùng [nội dung từng AC](requirements.md#L151) làm kết quả mong đợi. Mỗi dòng có một nơi tổng hợp bằng chứng. Ghi tên test hoặc thao tác, môi trường, kết quả thực tế và đường dẫn bằng chứng đã loại dữ liệu nhạy cảm.

| Tiêu chí                                 | Task cung cấp bằng chứng                    | Kiểm tra chính                                                                               |
| ---------------------------------------- | ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| AC-01, AC-02, AC-25, AC-26, AC-27        | T04, T09, T10, T11, T12, T25, T28           | Tài khoản, phiên, nhiều tab, đổi merchant và phân quyền                                      |
| AC-03, AC-05, AC-06, AC-13, AC-28        | T06, T10, T12, T13, T17, T18, T19, T28      | Sáu trường công khai, link lỗi, hóa đơn 0, bất biến và sao chép                              |
| AC-04, AC-29, AC-30, AC-31               | T04, T06, T10, T28                          | Mô tả và số tiền chính xác từ bàn phím đến DB và ngược lại                                   |
| AC-07, AC-08, AC-09, AC-10               | T14, T17, T18, T19, T27, T28                | 16 ca tích hợp BE, kiểm tra tab gốc, làm mới và thử lại trên Chrome                          |
| AC-11, AC-12, AC-35                      | T10, T12, T20, T23, T24, T28                | Hủy, chặn khi đang xử lý và giới hạn phục hồi                                                |
| AC-14, AC-15, AC-16, AC-32, AC-33, AC-34 | T02, T07, T15, T18, T22, T23, T24           | Hạn link, timeout, chờ khóa, rollback và thay đổi cấu hình                                   |
| AC-18, AC-19, AC-36, AC-37, AC-39        | T08, T11, T12, T17, T18, T20, T28           | Replay, mất phản hồi, key theo merchant và trạng thái hiện tại                               |
| AC-20, AC-21, AC-22, AC-38               | T08, T13, T14, T16, T18, T20, T21, T23, T24 | Key payment toàn cục, cạnh tranh, takeover và số lần charge                                  |
| AC-17, AC-40, AC-41, AC-42               | T22, T24, T27                               | Integration tests BE kiểm tra thứ tự phản hồi, giao dịch muộn, lặp và phân loại đối soát     |
| AC-43                                    | T25, T26, T28                               | Kiểm tra UI, bảy nhóm thông tin và phân quyền với seed local trên Chrome                     |
| AC-23, AC-44                             | T08, T20, T22, T23, T24, T25, T27           | Lịch sử mọi thay đổi, retry và từ chối                                                       |
| AC-24, AC-45                             | T27, T28, T29, T30                          | Kiểm tra local, ảnh hoặc video trên PR trước merge, luồng chính sau deploy và hồ sơ bàn giao |

## Bổ sung bộ nhớ đệm Redis

- [x] Tách CacheModule và client Redis riêng, dùng cấu hình kết nối chung, DB 1 production và tiền tố ứng dụng. Giữ timeout 50 ms, không xếp lệnh khi mất kết nối, không thử lại lệnh, kết nối lại trong nền và log an toàn.
- [x] Thêm facade đọc link công khai. Kiểm tra ba khóa bằng một MGET theo thứ tự terminal, immutable, negative. Kiểm tra snapshot, loại mục sai và chuyển về PostgreSQL. Dùng TTL cố định 7 ngày và 30 giây. Chỉ đọc trạng thái hiện tại sau refresh cho immutable, ghi terminal khi đủ điều kiện.
- [x] Thêm facade gửi lại tạo invoice và thanh toán theo đúng phạm vi key. Lưu snapshot đã commit trong 24 giờ, giữ receivedAt và bước tiếp nhận. Kiểm tra payload, bản ghi đích và audit khi hit. Bảo đảm 409 khi khác nội dung, 503 khi audit lỗi và trạng thái replay hiện tại. Giữ quyết định đã chấp nhận khi timeout.
- [x] Thêm dọn cache theo phạm vi trước khi xóa PostgreSQL. Dừng nếu không xác nhận được việc xóa và kiểm tra lại sau đó để xử lý ghi đến muộn. Không dùng lệnh xóa toàn bộ Redis.
- [x] Chạy unit tests cho hit, miss, dữ liệu sai, lỗi Redis, replay, xung đột và audit. Chạy lại bộ regression hiện có. Không bổ sung integration suite mới cho cache.
- [ ] Trước khi deploy, xác minh ACL production cho MGET. ACL DRYRUN hiện từ chối lệnh này. Cấp quyền phù hợp và kiểm tra lại qua quy trình vận hành.
- [ ] Deploy và kiểm tra sau phát hành khi điều kiện ACL đã đạt. Chưa thay đổi VPS trong công việc này.

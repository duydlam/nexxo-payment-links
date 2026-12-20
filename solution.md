<!-- nexxo-fp: 358341e6 -->

# Payment Links — Brainstorm hướng giải quyết

**Thiết kế và quyết định triển khai.** Mục cuối ghi nhận các kiểm chứng theo phiên bản. [Requirements](requirements.md) là căn cứ nghiệm thu.

## 1. Đi từ một tình huống dễ xử lý sai

Backend nhận yêu cầu và tạo thành công attempt ở giây 598. Link hết hạn ở giây 600. Với delay 5 giây, phản hồi mock đến hạn ở giây 603. Nếu worker quét ở giây 600 và 605, merchant bấm **Làm mới** ở giây 603 vẫn thấy `pending`. Khi backend nhận thành công ở giây 605, invoice chuyển sang `paid`. Link đã hết hạn nhưng attempt vẫn còn trong thời hạn 30 giây tính từ giây 598.

Ba câu hỏi cần được trả lời độc lập trong mọi luồng:

| Câu hỏi                                           | Dữ liệu quyết định                                                   | Ví dụ                                                                           |
| ------------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Người trả có được bắt đầu một lần thanh toán mới? | Trạng thái invoice và thời điểm backend nhận yêu cầu so với hạn link | Link chỉ cho xem khi đã hết hạn.                                                |
| Đây là lần gửi lại hay một ý định mới?            | Phạm vi key, key và nội dung yêu cầu gốc                             | Gửi lại A đã thất bại vẫn trả kết quả A, kể cả sau khi B thanh toán thành công. |
| Kết quả này có quyền thay đổi invoice?            | Attempt đang xử lý, hạn của attempt và các phản hồi đã ghi nhận      | Thành công muộn có thể cần đối soát dù invoice vẫn giữ nguyên.                  |

**Đã chốt một job định kỳ trên BullMQ cho toàn hệ thống.** PostgreSQL lưu trạng thái giao dịch và các công việc chờ trong Transactional Outbox. Mỗi lượt, worker xử lý phản hồi mock và timeout, phục hồi attempt bị kẹt và giao dịch còn thiếu đối soát, rồi kiểm tra invoice `unpaid` đã hết hạn. Khoảng cách giữa các lượt quét mặc định là 5 giây, cấu hình qua `.env`.

## 2. Cân nhắc phương án

| Quyết định      | Hướng đề xuất                                                                                              | Phương án khác và đánh đổi                                                                                                                |
| --------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Tổ chức backend | API và worker dùng chung codebase NestJS và Docker image. Mỗi process chạy trong một Deployment K3s riêng. | Hai Deployment cho phép thay đổi số replica độc lập. Khi phát hành phải kiểm tra cả hai vai trò và khả năng xử lý job từ phiên bản trước. |
| Kết quả mock    | Một lịch BullMQ trên Redis kích hoạt worker đọc các công việc đến hạn trong Outbox của PostgreSQL.         | Lịch dùng chung giúp số job BullMQ độc lập với số attempt. Thời điểm nhận kết quả phụ thuộc vào nhịp quét và tải của worker.              |
| Đọc trạng thái  | Người trả và merchant bấm **Làm mới** để lấy trạng thái hiện tại.                                          | FE không gửi truy vấn định kỳ. Trạng thái đang hiển thị có thể cũ cho đến khi người dùng bấm nút hoặc mở lại trang.                       |
| Dữ liệu nóng    | PostgreSQL quyết định quyền thanh toán. Redis lưu phiên và các snapshot có thời hạn.                       | Chỉ lưu dữ liệu công khai bất biến hoặc trạng thái cuối. Trạng thái đang thay đổi luôn được đọc từ PostgreSQL.                            |

### Phân công trách nhiệm trong nền tảng hiện có

- **React, MUI, Axios** đảm nhiệm ba màn hình nghiệp vụ gồm danh sách và tạo invoice, trang thanh toán công khai, danh sách đối soát chỉ đọc. Các màn hình tài khoản dùng chung phiên merchant.
- **NestJS** tách trách nhiệm xác thực merchant, quản lý invoice, xử lý attempt và mô phỏng provider. Quy tắc chuyển trạng thái tập trung tại cùng một nơi cho cả yêu cầu HTTP và tác vụ nền.
- **PostgreSQL qua TypeORM** lưu dữ liệu nghiệp vụ, việc cần xử lý sau và bằng chứng truy vết. Khi triển khai sau này cần tính đến việc dự án đang tắt tự đồng bộ schema và tự chạy migration. [Cấu hình API](apps/api/src/app/app.module.ts)
- **Redis** lưu phiên merchant, hàng đợi BullMQ và bộ nhớ đệm có thời hạn cho link công khai và quyết định gửi lại. Nếu Redis mất dữ liệu, merchant có thể cần đăng nhập lại. PostgreSQL giữ trạng thái tiền, idempotency key và thông tin cần để khôi phục việc chưa hoàn tất. Readiness hiện kiểm tra cả Redis nên sự cố Redis vẫn có thể ảnh hưởng khả năng truy cập toàn API. [Nền tảng hiện có](README.md)

### Triển khai API và worker trên K3s — đã chốt

Mỗi bản phát hành xây dựng một Docker image backend chứa cả hai lệnh khởi động. Hai Deployment K3s dùng cùng phiên bản image, mỗi Deployment chọn lệnh theo vai trò. API và worker dùng chung các quy tắc chuyển trạng thái, đối soát và audit. Mỗi process tự mở và kết thúc transaction của mình.

| Deployment | Vai trò                                                                                  | Khi cần tăng số replica                                                    |
| ---------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| API        | Nhận HTTP, xác thực, quản lý invoice và tiếp nhận yêu cầu thanh toán.                    | Lưu lượng HTTP hoặc thời gian phản hồi tăng.                               |
| Worker     | Một replica xử lý Outbox, phục hồi attempt và kiểm tra hạn invoice trong cùng lượt quét. | Cần dự phòng khi pod dừng hoặc có thêm replica sẵn sàng nhận lượt kế tiếp. |

API và worker có thể tăng giảm số replica độc lập. **Mỗi lượt quét do một worker xử lý. Các lượt khác nhau được phép chạy đồng thời.** Khi A vẫn đang xử lý lượt trước, B có thể nhận lượt kế tiếp từ cùng lịch BullMQ. Các replica cũng có thể tiếp quản khi một pod dừng. [BullMQ Job Schedulers](https://docs.bullmq.io/guide/job-schedulers/) · [BullMQ về xử lý đồng thời](https://docs.bullmq.io/guide/workers/concurrency)

## 3. Trải nghiệm và ranh giới truy cập

### Merchant

Đề xuất giữ email và mật khẩu để người chấm tự trải nghiệm ngay. Kiểm tra tên hiển thị có nội dung, tối đa 100 ký tự, và ràng buộc email duy nhất, kể cả khi hai lượt đăng ký xảy ra đồng thời. Email trùng trả “Email đã được sử dụng”. Sai mật khẩu hoặc không có email đều trả “Email hoặc mật khẩu không chính xác”. Thông báo đăng ký theo đề bài có thể tiết lộ email đã tồn tại.

Đề xuất băm mật khẩu với Argon2id và salt riêng cho từng mật khẩu. [OWASP về lưu mật khẩu](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)

**JWT Bearer và Redis session allowlist đã được chốt cho bài test.** FE lưu JWT của merchant trong `localStorage`. Axios chỉ gửi Bearer token tới API quản lý. Các yêu cầu thanh toán công khai độc lập với phiên merchant. Guard hiện xác minh JWT và gắn danh tính vào request. Thiết kế bổ sung bước kiểm tra phiên Redis trước khi cấp quyền quản lý. Token demo không cấp quyền merchant. [Guard hiện tại](apps/api/src/auth/jwt-auth.guard.ts)

1. **Đăng nhập.** Merchant được đăng nhập đồng thời trên nhiều thiết bị. Mỗi lần đăng nhập thành công tạo một phiên Redis độc lập với định danh riêng và JWT tương ứng. JWT có thời hạn mặc định **1 giờ kể từ lúc cấp**, cấu hình qua `.env`. TTL của từng phiên bằng thời gian còn lại đến lúc JWT đó hết hạn. Bài test không dùng refresh token.
2. **Truy cập API quản lý.** Với mỗi request, backend xác minh chữ ký và hạn JWT, sau đó kiểm tra định danh phiên còn trong allowlist và thuộc đúng merchant. Chỉ khi cả hai bước hợp lệ, backend mới gắn danh tính merchant vào request. Việc truy cập hoặc tải lại trang không gia hạn JWT hay TTL.
3. **Đăng xuất.** Backend chỉ xóa phiên Redis tương ứng với JWT đang dùng để đăng xuất. Mọi yêu cầu quản lý mới dùng JWT đó đều bị từ chối ngay, kể cả khi JWT chưa hết hạn. FE xóa JWT của phiên này và thông báo đăng xuất cho các tab dùng chung phiên. Mỗi tab tự xóa key và payload tạo invoice của phiên đó trong `sessionStorage`, bỏ nút **Thử gửi lại** và yêu cầu đăng nhập lại để quản lý. Các phiên độc lập giữ nguyên quyền truy cập, thời hạn và dữ liệu tạm.

**Phạm vi dọn dữ liệu.** Phân biệt đăng xuất chủ động với JWT tự hết hạn. Tab đang tạm dừng phải kiểm tra việc đăng xuất khi hoạt động lại, trước khi khôi phục dữ liệu hoặc cho phép gửi lại. Chỉ dọn dữ liệu thuộc phiên vừa đăng xuất. Thông báo đến trễ của phiên cũ không được xóa dữ liệu của phiên mới. Không truyền JWT, idempotency key hoặc payload trong thông báo giữa các tab.

Khi tải lại trang trên cùng origin, FE đọc lại JWT và tiếp tục phiên nếu backend xác nhận còn hiệu lực. Nếu phiên đã hết hạn hoặc bị thu hồi, FE xóa JWT cũ và yêu cầu đăng nhập lại. Khi JWT hết hạn, FE vẫn giữ dữ liệu tạm của yêu cầu tạo invoice chưa có kết quả trong `sessionStorage`. [MDN về localStorage](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)

Hai tình huống kiểm tra theo cấu hình mặc định:

- **[AC-01](requirements.md#L157) và [AC-18](requirements.md#L184).** Cùng merchant đăng nhập trên thiết bị A lúc 09:00 và B lúc 09:10. Trên A, tab 1 mất phản hồi tạo invoice, tab 2 cùng phiên đăng xuất lúc 09:15. Cả hai tab mất quyền quản lý và xóa dữ liệu tạm, JWT cũ bị từ chối ngay. Tải lại tab 1 và đăng nhập lại cùng merchant, kiểm tra yêu cầu cũ không xuất hiện và không tự gửi. Thử lại khi tab 1 tạm dừng lúc đăng xuất. Trên B, kiểm tra phiên vẫn truy cập được, giữ hạn 10:10 và giữ nguyên yêu cầu riêng chưa rõ kết quả.
- **AC-27.** Merchant đăng nhập lúc 09:00 và tải lại trang lúc 09:55. Phiên Redis còn 5 phút. Từ 10:00, merchant phải đăng nhập lại trên thiết bị đó. Người trả vẫn sử dụng link theo trạng thái và thời hạn riêng của invoice.

Đánh đổi của lựa chọn này là JavaScript chạy trên cùng origin có thể đọc JWT, kể cả mã bị chèn qua XSS trên trang thanh toán công khai. OWASP khuyến cáo tránh lưu định danh phiên trong `localStorage`. Thời hạn token ngắn và thu hồi phiên giúp giới hạn thời gian dùng token bị lộ nhưng vẫn còn rủi ro đánh cắp token. [OWASP về lưu trữ trên trình duyệt](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html)

Các thao tác quản lý lấy merchant từ phiên đã xác thực. Truy vấn invoice và đối soát luôn giới hạn theo chủ sở hữu. Yêu cầu đọc hoặc hủy dữ liệu của người khác trả cùng kết quả như dữ liệu không tồn tại. Phiên hết hạn yêu cầu đăng nhập lại. Merchant có thể sao chép lại link ở mọi trạng thái.

#### Mất phản hồi khi tạo invoice — đã chốt

Trước khi gửi yêu cầu tạo invoice, FE lưu tạm idempotency key và payload gốc gồm mô tả, tổng tiền và loại tiền trong `sessionStorage` theo merchant. Nếu mất kết nối, gặp HTTP 5xx hoặc timeout, FE giữ lại dữ liệu này, báo lỗi và hiển thị nút **Thử gửi lại**.

- **Một yêu cầu cho mỗi merchant trong mỗi tab.** FE chỉ kiểm tra yêu cầu chưa rõ kết quả của merchant đã xác thực trong tab hiện tại. Nếu có, FE chặn tạo invoice tiếp theo và giữ nguyên key cùng payload. Khi API xác nhận thành công hoặc từ chối dứt điểm, merchant có thể tạo invoice mới với key mới.
- **Tải lại cùng tab.** Nếu đúng merchant có yêu cầu chưa rõ kết quả, FE khôi phục nút **Thử gửi lại** và tiếp tục chặn merchant đó tạo invoice mới. Tải lại trang hoặc có mạng trở lại không tự gửi lệnh.
- **JWT tự hết hạn và đổi tài khoản.** Ẩn yêu cầu của A và giữ dữ liệu tạm. Nếu B đăng nhập trong cùng tab, FE chỉ xét dữ liệu của B. B có thể tạo invoice nếu chính B chưa có yêu cầu nào chờ kết quả. Khi A đăng nhập lại, FE khôi phục yêu cầu của A. Chỉ khi A bấm **Thử gửi lại**, FE mới gửi key và payload gốc với JWT mới của A.
- **Xóa dữ liệu tạm.** Khi nhận kết quả xác định, đối chiếu cả mã merchant của yêu cầu gốc và key trước khi xóa. Hai merchant có thể dùng cùng key theo [AC-37](requirements.md#L213). Phản hồi đến trễ của A không được thay đổi giao diện hay dữ liệu tạm của B. Đăng xuất chủ động chỉ dọn dữ liệu thuộc phiên vừa đăng xuất trên các tab dùng chung phiên đó.

**Kiểm chứng [AC-27](requirements.md#L198).** Backend đã tạo invoice cho A nhưng phản hồi bị mất, sau đó JWT của A tự hết hạn. Trên cùng tab, đăng nhập bằng B, tạo invoice độc lập rồi đăng xuất. Kiểm tra B không thấy hay gửi lại được yêu cầu của A. Đăng nhập lại bằng A, kiểm tra FE vẫn chặn A tạo invoice mới và không tự gửi lệnh. Bấm **Thử gửi lại** và xác nhận A nhận đúng invoice và link ban đầu. Link công khai hoạt động độc lập với các lần đổi tài khoản.

**Hai yêu cầu cùng chưa rõ kết quả.** Lặp lại tình huống trên nhưng lần này B cũng mất phản hồi và JWT tự hết hạn. Dùng cùng giá trị key cho hai merchant trong kiểm thử. Sau khi A gửi lại thành công, đăng nhập lại bằng B và kiểm tra B vẫn có thể gửi lại đúng payload của B. Mỗi merchant có đúng một invoice. Hai invoice có hai link riêng.

**Kiểm chứng [AC-18](requirements.md#L184).** Với cùng một merchant, ngắt kết nối sau khi backend tạo invoice 1 nhưng trước khi FE nhận phản hồi. Thử tạo invoice 2 trong cùng tab trước và sau khi tải lại. Kiểm tra FE không gửi yêu cầu thứ hai, không tự gửi lại yêu cầu đầu và vẫn giữ key cùng payload gốc. Bấm **Thử gửi lại** rồi đối chiếu mã invoice, link và hạn thanh toán với bản ghi ban đầu. Chỉ có một invoice và lịch sử ghi nhận lần gửi lại. Nếu yêu cầu đầu chưa tới backend, lần gửi lại hợp lệ tạo invoice một lần. Sau khi có kết quả xác định, kiểm tra FE xóa dữ liệu tạm và cho tạo invoice 2 với key mới.

### Người có link

Đề xuất một định danh công khai ngẫu nhiên, khó đoán, độc lập với mã quản lý nội bộ và có thể dựng lại đúng link cho chủ sở hữu. Hạn dùng cho thanh toán tách khỏi khả năng mở link. Giới hạn dữ liệu công khai bằng danh sách sáu trường ở [mục 1.1](requirements.md#11-merchant-và-người-trả). Không đưa URL đầy đủ, thông tin đăng nhập, key hoặc token vào log, audit và ảnh minh chứng. Link không hợp lệ luôn báo “Payment link không tồn tại hoặc không hợp lệ”.

Khi có thể thanh toán, người trả chọn Credit/Debit Card, Bank Transfer, QR Code hoặc E-Wallet rồi bấm **Charge Success** hay **Charge Fail**. Cả tám tổ hợp phương thức và loại tiền dùng cùng luồng. Các nút chỉ chọn kết quả mô phỏng. Backend lấy tổng tiền và loại tiền từ invoice.

#### Mất phản hồi khi gửi lệnh thanh toán — đã chốt

Nếu mất kết nối trước khi FE nhận phản hồi, hiển thị “Mất kết nối. Chưa xác định được kết quả thanh toán.” và nút **Thử gửi lại**. Với HTTP 5xx hoặc timeout, cũng cho phép gửi lại thủ công. FE không tự gửi lại lệnh, kể cả khi có mạng trở lại.

| Thao tác                 | Khi nào dùng                             | Yêu cầu gửi đi                                                                                  |
| ------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Thử gửi lại**          | Chưa biết backend đã nhận lệnh hay chưa  | Gửi lại đúng link, idempotency key và payload ban đầu, gồm cả phương thức và kết quả mock.      |
| **Làm mới**              | Đã biết attempt đang xử lý               | Chỉ hỏi trạng thái, không gửi lệnh thanh toán.                                                  |
| **Thử lại sau thất bại** | Invoice hiện là `unpaid` và link còn hạn | Người trả chủ động chọn **Charge Success** hoặc **Charge Fail** để bắt đầu lần mới với key mới. |

**Kiểm chứng [AC-19](requirements.md#L185).** Ngắt kết nối sau khi backend đã commit nhưng trước khi FE nhận phản hồi. Khi mạng trở lại, kiểm tra không có lệnh mới cho đến khi bấm **Thử gửi lại**. API ghi nhận lần gửi lại và trả kết quả của đúng attempt cũ. Nếu lệnh đầu chưa tới backend, API kiểm tra trạng thái và hạn link tại thời điểm nhận lệnh gửi lại. Không tạo quá một attempt cho cùng key.

**Gửi lại sau khi invoice đã được thanh toán ([AC-39](requirements.md#L215)).** A mất phản hồi, attempt của A thất bại, sau đó B thanh toán thành công. Khi A bấm **Thử gửi lại**, API trả `failed` của A theo key gốc. FE kiểm tra trạng thái hiện tại của invoice trước khi hiển thị. Nếu invoice đã `paid`, tab A chỉ hiển thị invoice đã thanh toán. Không hiện lỗi cũ, không bật lại nút thanh toán và không tạo attempt mới.

#### Nút Làm mới trên trang thanh toán — đã chốt

Khi mở link, FE tải trạng thái hiện tại. Nếu invoice đang `pending`, cả tab gửi lệnh và trang mở lại đều hiển thị nút **Làm mới**. Mỗi lần bấm, FE hỏi API lấy trạng thái một lần. Merchant cũng dùng nút **Làm mới** trên danh sách invoice. FE không tự truy vấn định kỳ. Worker vẫn quét Outbox theo lịch riêng dù người dùng không bấm nút.

- **Đang chờ.** Nút **Làm mới** không gửi lại lệnh thanh toán. Khi trạng thái vẫn là `pending`, người trả chưa thể đổi phương thức hoặc bắt đầu attempt khác. Nếu truy vấn lỗi, người trả có thể bấm **Làm mới** lần nữa. Lỗi kết nối chưa phải bằng chứng thanh toán thất bại.
- **Có kết quả.** Nếu thành công, hiển thị `paid`. Theo [AC-08](requirements.md#L164), chỉ hiển thị thông báo thất bại khi người trả bấm **Làm mới** trên chính tab đã gửi lệnh và nhận kết quả `failed` của attempt đó. Chỉ cho thử lại khi invoice hiện là `unpaid` và link còn hạn. Khi người trả chủ động thử lại, dùng key mới.
- **Rời trang.** Backend tiếp tục xử lý. Khi mở lại link hoặc mở ở tab khác, trang hiển thị trạng thái hiện tại và không nhắc lại lỗi cũ. Nếu invoice vẫn `unpaid` và link còn hạn, hiển thị **Charge Success** và **Charge Fail**.

**Đề xuất phân biệt các lần thanh toán.** Tab đã gửi lệnh hỏi kết quả của chính lần đó qua một tham chiếu ngẫu nhiên, giới hạn theo link và chỉ giữ trong bộ nhớ trang. Tab khác hoặc trang mở lại chỉ đọc trạng thái invoice. Khi gửi lại yêu cầu của A, kết quả của A không quyết định trạng thái hiện tại của invoice hay quyền thanh toán tiếp. Không công khai ID nội bộ hay danh sách attempt.

## 4. Dữ liệu tối thiểu và độ chính xác

| Khái niệm            | Thông tin cần giữ và lý do                                                                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Merchant             | Danh tính, email duy nhất, tên hiển thị và mật khẩu đã băm.                                                                                                                           |
| Invoice và link      | Chủ sở hữu, mô tả bất biến, số tiền theo đơn vị nhỏ nhất, loại tiền, định danh link, trạng thái, thời điểm tạo và hết hạn. Một link cho một invoice nên có thể dùng cùng bản ghi.     |
| Yêu cầu có key       | Loại thao tác, phạm vi, dấu nhận diện key và nội dung, tham chiếu kết quả hoặc lý do từ chối. Giữ được quyết định từ chối B dù B chưa có attempt.                                     |
| Payment attempt      | Invoice, phương thức, kết quả mock đã chọn, trạng thái, thời điểm bắt đầu, hạn chờ, thời điểm dự kiến trả kết quả và mã giao dịch mock ổn định.                                       |
| Transactional Outbox | Mỗi attempt có đúng hai bản ghi độc lập, `MOCK_PROVIDER_RESULT` và `PAYMENT_TIMEOUT`. Từng bản ghi có hạn xử lý, trạng thái, số lần retry, thời điểm thử tiếp và thông tin lỗi riêng. |
| Phản hồi provider    | Attempt, mã giao dịch, kết quả, `receivedAt` và số thứ tự `receiptSequence` do PostgreSQL cấp khi tiếp nhận. Giữ cả hai mốc để truy vết thứ tự xét phản hồi.                          |
| Đối soát             | Một mục cho từng giao dịch cần xem xét, liên kết attempt và lý do. Truy ngược invoice để kiểm tra chủ sở hữu.                                                                         |
| Audit                | Chuỗi sự kiện theo thời gian. Một lần gửi lại hoặc một phản hồi lặp vẫn tạo sự kiện riêng dù trạng thái không đổi.                                                                    |

### Số tiền và giới hạn lưu trữ — đã chốt

1. **FE.** Kiểm tra chuỗi nhập trước khi quy đổi. VND chỉ nhận số đồng nguyên, USD nhận tối đa hai chữ số lẻ có nghĩa. Chỉ bỏ phần dư nếu mọi chữ số dư đều bằng 0. Với USD, ghép phần nguyên với phần lẻ đã bổ sung đủ hai chữ số để lấy số cent. Ví dụ, `1234.5` thành `"123450"`. Dùng thao tác trên chuỗi, tránh chuyển qua JavaScript `Number`. Khi hiển thị, FE quy đổi ngược và định dạng hai chữ số thập phân cho cả hai loại tiền.
2. **API và backend.** Nhận và trả **chuỗi số nguyên không âm** tính bằng đồng hoặc cent, kèm loại tiền riêng. Backend kiểm tra chuỗi chỉ chứa chữ số, đọc trực tiếp bằng `BigInt` và giữ nguyên đơn vị. Không nhân thêm 100 cho USD. Chuỗi có dấu thập phân, ký hiệu khoa học, dấu phân nhóm hoặc giá trị kiểu số JSON đều bị từ chối.
3. **PostgreSQL.** Lưu số đơn vị nhỏ nhất bằng [`BIGINT`](https://www.postgresql.org/docs/current/datatype-numeric.html#DATATYPE-INT). Nếu số đơn vị vượt `9223372036854775807`, backend từ chối tạo invoice và báo “Số tiền vượt giới hạn hỗ trợ”. Không đặt thêm hạn mức nghiệp vụ hay tự làm tròn.

| Merchant nhập                               | API nhận và trả          | Giá trị lưu       | Người trả thấy                 |
| ------------------------------------------- | ------------------------ | ----------------- | ------------------------------ |
| `100.00 VND`                                | `"100"`                  | 100 đồng          | `100.00 VND`                   |
| `1.000 USD`                                 | `"100"`                  | 100 cent          | `1.00 USD`                     |
| `1.25 USD`                                  | `"125"`                  | 125 cent          | `1.25 USD`                     |
| `1234.5 USD`                                | `"123450"`               | 123450 cent       | `1234.50 USD`                  |
| `0.00 USD`                                  | `"0"`                    | 0 cent            | `0.00 USD`, đã thanh toán ngay |
| `1.001 USD`, `100.01 VND`, số âm hoặc `1e5` | FE báo lỗi trước khi gửi | Không tạo invoice | Không có invoice mới           |

**Kiểm chứng [AC-31](requirements.md#L202).** Cả hai giá trị tại ngưỡng đều phải lưu đúng `9223372036854775807` đơn vị nhỏ nhất. Đối chiếu giá trị đọc lại từ PostgreSQL, chuỗi API trả về và số tiền trên giao diện.

| Loại tiền | Tại ngưỡng, hiển thị chính xác | Vượt một đơn vị, từ chối tạo invoice |
| --------- | ------------------------------ | ------------------------------------ |
| VND       | `9223372036854775807.00 VND`   | `9223372036854775808 VND`            |
| USD       | `92233720368547758.07 USD`     | `92233720368547758.08 USD`           |

FE chỉ cho chọn VND và USD. Mô tả phải có nội dung, tối đa 255 ký tự. Khi invoice đã tạo, cả mô tả, tổng tiền và loại tiền đều cố định. Đề xuất so sánh nội dung tạo invoice theo mô tả, loại tiền và số đơn vị nhỏ nhất để `1.0 USD` và `1.00 USD` biểu diễn cùng giá trị.

## 5. Một link, nhiều lần thử, tối đa một lần ghi nhận paid

Trạng thái link chi phối quyền thao tác. Trạng thái attempt trả lời kết quả của từng lần thử. Key chỉ nhận diện lần gửi lại. Đề xuất dùng trạng thái invoice bên dưới làm trạng thái nghiệp vụ của link để tránh hai bản sao lệch nhau.

```mermaid
stateDiagram-v2
    [*] --> unpaid: Tổng tiền dương
    [*] --> paid: Tổng tiền bằng 0
    unpaid --> pending: Nhận thanh toán hợp lệ trước hạn
    unpaid --> cancelled: Merchant hủy trước
    unpaid --> expired: Đến hạn link
    pending --> paid: Thành công trước timeout
    pending --> unpaid: Thất bại hoặc timeout khi link còn hạn
    pending --> expired: Thất bại hoặc timeout khi link hết hạn
    paid --> [*]
    cancelled --> [*]
    expired --> [*]
```

Ba trạng thái cuối vẫn cho xem và sao chép link. Hủy lại invoice đã hủy trả cùng trạng thái. Hủy khi đang xử lý, đã thanh toán hoặc đã hết hạn bị từ chối với lý do phù hợp. Chỉ attempt hiện hành còn `pending` có quyền kết thúc lần xử lý này. Khi link hết hạn giữa chừng, invoice tiếp tục ở `pending`.

### Phân biệt gửi lại và thử lại

Cả tạo invoice và thanh toán đều bắt buộc có idempotency key từ FE. Nếu thiếu key, API từ chối yêu cầu và ghi audit kèm lý do. Không tạo invoice, attempt hay công việc Outbox cho yêu cầu bị từ chối này ([AC-18](requirements.md#L184), [AC-19](requirements.md#L185)).

| Ý định      | Phạm vi duy nhất                  | Nội dung đối chiếu                   | Khi gửi lại hợp lệ                                                                     |
| ----------- | --------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------- |
| Tạo invoice | Merchant và key tạo               | Mô tả, tiền tệ, số tiền chuẩn hóa    | Trả cùng invoice và link. Hai merchant độc lập có thể dùng cùng key.                   |
| Thanh toán  | Key thanh toán trên toàn hệ thống | Invoice, phương thức và kết quả mock | Trả đúng attempt và trạng thái hiện tại của lần đó, kể cả sau khi invoice đã thay đổi. |

FE tạo một key cho mỗi ý định. Với cả tạo invoice và thanh toán, khi mất phản hồi do rớt mạng, HTTP 5xx hoặc timeout, FE giữ nguyên key và payload ban đầu. FE chỉ gửi lại khi người dùng bấm **Thử gửi lại**. Key mới chỉ xuất hiện khi người dùng chủ động tạo invoice khác hoặc bắt đầu một lần thanh toán mới hợp lệ. Khi thử lại sau thất bại, kể cả đổi phương thức, luôn dùng key mới. Nếu mở lại trang thanh toán, chỉ đọc trạng thái, không tự gửi lại lệnh.

### Điều gì diễn ra trong một transaction?

1. Ngay khi backend nhận yêu cầu thanh toán, ghi nhận thời điểm tiếp nhận trước khi chờ khóa key hoặc invoice. Kiểm tra quyền, dữ liệu và key. Với một yêu cầu có key hợp lệ, dùng ràng buộc duy nhất theo phạm vi để giành quyền ghi lần đầu. Đề xuất chèn nếu chưa có, rồi khóa dòng key trong transaction. Chỉ khóa truy vấn một dòng chưa tồn tại sẽ không ngăn được hai lần tạo đồng thời. [PostgreSQL về xung đột khi chèn](https://www.postgresql.org/docs/current/sql-insert.html) · [Khóa dòng](https://www.postgresql.org/docs/current/explicit-locking.html)
2. Với key đã biết, so sánh nội dung trước khi xét điều kiện của **lần thanh toán mới**. Khác nội dung hoặc khác invoice với cùng key payment thì từ chối. Trùng nội dung thì chờ transaction gốc nếu còn mở rồi đọc lại kết quả đã commit. Nếu transaction gốc rollback, xét hạn link theo thời điểm nhận lần gửi lại. Trả đúng attempt A đã `failed` dù invoice đã `paid` nhờ B. Không trả dữ liệu của invoice khác khi báo xung đột.
3. Với ý định mới, tạo invoice và link hoặc khóa dòng invoice đích để xét quyền thanh toán. Khi cần khóa cả hai, luôn khóa invoice trước attempt. Nếu hủy và thanh toán tranh chấp, thao tác được ghi nhận trước quyết định trạng thái. Đề xuất hai ràng buộc duy nhất có điều kiện theo invoice, một cho attempt đang chờ và một cho attempt đã thành công.
4. Trong cùng transaction PostgreSQL, ghi attempt `pending`, lựa chọn mock, mã giao dịch ổn định, kết quả gắn key, audit và hai bản ghi Outbox ở mục 6. Nếu rollback, cả attempt và hai bản ghi đều không được tạo. Sau commit, API trả `pending`. Gửi lại cùng yêu cầu trả về attempt cũ và ghi thêm lịch sử retry. Invoice 0 chuyển thẳng sang `paid` và không phát sinh attempt hay bản ghi Outbox thanh toán.
5. Từ chối nghiệp vụ vẫn phải giữ sự kiện và lý do. Lưu kết quả từ chối của key mới đã bị chặn vì `pending` để gửi lại cùng key vẫn nhận kết quả từ chối. Với lỗi kỹ thuật làm rollback, không báo thành công. Khi mất phản hồi sau commit, key cũ giúp tìm đúng kết quả.

| Hai yêu cầu đến gần nhau                   | Kết quả quan sát được                                                                                                         |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| Cùng merchant, cùng key tạo, cùng nội dung | Cả hai nhận một invoice và một link sau khi hoàn tất. Hai key khác nhau thể hiện hai lần tạo độc lập.                         |
| Cùng key thanh toán, cùng nội dung         | Cùng attempt, cùng `pending` trong thời gian chờ. Nhiều lần gọi kỹ thuật tới mock provider vẫn chỉ tạo một lần charge.        |
| Khác key trên một invoice                  | B bị từ chối ngay khi A đang xử lý. Không xếp B chờ A thất bại. Nếu còn hạn, người trả phải chủ động bắt đầu lại với key mới. |
| Hủy và thanh toán                          | Hủy trước thì không có attempt. Thanh toán trước thì merchant không hủy được.                                                 |

### Bộ nhớ đệm cho link và quyết định gửi lại — đã chốt

**Hạ tầng.** CacheModule dùng một client Redis riêng với cùng cấu hình kết nối, DB 1 trong production và tiền tố ứng dụng. Các facade của invoice, link công khai và thanh toán giữ riêng ranh giới nghiệp vụ. Cache luôn bật. Client không xếp lệnh khi mất kết nối, không thử lại lệnh và giới hạn đọc ghi ở 50 ms. Kết nối lại diễn ra trong nền. Khi đọc lỗi, đi ngay tới PostgreSQL. Ghi cache sau commit được thực hiện không chờ kết quả. Log có cấu trúc chỉ ghi loại thao tác, thời gian, kết quả và lý do an toàn, không ghi token hoặc key gốc.

**Link công khai.** Băm SHA-256 token thô để tạo ba khóa theo thứ tự terminal, immutable, negative. Một MGET đọc cả ba khóa. Ưu tiên bản terminal hợp lệ, tiếp theo là immutable, sau cùng là negative. Nếu mục được ưu tiên bị sai cấu trúc, xóa mục đó theo khả năng và đọc đầy đủ từ PostgreSQL. Snapshot chỉ chấp nhận đúng các trường đã định nghĩa và giá trị hợp lệ. Bỏ qua các khóa ưu tiên thấp hơn khi đã có kết quả hợp lệ.

- Terminal giữ đúng sáu trường, chỉ nhận paid, cancelled hoặc expired và có TTL 7 ngày. Hit trả trực tiếp mà không truy cập PostgreSQL.
- Immutable giữ năm trường merchantName, description, amount, currency, expiresAt trong 7 ngày. Hit tìm ID theo token, gọi refresh để giữ cơ chế phục hồi hiện có, sau đó đọc riêng trạng thái theo ID và token. Khi trạng thái kết thúc, ghi terminal. Khi vẫn unpaid hoặc pending, không ghi lại immutable và không kéo dài TTL.
- Negative chỉ lưu token hợp lệ không có invoice trong 30 giây. Token sai định dạng được từ chối trước khi đọc cache. Nếu ID hoặc trạng thái không còn tồn tại, loại immutable rồi thực hiện đường đọc đầy đủ. Lỗi cơ sở dữ liệu không tạo negative.

**Gửi lại yêu cầu.** Snapshot 24 giờ chỉ chứa payloadHash, resultId và rejection. Kiểm tra cấu trúc và giá trị trước khi dùng. Invoice được phân phạm vi theo merchant và key; payment dùng key toàn hệ thống. Với payment, giữ mốc receivedAt và thực hiện bước tiếp nhận trước khi tra cache. Hit hợp lệ bỏ qua tra request_keys và khóa idempotency, đồng thời vẫn kiểm tra quyền, bản ghi đích và ghi audit. Khi ghi audit thất bại, trả 503. Payload khác trả 409, giữ nguyên snapshot. Nếu bản ghi đích không còn, loại snapshot và quay về xử lý PostgreSQL. Nếu kết quả vẫn thiếu sau đường xử lý chính, báo lỗi nhất quán dữ liệu.

Chỉ ghi kết quả đã commit, gồm kết quả được chấp nhận hoặc từ chối nghiệp vụ đã lưu. Replay trả trạng thái thực tế của invoice hoặc attempt. Lỗi kỹ thuật không được lưu. Timeout khi chờ phản hồi không xóa quyết định payment đã chấp nhận. Khi cache trượt hoặc hỏng, transaction và khóa hiện có trong PostgreSQL bảo vệ tính nhất quán.

**Dọn dữ liệu.** Xóa đúng các khóa cache của dữ liệu trong phạm vi trước khi xóa PostgreSQL và xác nhận kết quả. Không xóa dữ liệu nếu Redis không xác nhận được. Kiểm tra lại sau khi xóa để dọn các lần ghi đến muộn. Không dùng FLUSHDB hoặc FLUSHALL.

**Điều kiện phát hành.** ACL DRYRUN trên production đã từ chối MGET. Cần cấp quyền MGET cho đúng tài khoản và xác minh lại trước khi triển khai. Chưa thực hiện thay đổi trên VPS trong phạm vi công việc này.

## 6. Mock provider, hạn link và timeout

### Một lịch quét chung cho toàn hệ thống — đã chốt

BullMQ trên Redis kích hoạt **một recurring job**. Ngoài các bản ghi Outbox đến hạn, worker tìm attempt `pending` quá hạn, phản hồi muộn đã lưu cần phục hồi đối soát và invoice `unpaid` đã đến hạn thanh toán. Các bước quét bổ sung vẫn chạy khi không có công việc đến hạn trong luồng retry thông thường. Worker gọi trực tiếp business service trong process của mình. Đề xuất dùng chung một định danh lịch BullMQ trên mọi replica để khi khởi động lại hoặc thay đổi interval vẫn cập nhật đúng lịch. [BullMQ Job Schedulers](https://docs.bullmq.io/guide/job-schedulers/)

| Mốc                             | Mặc định                     | Phạm vi                                                              |
| ------------------------------- | ---------------------------- | -------------------------------------------------------------------- |
| Khoảng cách giữa các lượt quét  | 5 giây, cấu hình qua `.env`  | Toàn hệ thống. Đổi interval chỉ thay đổi nhịp quét.                  |
| Thời hạn giữ việc Outbox        | 15 giây, cấu hình qua `.env` | Từng lần nhận bản ghi. Worker không tự động gia hạn.                 |
| Delay mock                      | 5 giây, cấu hình qua `.env`  | Từng attempt. Xác định thời điểm sớm nhất có thể nhận phản hồi mock. |
| Timeout                         | 30 giây, cấu hình qua `.env` | Từng attempt. Thời điểm này giữ nguyên dù worker quét muộn.          |
| Số lần phục hồi phản hồi đã lưu | 3 lần, cấu hình qua `.env`   | Dùng chung cấu hình cho kết quả đúng hạn và đối soát muộn.           |
| Thời gian chờ phục hồi          | 60 giây, cấu hình qua `.env` | Chờ trước lần đầu và giữa các lần phục hồi.                          |

**Ví dụ.** Các lượt quét chạy ở giây 0, 5, 10. Attempt bắt đầu ở giây 1, đến hạn trả kết quả ở giây 6 và được xử lý ở giây 10. Người trả chờ khoảng 9 giây. Khi lịch chạy đều, thời gian chờ thêm do lệch nhịp có thể gần một interval. Nếu worker bận hoặc gặp sự cố, thời gian chờ có thể dài hơn.

```mermaid
sequenceDiagram
    participant A as NestJS API
    participant D as PostgreSQL
    participant Q as BullMQ trên Redis
    participant W as Worker nhận lượt quét
    participant S as Business service dùng chung
    participant P as Mock provider
    A->>D: Ghi nhận yêu cầu thanh toán và thời điểm đến trước khi chờ khóa
    Note over A,D: Thời điểm nhận dùng để xét hạn link. Thời gian chờ khóa chưa tính vào timeout.
    A->>D: Khi chấp nhận, ghi attempt, audit, MOCK_PROVIDER_RESULT và PAYMENT_TIMEOUT cùng transaction
    D-->>A: Commit pending
    Note over A,D: Delay và timeout tính từ khi tạo attempt thành công
    Note over Q,W: Một lịch chung. Lượt tiếp theo có thể bắt đầu trên replica khác khi lượt này chưa xong.
    loop Mỗi lượt quét, mặc định cách nhau 5 giây
        Q->>W: Giao lượt quét cho một replica
        W->>D: Khóa việc đến hạn hoặc hết quyền giữ bằng FOR UPDATE SKIP LOCKED
        Note over W,D: Tiếp quản ngay khi hết lockedUntil nếu còn retry, không chờ thêm backoff
        opt Dòng PROCESSING hết hạn và đã dùng hết retry
            W->>D: Ghi FAILED và lý do, loại khỏi lô xử lý
        end
        W->>D: Với từng dòng đủ điều kiện, ghi PROCESSING, claimId mới và lockedUntil
        W->>D: Tính một retry cho mỗi lần nhận lại, kể cả tiếp quản
        D-->>W: Commit và trả lô đã nhận
        loop Từng bản ghi trong lô
            W->>S: Gọi trực tiếp với attempt, thông tin tới hạn và claimId
            opt MOCK_PROVIDER_RESULT
                S->>D: Tìm phản hồi đã lưu của công việc này
                opt Chưa có phản hồi và còn quyền xử lý
                    S->>P: Dùng paymentAttemptId làm idempotency key và giữ nội dung gốc
                    P->>P: Charge một lần hoặc lấy kết quả đã lưu cho cùng key
                    S->>D: Đồng bộ bước tiếp nhận theo attempt trước khi mock chuyển phản hồi
                    P-->>S: Trả kết quả và mã giao dịch ổn định
                    S->>D: Lưu phản hồi, receivedAt gốc và receiptSequence do PostgreSQL cấp khi tiếp nhận
                    D-->>S: Commit phản hồi trước khi xử lý nghiệp vụ
                end
            end
            S->>D: Khóa invoice, attempt rồi Outbox, chờ transaction tiếp nhận nếu đang chạy
            S->>D: Kiểm tra quyền, đọc theo receivedAt tăng dần rồi receiptSequence tăng dần nếu trùng thời điểm
            alt Mất quyền hoặc công việc đã kết thúc
                S-->>W: Bỏ qua, không ghi kết quả hay retry
            else Xử lý được kết quả nghiệp vụ hoặc timeout
                opt Có phản hồi đúng hạn chưa áp dụng cho attempt hiện hành đang pending
                    opt Đang xử lý PAYMENT_TIMEOUT
                        S->>D: Thu hồi claimId của worker giữ MOCK_PROVIDER_RESULT dù lockedUntil chưa hết
                    end
                    S->>D: Áp dụng phản hồi hợp lệ đầu tiên, hoàn tất MOCK_PROVIDER_RESULT và đánh dấu PAYMENT_TIMEOUT là SKIPPED
                end
                S->>D: Phân loại các phản hồi còn lại theo cùng thứ tự để ghi lịch sử và đối soát
                S->>D: Ghi thay đổi nghiệp vụ, audit, đối soát nếu cần và Outbox trong cùng transaction
                D-->>S: Commit
                S-->>W: Đã xử lý phần việc đến hạn
            else Lỗi kỹ thuật đã rollback
                S-->>W: Báo lỗi của bản ghi đang xử lý
                W->>D: Nếu còn quyền, tính backoff theo tổng retry đã dùng hoặc ghi FAILED khi hết lượt
            end
        end
        W->>D: Tìm bổ sung các attempt pending đã quá hạn
        loop Từng attempt có dấu hiệu bị kẹt
            W->>S: Kiểm tra phục hồi theo mã attempt
            S->>D: Chờ transaction tiếp nhận, kiểm tra lại attempt, phản hồi đã commit và cả hai bản ghi Outbox
            alt Có phản hồi đúng hạn và cả hai bản ghi đều FAILED
                Note over W,S: Mặc định chờ 60 giây từ khi bản ghi thứ hai chuyển sang FAILED trước lần phục hồi đầu tiên
                opt Đã đến lượt phục hồi và còn lượt
                    S->>D: Áp dụng phản hồi đã lưu theo receivedAt gốc
                    alt Áp dụng được kết quả
                        S->>D: Ghi kết quả, audit, MOCK_PROVIDER_RESULT RECOVERED và PAYMENT_TIMEOUT SKIPPED trong cùng transaction
                    else Rollback
                        S->>D: Giữ cả hai FAILED, ghi lượt và lỗi, dừng tự động khi hết lượt
                    end
                end
            else PAYMENT_TIMEOUT đã FAILED và không có phản hồi đúng hạn
                S->>D: Ghi timeout, trạng thái invoice, RECOVERED và audit trong cùng transaction
            end
        end
        W->>D: Tìm MOCK_PROVIDER_RESULT đang FAILED đã đến lượt phục hồi và có phản hồi muộn chưa xử lý
        loop Từng bản ghi đủ điều kiện phục hồi đối soát
            W->>S: Kiểm tra dưới khóa quyền xử lý, số lượt còn lại, thời điểm và phản hồi đã lưu
            Note over W,S: Đối soát Late Success đến hạn ở giây 60, 120 và 180 kể từ khi MOCK_PROVIDER_RESULT chuyển sang FAILED
            alt Hoàn tất đối soát
                S->>D: Ghi đối soát nếu thiếu, audit và RECOVERED trong cùng transaction
            else Phục hồi thất bại
                S->>D: Giữ FAILED và lưu lỗi, dừng tự động khi hết lượt phục hồi
            end
        end
        W->>D: Tìm invoice unpaid đã đến hạn kể cả khi chưa có attempt
        loop Từng invoice cần kiểm tra
            W->>S: Kiểm tra hết hạn theo cùng quy tắc với API
            S->>D: Chờ các yêu cầu hợp lệ nhận trước hạn hoàn tất, không giữ khóa invoice khi chờ
            S->>D: Khóa invoice và kiểm tra lại trạng thái, hạn gốc và yêu cầu còn xử lý
            opt Vẫn unpaid và đủ điều kiện hết hạn
                S->>D: Chuyển sang expired và ghi một sự kiện hết hạn trong cùng transaction
            end
        end
        W-->>Q: Hoàn tất lượt quét
    end
```

### Idempotency tại mock provider — đã chốt

API dùng key từ FE để nhận diện yêu cầu thanh toán. Worker dùng **`paymentAttemptId` làm idempotency key của mock provider**, giữ nguyên khi retry hoặc đổi worker. Khi người trả chủ động thử lại sau thất bại trên link còn hạn, FE tạo key mới và backend tạo attempt mới với `paymentAttemptId` riêng.

Theo [AC-20](requirements.md#L186), nếu worker A dừng sau khi provider đã charge nhưng trước khi backend lưu phản hồi, worker B gọi lại với cùng `paymentAttemptId` và nội dung gốc. Provider trả kết quả và mã giao dịch cũ. Hai lần gọi kỹ thuật chỉ tạo một lần charge. Nếu backend đã lưu phản hồi, B dùng lại bản ghi đó.

### Lưu phản hồi trước khi xử lý nghiệp vụ — đã chốt

1. **Tiếp nhận.** Khi backend thực sự nhận phản hồi mock, lấy `receivedAt` trước khi chờ khóa. Trong transaction tiếp nhận riêng, PostgreSQL cấp số thứ tự tăng dần `receiptSequence` và lưu cùng mã attempt, mã giao dịch, kết quả và `receivedAt`. Chỉ chuyển sang xử lý nghiệp vụ sau khi transaction này commit. Lựa chọn **Charge Success** hoặc **Charge Fail** lúc tạo attempt chỉ là cấu hình mô phỏng.
2. **Áp dụng.** Trong transaction nghiệp vụ, kiểm tra lại quyền xử lý và trạng thái dưới khóa. Dùng `receivedAt` gốc để xét hạn theo mục 7. Nếu transaction này rollback, phản hồi đã lưu vẫn còn. Chỉ đánh dấu phản hồi đã xử lý cùng transaction với thay đổi nghiệp vụ, audit, đối soát và cập nhật Outbox.
3. **Tiếp quản.** Worker B đọc lại phản hồi của chính công việc đã nhận. Nếu đã có phản hồi, B dùng lại kết quả và thời điểm đó, giữ nguyên mã giao dịch. Đọc lại để hoàn tất xử lý không phải một lần provider trả lời mới. Nếu đã xử lý xong, B bỏ qua.
4. **Ưu tiên phản hồi đã lưu.** API và worker kiểm tra phản hồi đã lưu trước khi kết luận timeout. Thời điểm `receivedAt` quyết định phản hồi có đúng hạn hay không. Trước khi áp dụng kết quả, kiểm tra xem attempt có đang chờ xử lý thủ công hay không.

#### Timeout phải chờ transaction tiếp nhận — đã chốt

Khi đến hạn mà transaction tiếp nhận của cùng attempt còn đang chạy, **worker phải chờ transaction đó commit hoặc rollback**. API và lượt quét phục hồi cũng tuân thủ quy tắc này trước khi kết luận timeout. Trong lúc chờ, attempt vẫn `pending`, người trả chưa được tạo attempt khác. Việc chờ không kéo dài hạn nhận phản hồi.

Sau khi chờ, kiểm tra lại attempt hiện hành, quyền xử lý và các phản hồi đã commit. Nếu bên khác đã hoàn tất, dùng kết quả đã ghi. Nếu chỉ hết thời gian chờ khóa hoặc mất kết nối, chưa thể kết luận transaction tiếp nhận đã rollback.

| Tình huống kiểm chứng với timeout 30 giây                                                           | Kết quả mong đợi                                                                                                |
| --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Nhận thành công ở giây 29.999, tác vụ timeout đến ở giây 30, transaction tiếp nhận commit ở giây 35 | Dùng `receivedAt` ban đầu. Invoice chuyển sang `paid` một lần, timeout là `SKIPPED`, không có `Late Success`.   |
| Cùng tình huống nhưng transaction tiếp nhận rollback, không có phản hồi hợp lệ khác                 | Ghi timeout theo hạn gốc. Attempt `failed`, invoice về `unpaid` nếu link còn hạn hoặc `expired` nếu đã hết hạn. |
| Transaction tiếp nhận rollback nhưng đã có phản hồi hợp lệ khác trước hạn                           | Áp dụng phản hồi hợp lệ theo kết quả đã lưu. Không kết luận timeout chỉ vì một lần ghi bị rollback.             |
| Phản hồi thành công đầu tiên đến đúng giây 30 hoặc muộn hơn                                         | Ghi timeout và phân loại `Late Success`, kể cả khi worker phải chờ transaction tiếp nhận.                       |

**Đề xuất đồng bộ cho mock trong ứng dụng.** Khi đã đến lượt trả kết quả, transaction tiếp nhận giữ khóa trên dòng attempt có sẵn trước khi mock chuyển phản hồi cho backend. Ghi `receivedAt` ngay lúc nhận, trước mọi chờ đợi tiếp theo. Transaction này chỉ lưu phản hồi rồi kết thúc, không giữ khóa trong thời gian delay và không quay lại lấy khóa invoice. Transaction nghiệp vụ vẫn khóa invoice rồi attempt và Outbox. Sau khi lấy được khóa, đọc phản hồi bằng truy vấn mới ở `READ COMMITTED`. Chỉ dùng `SKIP LOCKED` khi lấy lô Outbox. [PostgreSQL về khóa dòng](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS) · [PostgreSQL về Read Committed](https://www.postgresql.org/docs/current/transaction-iso.html#XACT-READ-COMMITTED)

#### API và tác vụ timeout áp dụng phản hồi đúng hạn — đã chốt

Khi người trả kiểm tra trạng thái trên link hoặc merchant xem invoice, API xác minh link hoặc quyền sở hữu rồi gọi business service ngay trong tiến trình API. Thao tác làm mới không tạo attempt, không gọi mock provider và không lấy lựa chọn **Charge Success** hay **Charge Fail** làm bằng chứng thanh toán.

Business service khóa invoice, attempt rồi hai bản ghi Outbox theo thứ tự cố định. Dưới khóa, service kiểm tra attempt hiện hành còn `pending` và đọc lại trạng thái Outbox cùng số lượt phục hồi đã dùng. Nếu bên gọi là worker xử lý `PAYMENT_TIMEOUT`, service kiểm tra thêm quyền xử lý của worker đối với bản ghi này.

- **Chờ xử lý thủ công ([AC-12](requirements.md#L173)).** Nếu cả hai bản ghi đều `FAILED` và lần phục hồi cuối cùng đã thất bại, API chỉ trả trạng thái `pending`. Dừng tại đây, kể cả khi đã lưu phản hồi thành công đúng hạn. Giữ nguyên phản hồi, cả hai bản ghi và số lượt phục hồi. Không ghi timeout.
- **Các trường hợp khác.** API áp dụng ngay phản hồi hợp lệ đầu tiên đúng hạn theo `(receivedAt, receiptSequence)` như mục 7, kể cả trước khi attempt chạm timeout và khi worker A vẫn giữ `MOCK_PROVIDER_RESULT`. Nếu chưa có phản hồi và attempt chưa chạm hạn, API trả `pending`.

Trong **một transaction**, service áp dụng kết quả, đánh dấu phản hồi đã xử lý, hoàn tất `MOCK_PROVIDER_RESULT`, vô hiệu hóa `claimId` của A, chuyển `PAYMENT_TIMEOUT` sang `SKIPPED` và ghi audit. Thành công đưa invoice sang `paid`. Thất bại được ghi nhận là lỗi thanh toán của attempt, invoice về `unpaid` nếu link còn hạn hoặc `expired` nếu hết hạn. Không gọi lại mock provider hay cấp thêm lượt retry cho bản ghi phản hồi.

**Làm mới trước timeout.** Với timeout 30 giây, worker A lưu phản hồi thành công ở giây 5 rồi dừng trước khi cập nhật invoice. Người trả làm mới ở giây 7. API áp dụng kết quả, hoàn tất hai bản ghi Outbox theo quy tắc trên và trả `paid` ngay trong lần gọi đó sau khi commit. Lần làm mới tiếp theo chỉ đọc trạng thái đã lưu. Nếu đến giây 7 worker chưa lưu được phản hồi, cùng thao tác làm mới trả `pending` dù đã qua mốc delay mock 5 giây.

**Làm mới khi đã chạm timeout.** A lưu phản hồi thành công ở giây 29 rồi dừng. Attempt có hạn 30 giây, còn quyền xử lý ban đầu của A có hạn đến giây 44.

- **Tác vụ timeout chạy trước.** Ở giây 30, worker áp dụng phản hồi và chuyển invoice sang `paid`. Khi người trả làm mới ở giây 31, API đọc trạng thái đã lưu.
- **API xử lý trước.** Ở giây 31, người trả làm mới khi tác vụ timeout chưa chạy. API áp dụng phản hồi, hoàn tất Outbox và trả `paid` ngay trong lần gọi đó sau khi commit. Tác vụ timeout chạy sau thấy `SKIPPED` và dừng.
- **Các bên xử lý đồng thời.** Cho API, worker A và tác vụ timeout cùng xử lý. Bên lấy khóa sau đọc lại trạng thái đã commit. API trả trạng thái hiện tại, các worker bỏ qua việc đã hoàn tất. Chỉ có một lần chuyển sang `paid`, một sự kiện ghi nhận chuyển trạng thái và không có `Late Success`. Nếu API hoặc tác vụ timeout hoàn tất trước, A không thể ghi kết quả hay lên lịch retry bằng `claimId` cũ, kể cả trước giây 44.

**Rollback và ranh giới timeout.** Nếu transaction nghiệp vụ rollback, việc thu hồi quyền cũng rollback, phản hồi vẫn được lưu và A chỉ được tiếp tục khi còn quyền. API chỉ trả `paid` sau khi xác nhận trạng thái đã commit. Nếu `receivedAt` đúng giây 30 với timeout 30 giây, attempt đã timeout và phản hồi thành công được ghi nhận là `Late Success`.

**Giới hạn.** Nếu A dừng trước khi transaction tiếp nhận commit, PostgreSQL chưa có bằng chứng để B khôi phục thời điểm nhận. Khi chưa rõ commit đã thành công hay chưa, B phải tra cứu phản hồi đã lưu trước khi xử lý tiếp.

### Hai bản ghi Outbox độc lập cho mỗi attempt — đã chốt

Worker dùng **một recurring job chung** để đọc cả hai loại bản ghi. Mỗi bản ghi có thể được xử lý, thử lại và truy vết riêng. Đề xuất ràng buộc duy nhất theo cặp mã attempt và loại công việc để tránh tạo bản ghi trùng khi retry.

| Loại bản ghi           | Mốc đến hạn tính từ khi tạo attempt thành công | Trách nhiệm                                                                                             |
| ---------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `MOCK_PROVIDER_RESULT` | Sau delay mock, mặc định 5 giây                | Chuyển kết quả đã chọn và mã giao dịch đã lưu vào business service, kể cả khi attempt đã timeout.       |
| `PAYMENT_TIMEOUT`      | Sau thời hạn chờ, mặc định 30 giây             | Chỉ chuyển attempt còn `pending` đã chạm hạn sang `failed`. Giữ nguyên kết quả của attempt đã kết thúc. |

- **Nhận kết quả trước hạn.** Khi áp dụng phản hồi có `receivedAt` trước hạn của attempt đang `pending`, đánh dấu `PAYMENT_TIMEOUT` của chính attempt đó là `SKIPPED` trong cùng transaction cập nhật attempt, invoice, hoàn tất `MOCK_PROVIDER_RESULT` và ghi audit. Sau commit, các lượt quét sau bỏ qua bản ghi `SKIPPED`. Nếu transaction nghiệp vụ rollback, phản hồi đã lưu vẫn chờ xử lý và dấu `SKIPPED` chưa có hiệu lực.
- **Cả hai bản ghi đến hạn trong cùng lượt.** So sánh thời điểm business service thực sự nhận kết quả với hạn của attempt. Nếu đúng hoặc sau hạn, ghi nhận timeout trước rồi phân loại phản hồi theo mục 7, bất kể thứ tự đọc hai bản ghi.
- **Timeout trước khi đến mốc trả mock.** Hoàn tất riêng `PAYMENT_TIMEOUT`. Giữ `MOCK_PROVIDER_RESULT` ở trạng thái chờ để tiếp nhận kết quả muộn và đối soát nếu cần.

### Một worker mỗi lượt, các lượt được phép chạy đồng thời — đã chốt

Ví dụ, A bắt đầu lượt 1 ở giây 0 và cần 8 giây để xử lý. Ở giây 5, B có thể bắt đầu lượt 2. Từ giây 5 đến giây 8, mỗi worker xử lý các lô của lượt mình nhận. Cả hai dùng **PostgreSQL `FOR UPDATE SKIP LOCKED`** để lấy việc đến hạn, kể cả retry. Khi A đang khóa một dòng Outbox, B bỏ qua dòng đó và tiếp tục lấy các dòng khác. [PostgreSQL về SKIP LOCKED](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE)

#### Quyền xử lý từng bản ghi Outbox — đã chốt

1. **Nhận việc.** Trong transaction lấy lô, worker A khóa các dòng đủ điều kiện, chuyển từng dòng sang `PROCESSING`, cấp `claimId` mới cho lần nhận và ghi `lockedUntil`. Sau commit, PostgreSQL giải phóng [khóa dòng](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS). Các lượt khác vẫn bỏ qua dòng `PROCESSING` còn hạn.
2. **Tiếp quản.** Ngay khi thời điểm hiện tại bằng hoặc vượt `lockedUntil`, A mất quyền ghi, kể cả khi chưa có worker khác nhận lại. Tại lượt quét đầu tiên khóa được dòng `PROCESSING` đã hết hạn, B kiểm tra ngân sách retry. Nếu còn lượt, B **tiếp quản ngay, không chờ thêm exponential backoff**. Trong cùng transaction, B dùng một lượt retry, thay `claimId` và đặt `lockedUntil` mới. B tiếp tục công việc trên đúng bản ghi, attempt và mã giao dịch cũ.
3. **Ghi kết quả.** Trong transaction xử lý, kiểm tra dưới khóa rằng bản ghi vẫn là `PROCESSING`, `claimId` khớp với lần nhận và thời điểm kiểm tra còn trước `lockedUntil`. Nếu thiếu bất kỳ điều kiện nào, bỏ qua toàn bộ thay đổi của lần xử lý đó, kể cả cập nhật invoice, attempt, audit nghiệp vụ, đối soát và retry.

**Ví dụ tiếp quản.** A nhận một bản ghi ở giây 0 rồi dừng. Với cấu hình mặc định, `lockedUntil` rơi vào giây 15, tương đương 3 chu kỳ quét. Các lượt ở giây 5 và 10 bỏ qua bản ghi này. Nếu B khóa được dòng đúng giây 15, B dùng lượt retry đầu tiên ngay ở giây 15 và giữ quyền đến giây 30. Nếu lượt quét đó chạy trễ đến giây 17, B nhận việc ngay ở giây 17 và giữ quyền đến giây 32.

Thời hạn giữ việc tính từ lúc nhận bản ghi và độc lập với nhịp quét. Việc tiếp quản giữ nguyên hạn thanh toán của attempt và quy tắc tiếp nhận kết quả ở mục 7.

**Hai bản ghi cùng attempt.** Hai bản ghi có thể đến hạn trong cùng lượt hoặc ở hai lượt khác nhau. Sau khi kết thúc transaction lấy lô, business service khóa invoice, rồi attempt, rồi các bản ghi Outbox liên quan theo thứ tự cố định. Kiểm tra lại trạng thái và quyền xử lý trước khi ghi. Nếu phản hồi đúng hạn đã chuyển `PAYMENT_TIMEOUT` sang `SKIPPED`, worker bỏ qua việc timeout dù đã đọc bản ghi vào lô. Ghi kết quả, audit, đối soát và trạng thái xử lý trong cùng transaction. Đọc lại việc đã hoàn tất không tạo thêm phản hồi mock.

**Kiểm chứng dự kiến.** Kéo dài lượt của A qua mốc 5 giây để B nhận lượt kế tiếp. B lấy được dòng khác trong khi A giữ khóa và bỏ qua dòng đã commit còn hạn. Đúng `lockedUntil`, thử cho A ghi kết quả trước khi B nhận lại và xác nhận bị chặn. Sau khi B tiếp quản, thử cho A ghi cả kết quả lẫn lịch retry bằng `claimId` cũ. Chỉ B được hoàn tất công việc và mỗi thay đổi nghiệp vụ chỉ được ghi một lần.

### Ví dụ theo thời hạn

**Ví dụ kết quả đến trước hạn.** A nhận thất bại ở giây 5. Sau commit, A là `failed` và `PAYMENT_TIMEOUT` của A là `SKIPPED`. Nếu link còn hạn, người trả có thể bắt đầu B. Đến giây 30, bản ghi timeout của A không ảnh hưởng đến B. Nếu A nhận thành công ở giây 5 thì timeout của A cũng là `SKIPPED` và invoice là `paid`.

**Ví dụ timeout trước khi có kết quả.** Attempt bắt đầu ở giây 0, timeout 30 giây, delay mock 40 giây và quét mỗi 5 giây. Giả sử các lượt quét chạy đúng nhịp:

| Lượt quét | Kết quả nghiệp vụ                                                                                    | Công việc còn chờ trong Outbox                    |
| --------- | ---------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Giây 30   | Attempt `failed`. Invoice về `unpaid` nếu link còn hạn, hoặc `expired` nếu đã hết hạn.               | Chỉ còn `MOCK_PROVIDER_RESULT` đến hạn ở giây 40. |
| Giây 40   | Nhận thành công muộn, ghi lịch sử và một mục `Late Success`. Giữ nguyên invoice và mọi attempt khác. | Đã xử lý cả timeout và phản hồi mock.             |
| Giây 45   | Lượt quét tiếp theo không phát sinh thêm charge hoặc mục đối soát.                                   | Không còn việc cho attempt này.                   |

Nếu Redis gián đoạn, các việc đã commit vẫn nằm trong PostgreSQL. Khi khôi phục lịch chung, worker quét bù theo mốc gốc, kể cả các phản hồi đến hạn sau khi attempt đã kết thúc.

### Retry lỗi kỹ thuật của Outbox — đã chốt

Mỗi bản ghi Outbox có ngân sách riêng, mặc định **1 lần nhận đầu tiên và tối đa 3 lần retry**. Retry sau lỗi kỹ thuật và tiếp quản sau khi `lockedUntil` hết hạn cùng dùng ngân sách này. Đổi worker hoặc `claimId` vẫn giữ nguyên số lượt đã dùng.

- **Cách tính.** Mỗi lần nhận lại thành công tính đúng một retry trong transaction cấp `claimId` mới. Quét lại, lên lịch retry hoặc rollback transaction nhận việc đều không tiêu tốn lượt.
- **Hết lượt.** Nếu worker dừng trong lần retry cuối, worker phát hiện bản ghi `PROCESSING` hết hạn sẽ khóa và kiểm tra lại dòng, chuyển sang `FAILED` và lưu lý do. Không cấp thêm `claimId`. Quy tắc phục hồi `PAYMENT_TIMEOUT` ở phần sau vẫn áp dụng.
- **Ví dụ.** Sau lần đầu gặp lỗi, worker nhận retry 1 rồi dừng. Hai lần tiếp quản tiếp theo lần lượt là retry 2 và 3. Nếu quyền giữ việc của lần thứ ba cũng hết hạn khi bản ghi vẫn đang `PROCESSING`, lượt quét phát hiện tình trạng này chỉ ghi `FAILED`. Tổng cộng có 4 lần nhận việc.

**Backoff chỉ áp dụng khi worker ghi nhận lỗi kỹ thuật và còn lượt thử lại.** Thời gian chờ trước lượt kế tiếp bằng `thời gian chờ ban đầu × 2^n`, với `n` là **tổng số retry đã dùng trên bản ghi, kể cả các lần tiếp quản**. Lần nhận đầu tiên có `n = 0`. Thời gian chờ ban đầu mặc định là **5 giây**. Số lần retry và thời gian chờ ban đầu cấu hình qua `.env`.

**Ví dụ kết hợp tiếp quản và lỗi kỹ thuật.** A nhận việc ở giây 0 rồi dừng. B tiếp quản ngay ở giây 15, dùng retry 1. Nếu B ghi nhận lỗi kỹ thuật ngay lúc đó, thời gian chờ là `5 × 2^1 = 10` giây. Retry 2 sớm nhất ở giây 25. Nếu retry 2 cũng gặp lỗi kỹ thuật ngay ở giây 25, retry 3 sớm nhất ở giây 45. Các mốc này tính từ lúc A nhận việc, độc lập với hạn của attempt.

Nếu cả ba lần retry đều do lỗi kỹ thuật liên tiếp, các khoảng chờ mặc định lần lượt là **5, 10 và 20 giây** tính từ lần ghi nhận lỗi ngay trước đó. Worker lấy lại bản ghi ở lượt quét chung đầu tiên đủ thời gian chờ. Retry kỹ thuật dùng lại đúng bản ghi, attempt và mã giao dịch, giữ nguyên hạn thanh toán và timeout. Nếu lần retry cuối vẫn gặp lỗi kỹ thuật, worker đánh dấu bản ghi `FAILED`, dừng tự động thử lại và giữ thông tin phục vụ điều tra. Các bản ghi khác tiếp tục theo lịch riêng.

**Ví dụ với `MOCK_PROVIDER_RESULT`.** Attempt bắt đầu ở giây 0. Giả sử các lượt quét chạy đúng nhịp 5 giây, lỗi được ghi nhận ngay và business service chưa nhận được phản hồi nào trước lần retry cuối.

| Mốc     | Sự kiện                                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Giây 5  | Lần xử lý đầu gặp lỗi kỹ thuật. Chờ 5 giây.                                                                                                                        |
| Giây 10 | Retry 1 gặp lỗi. Chờ 10 giây.                                                                                                                                      |
| Giây 20 | Retry 2 gặp lỗi. Chờ 20 giây.                                                                                                                                      |
| Giây 30 | `PAYMENT_TIMEOUT` kết thúc attempt với trạng thái `failed`. Bản ghi phản hồi mock vẫn chờ retry.                                                                   |
| Giây 40 | Retry 3 đưa kết quả thành công đến business service lần đầu. Ghi lịch sử và một mục `Late Success` để đối soát. Giữ nguyên invoice, attempt cũ và mọi attempt mới. |

Nếu backend đã nhận thành công trước hạn và chỉ hoàn tất ghi DB sau hạn, thời điểm nhận ban đầu vẫn quyết định kết quả theo AC-33.

- **Sau rollback xử lý nghiệp vụ**, kiểm tra lại quyền xử lý trong transaction riêng. Chỉ worker còn quyền mới được ghi lỗi và chuyển bản ghi từ `PROCESSING` sang chờ retry hoặc `FAILED`. Giữ nguyên số lượt đã tính khi nhận việc. Nếu chưa rõ lần trước đã commit chưa, kiểm tra kết quả đã lưu để tránh xử lý lại việc đã hoàn tất hoặc `SKIPPED`.
- **Khi cần điều tra**, lưu mã attempt, loại công việc, số lần thử, thời điểm và lý do lỗi đã loại dữ liệu nhạy cảm. Không dùng trạng thái `FAILED` của Outbox để tự động kết luận attempt thất bại.
- **Khi mock trả `Charge Fail`**, worker đã nhận được kết quả nghiệp vụ. Nếu ghi nhận thành công trước hạn, attempt là `failed`, timeout là `SKIPPED` và worker không chạy retry kỹ thuật cho kết quả này.

### Phục hồi attempt bị kẹt ở `pending` — đã chốt

Attempt có thể còn `pending` sau hạn khi tác vụ timeout chưa chạy hoặc khi `PAYMENT_TIMEOUT` đã hết retry và chuyển sang `FAILED`. Hai đường phục hồi dùng chung quy tắc nghiệp vụ:

- **Khi có yêu cầu truy cập invoice**, API kiểm tra attempt hiện tại sau khi xác minh quyền truy cập. Nếu đang chờ xử lý thủ công, API chỉ trả `pending`. Nếu chưa hết lượt phục hồi, áp dụng phản hồi đúng hạn đã lưu theo quy tắc trên. Chỉ khi attempt đã chạm hạn và không có phản hồi đúng hạn mới xét phục hồi timeout.
- **Trong cùng lượt quét BullMQ**, worker tìm thêm các attempt còn `pending` đã chạm hạn, độc lập với danh sách Outbox đến hạn. Cách này cho phép phục hồi cả khi không ai mở lại invoice.

Cả hai đường đều dùng hạn gốc của attempt. Việc phục hồi không cấp thêm lượt retry cho bản ghi Outbox đã hết lượt. Business service khóa invoice rồi attempt và kiểm tra lại mã attempt hiện hành, trạng thái, hạn chờ và thời điểm nhận kết quả. Kết quả đã nhận hợp lệ trước hạn vẫn được tôn trọng dù ghi DB muộn.

Nếu attempt hiện hành thực sự đã timeout, ghi `failed` và lý do timeout, đưa invoice về `unpaid` nếu link còn hạn hoặc `expired` nếu link hết hạn. Ghi thay đổi và sự kiện audit trong cùng transaction. Nếu đường còn lại đã xử lý xong hoặc invoice đã có attempt khác, giữ nguyên kết quả hiện tại. Phản hồi mock đến muộn vẫn tuân theo mục 7.

**Ví dụ kiểm chứng.** Khi API và worker cùng phát hiện A bị kẹt sau khi `PAYMENT_TIMEOUT` hết retry, chỉ một transaction ghi nhận chuyển trạng thái do timeout. Nếu người trả đã bắt đầu B trước lúc đường còn lại lấy được khóa, đường đó không được kết thúc B. Kiểm tra thêm hai trường hợp chỉ API hoạt động và chỉ worker hoạt động.

#### Trạng thái Outbox sau phục hồi timeout

Khi API hoặc worker phục hồi timeout thành công, **chỉ bản ghi `PAYMENT_TIMEOUT` đang `FAILED` của attempt đó chuyển sang `RECOVERED`**. Ghi chuyển trạng thái này cùng transaction với kết quả timeout, trạng thái invoice và sự kiện phục hồi. Nếu transaction rollback, bản ghi vẫn là `FAILED`.

Giữ nguyên thông tin lỗi, số lần thử và lịch sử từng lần retry để truy vết. Ghi thêm thời điểm và nguồn phục hồi (API hoặc worker). Nếu cả hai cùng phát hiện lỗi, chỉ bên hoàn tất chuyển trạng thái mới ghi sự kiện phục hồi. Các lượt quét tiếp theo bỏ qua bản ghi `RECOVERED`.

Ví dụ, nếu link còn hạn, sau khi phục hồi thành công thì Outbox `PAYMENT_TIMEOUT` là `RECOVERED`, attempt là `failed` do timeout và invoice là `unpaid`. Bản ghi `MOCK_PROVIDER_RESULT` giữ trạng thái riêng. Thành công đến muộn vẫn được xử lý theo mục 7.

### Phục hồi phản hồi đã lưu khi Outbox hết retry

**Quy tắc chung cho worker.** Recurring job hiện tại dùng cùng cấu hình cho hai trường hợp dưới đây. Mỗi bản ghi `MOCK_PROVIDER_RESULT` có tối đa **3 lần phục hồi tự động, cách nhau 60 giây** theo mặc định. Số lượt này độc lập với retry kỹ thuật. Trước mỗi lần xử lý, worker kiểm tra trạng thái, quyền xử lý, thời điểm và số lượt còn lại dưới khóa. Hai lượt quét chồng nhau chỉ được xử lý một lần cho cùng lượt phục hồi. Worker chỉ dùng phản hồi đã lưu, không gọi lại mock provider hay tạo attempt mới.

#### Phản hồi đúng hạn khi cả hai bản ghi đều `FAILED`

Trong lượt quét bổ sung các attempt `pending`, nếu đã lưu phản hồi hợp lệ trước hạn và cả hai bản ghi đều `FAILED`, worker xét lịch phục hồi thay vì ghi timeout. Không cần người dùng mở lại link. Hai bản ghi cùng phục vụ một lần áp dụng kết quả nên không nhân đôi số lượt.

**Mốc bắt đầu.** Lấy thời điểm muộn hơn trong hai thời điểm `MOCK_PROVIDER_RESULT` và `PAYMENT_TIMEOUT` chuyển sang `FAILED`. Worker chờ đủ khoảng cấu hình kể từ mốc này rồi thực hiện lần phục hồi đầu tiên ở lượt quét đầu tiên đủ điều kiện. Các lượt quét trước đó không tiêu tốn lượt phục hồi.

- **Thành công.** Áp dụng phản hồi hợp lệ đầu tiên theo `(receivedAt, receiptSequence)` và hạn gốc. Ghi kết quả attempt, trạng thái invoice, audit, dấu đã xử lý phản hồi, `MOCK_PROVIDER_RESULT` thành `RECOVERED` và `PAYMENT_TIMEOUT` thành `SKIPPED` trong cùng transaction. Giữ lịch sử lỗi và retry. Kết quả thành công đúng hạn đưa invoice sang `paid` dù lúc phục hồi đã quá timeout.
- **Thất bại.** Sau rollback, giữ cả hai bản ghi `FAILED`, ghi nhận lượt phục hồi và lý do lỗi. Attempt và invoice vẫn `pending`. Hết lượt thì dừng phục hồi tự động và chờ xử lý thủ công. Các lượt quét sau không được chuyển attempt sang timeout hoặc cấp lại lượt.

**Kiểm chứng dự kiến.** Tính từ lúc tạo attempt, backend lưu phản hồi thành công ở giây 5, trước timeout 30 giây. Không ai truy cập invoice. `MOCK_PROVIDER_RESULT` chuyển sang `FAILED` ở giây 40 và `PAYMENT_TIMEOUT` ở giây 70. Với lịch quét 5 giây đúng nhịp và cấu hình mặc định, worker chưa phục hồi ở giây 100 hay 125. Lần đầu đến hạn ở **giây 130** (70 + 60). Đảo thứ tự hai bản ghi vẫn cho cùng kết quả.

Nếu lần đầu thất bại và lần thứ hai thành công ở giây 190, chỉ ghi `paid` một lần, không có `Late Success` và bỏ qua lượt thứ ba. Nếu cả ba lần đều lỗi, kiểm tra ở giây 255 rằng lần cuối là giây 250, cả hai bản ghi vẫn `FAILED` và số lần charge không đổi.

**Kiểm chứng khi hết lượt.** Sau lần phục hồi cuối thất bại, cho người trả mở lại link và merchant bấm **Làm mới** nhiều lần, kể cả lúc worker quét. Cả hai vẫn thấy `pending`. Kiểm tra hai bản ghi vẫn `FAILED`, số lượt phục hồi không tăng, phản hồi đúng hạn vẫn chờ xử lý và không phát sinh timeout, lần charge hay attempt mới.

#### Phục hồi đối soát cho Late Success — đã chốt

Khi `MOCK_PROVIDER_RESULT` đã hết retry và chuyển sang `FAILED`, phản hồi thành công muộn có thể đã được lưu nhưng chưa được ghi nhận vào danh sách đối soát. Recurring job hiện tại tìm các bản ghi này kể cả khi attempt đã kết thúc, invoice đã được thanh toán bởi attempt khác hoặc không ai mở lại link.

- **Khi thành công.** Áp dụng quy tắc phân loại ở mục 7 theo `(receivedAt, receiptSequence)`. Trong cùng transaction, ghi mục đối soát còn thiếu, đánh dấu phản hồi đã xử lý, ghi audit và chuyển `MOCK_PROVIDER_RESULT` từ `FAILED` sang `RECOVERED`. Giữ nguyên invoice, các attempt, `PAYMENT_TIMEOUT` và lịch sử lỗi. Nếu lần trước đã commit, đọc lại kết quả và bỏ qua phần đã hoàn tất.
- **Khi thất bại.** Rollback phần ghi đối soát, giữ `FAILED` và lưu số lượt phục hồi đã dùng cùng thời điểm và lý do lỗi. Nếu còn lượt, worker thử tiếp ở lượt quét đầu tiên đủ thời gian chờ. Khi hết lượt, các lần quét sau bỏ qua bản ghi để chờ xử lý thủ công. Merchant vẫn chỉ được xem danh sách đối soát.

**Mốc tính thời gian.** Giây 0 là lúc bản ghi `MOCK_PROVIDER_RESULT` chuyển sang `FAILED` sau khi hết retry kỹ thuật. Lần phục hồi đầu tiên phải chờ đủ một khoảng cấu hình kể từ mốc đó. Với cấu hình mặc định, ba lần phục hồi đến hạn lần lượt ở giây **60, 120 và 180**. Worker thực hiện ở lượt quét đầu tiên đủ điều kiện.

| Thời gian từ khi chuyển sang `FAILED` | Kết quả kiểm tra với lịch quét 5 giây chạy đúng nhịp                                         |
| ------------------------------------- | -------------------------------------------------------------------------------------------- |
| Giây 0 đến 55                         | Chưa phục hồi. Các lượt quét không tiêu tốn lượt phục hồi.                                   |
| Giây 60                               | Thực hiện lần 1. Nếu thành công, chuyển sang `RECOVERED` và dừng.                            |
| Giây 120                              | Thực hiện lần 2 nếu lần 1 thất bại. Dừng ngay khi thành công.                                |
| Giây 180                              | Thực hiện lần 3 nếu hai lần trước đều thất bại. Nếu vẫn lỗi, giữ `FAILED` để xử lý thủ công. |
| Giây 185 trở đi                       | Không có lần phục hồi tự động thứ 4, kể cả khi bản ghi vẫn là `FAILED`.                      |

**Kiểm chứng dự kiến.** A timeout, B thanh toán thành công, sau đó phản hồi thành công muộn của A với mã X đã được lưu nhưng ghi đối soát thất bại đến hết retry. Cho hai worker cùng phát hiện lỗi. Nếu phục hồi thành công, chỉ có một mục `Late Success` cho X, A vẫn `failed` và invoice vẫn `paid` nhờ B. Nếu mọi lượt phục hồi đều thất bại, kiểm tra bản ghi vẫn `FAILED` và số lượt không tăng ở các lần quét tiếp theo.

### Hết hạn invoice `unpaid` — đã chốt

- **Khi có truy cập.** Sau khi xác minh link công khai hoặc quyền của merchant, API kiểm tra hạn trước khi trả trạng thái hoặc xét thao tác trên invoice. Khi nhận yêu cầu thanh toán mới, API xét thời điểm backend nhận yêu cầu theo [AC-32](requirements.md#L208).
- **Khi không có truy cập.** Cùng recurring job 5 giây quét các invoice `unpaid` có hạn thanh toán bằng hoặc trước thời điểm quét. Phạm vi gồm invoice chưa từng có attempt và invoice đã trở về `unpaid` sau một lần thất bại. Sau gián đoạn, lượt quét tiếp theo kiểm tra cả invoice quá hạn từ các lượt trước.

API và worker gọi chung business service. Trong một transaction, khóa invoice và đọc lại trạng thái cùng hạn gốc. Chỉ chuyển `unpaid` sang `expired` khi đã đến hạn và không còn yêu cầu thanh toán hợp lệ nhận trước hạn cần phân xử. Giữ nguyên `pending`, `paid`, `cancelled` và `expired`. Người có link hết hạn vẫn xem được thông tin invoice.

**Audit.** Ghi sự kiện chuyển trạng thái theo [mục 2.4](requirements.md#24-lịch-sử-truy-vết) trong cùng transaction, phân biệt hạn gốc với thời điểm ghi nhận và ghi rõ nguồn API hoặc worker. Nếu API và nhiều lượt quét cùng phát hiện một invoice, chỉ bên chuyển trạng thái thành công ghi sự kiện hết hạn. Rollback cả hai thay đổi nếu transaction lỗi. Mỗi yêu cầu thanh toán bị từ chối vẫn có sự kiện và lý do riêng.

**Kiểm chứng dự kiến.** Invoice chưa có attempt hết hạn ở giây 602. Nếu không ai truy cập, lượt quét ở giây 605 chuyển invoice sang `expired`. Nếu API nhận lượt xem ở giây 603, API trả `expired` và worker ở giây 605 bỏ qua dòng đã xử lý. Thử thêm trường hợp hai bên cùng lấy khóa và trường hợp rollback. Mỗi kịch bản sau khi xử lý thành công chỉ có một sự kiện hết hạn, không tạo attempt hay Outbox mới.

#### Yêu cầu đến trước hạn nhưng còn chờ khóa — đã chốt

**Tiếp nhận.** Ngay khi backend nhận yêu cầu, ghi nhận thời điểm đến và yêu cầu đang xử lý theo invoice để các replica API và worker cùng nhận biết. Mốc này xác định điều kiện thời gian theo [AC-32](requirements.md#L208). Việc tiếp nhận chưa tạo attempt và chưa bảo đảm yêu cầu sẽ được chấp nhận. Yêu cầu mới đến đúng hoặc sau hạn bị từ chối. Gửi lại yêu cầu đã có kết quả vẫn dùng quy tắc idempotency ở mục 5.

**Phân xử.** Trước khi chuyển `unpaid` sang `expired`, API và worker chờ các yêu cầu thanh toán hợp lệ nhận trước hạn có kết quả. Bên xét hết hạn phải nhường khóa invoice trong lúc chờ để yêu cầu thanh toán có thể hoàn tất. Sau đó khóa lại và kiểm tra cả trạng thái lẫn yêu cầu còn đang xử lý. Nếu phát hiện thêm yêu cầu đủ điều kiện, tiếp tục chờ bên ngoài transaction chuyển trạng thái. Quy tắc chờ này chỉ áp dụng cho việc xét hết hạn. Yêu cầu thanh toán khác key đến khi đã có attempt `pending` vẫn bị từ chối ngay theo AC-22.

| Link hết hạn lúc `10:00:00.000`, backend nhận A lúc `09:59:59.999`           | Kết quả khi xét hết hạn                                                          |
| ---------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| A còn chờ khóa khi worker kiểm tra lúc `10:00:00.001`, sau đó được chấp nhận | Giữ `pending`, không ghi sự kiện hết hạn. Attempt tiếp tục theo hạn riêng.       |
| A rollback hoặc bị từ chối và không còn yêu cầu hợp lệ nào khác trước hạn    | Nếu invoice vẫn `unpaid`, chuyển sang `expired` và ghi đúng một sự kiện hết hạn. |
| A rollback nhưng còn một yêu cầu hợp lệ khác đến trước hạn chưa có kết quả   | Chờ yêu cầu còn lại. Không khởi động lại yêu cầu đã bị từ chối.                  |
| Client mất phản hồi và chưa rõ A đã commit hay chưa                          | Kiểm tra lại kết quả đã lưu. Lỗi mạng không chứng minh A đã rollback.            |

**Gửi lại cùng key khi transaction gốc còn mở ([AC-20](requirements.md#L186), [AC-32](requirements.md#L208)).** Theo mốc trong bảng, backend nhận lại cùng key, invoice, phương thức và kết quả mock lúc `10:00:00.001`. Chờ transaction tạo attempt của A kết thúc trước khi trả lời, không giữ khóa invoice cản A hoàn tất. Không cần chờ mock provider.

- **Commit tạo attempt.** Trả cùng mã attempt với trạng thái hiện tại, kể cả khi link đã hết hạn. Giữ nguyên các mốc thời gian và hai bản ghi Outbox của A. Ghi lịch sử gửi lại.
- **Rollback đã xác nhận.** Lần gửi lại đến sau hạn bị từ chối. Ghi audit cho lần gửi lại kèm lý do hết hạn. Không tạo attempt, Outbox hay charge. Chỉ chuyển invoice sang `expired` khi đủ điều kiện ở bảng trên.

**API dừng trước khi tạo xong attempt ([AC-32](requirements.md#L208)).** Khi phục hồi, API hoặc worker kiểm tra kết quả transaction tạo attempt. Nếu đã xác nhận rollback và chưa có attempt, ngừng chờ A và không tự chạy lại A. Khi link đã hết hạn, nếu invoice vẫn `unpaid` và không còn yêu cầu hợp lệ nào khác nhận trước hạn đang xử lý, chuyển sang `expired` và ghi một sự kiện hết hạn. Nếu đã xác nhận rollback và người trả bấm **Thử gửi lại** sau hạn, từ chối và ghi audit kèm lý do dù dùng đúng key và payload của A. Lần gửi lại không được dùng thời điểm tiếp nhận ban đầu để bắt đầu thanh toán.

**Kiểm chứng.** [Integration tests](apps/api/tests/payment/payment-admission.integration.spec.ts) dùng HTTP thật, hai pool độc lập và truy vấn PostgreSQL để quan sát khóa. Test giữ lại phần cuối body, ngắt client hoặc ép rollback khi insert attempt A. Lệnh B vẫn nhận được quyền xử lý nếu đến trước hạn. Gửi lại sau hạn với cùng key của B trả về attempt đã tạo.

**Khoảng chờ trước khi lấy khóa.** Middleware ghi mốc nhận khi Nest nhận header. Trong tối đa 250 ms tiếp theo, request đủ điều kiện có thể đăng ký khóa chia sẻ. Khi vừa hết hạn, API và worker nhả khóa độc quyền, chờ phần còn lại của khoảng đăng ký rồi khóa lại và đọc trạng thái mới nhất. Không lệnh mới nào nhận từ đúng giờ hết hạn được hưởng thêm 250 ms. [Kiểm thử](apps/api/tests/payment/payment-admission.integration.spec.ts) cho worker xét hết hạn trong lúc đăng ký chưa bắt đầu.

### Quy tắc thời gian

- **Hạn link** cố định lúc tạo invoice, mặc định 10 phút. Lấy thời điểm backend nhận yêu cầu mới trước khi chờ khóa. Không dùng đồng hồ trình duyệt. Trước hạn 1 ms còn đủ điều kiện về thời gian. Đúng hoặc sau hạn thì từ chối.
- **Mốc của attempt** là lúc tạo thành công attempt `pending` sau khi chờ khóa và kiểm tra điều kiện. Delay mock và timeout cùng tính từ mốc này. Transaction tạo attempt rollback thì không có attempt hay timeout. Gửi lại cùng key hoặc đổi worker vẫn giữ hạn gốc. Thay đổi cấu hình chỉ tác động đến attempt tạo sau đó, kể cả trên invoice cũ.
- **Phục hồi.** Áp dụng cùng quy tắc chuyển trạng thái khi xem link, nhận yêu cầu và xử lý job. Job chạy trễ không kéo dài hạn link hoặc timeout của attempt. Ghi riêng thời điểm nhận kết quả và thời điểm xử lý để đối chiếu khi phải chờ khóa.
- **Tranh chấp giữa kết quả và timeout.** Mốc quyết định là lúc backend thực sự nhận phản hồi của mock provider, trước khi chờ khóa hoặc ghi DB. Khi khóa invoice và attempt, kiểm tra lại đúng attempt đang chờ. Nếu backend nhận kết quả đúng hoặc sau hạn, ghi nhận timeout trước khi phân loại phản hồi muộn, kể cả khi tác vụ timeout chưa chạy. Giữ lịch mock sau timeout để phục vụ đối soát.
- **Tranh chấp khi chờ khóa.** Một yêu cầu mới đến lúc A còn xử lý vẫn bị từ chối nếu A vừa kết thúc trong lúc yêu cầu đó chờ khóa. Đối chiếu thời điểm tiếp nhận với khoảng thời gian A đang xử lý. Tương tự, việc quét hết hạn không được làm mất yêu cầu đã nhận hợp lệ trước hạn. Khi kiểm chứng cần cố tình làm trễ xử lý để phân biệt thời điểm tiếp nhận và thời điểm ghi dữ liệu.

**Kiểm chứng [AC-32](requirements.md#L208) và [AC-33](requirements.md#L209).** Backend nhận yêu cầu ở giây 0, link hết hạn ở giây 1 và attempt được tạo thành công ở giây 10. Với delay 5 giây và timeout 30 giây, mock đến hạn ở giây 15, attempt chạm timeout ở giây 40. Thành công ở giây 35 chỉ mất 25 giây xử lý, nên invoice là `paid`. Trên một invoice khác cùng mốc thời gian, thành công ở đúng giây 40 là `Late Success`, attempt `failed` và invoice `expired` vì link đã hết hạn.

| Tình huống                                                     | Kết quả                                                                                     |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Backend nhận trước hạn link 2 giây, kết quả về sau 5 giây      | Thành công thì `paid`. Thất bại thì `expired`.                                              |
| Thành công sau 29.999 giây từ khi tạo attempt, timeout 30 giây | Attempt thành công, invoice `paid`.                                                         |
| Thành công sau 30.000 hoặc 30.001 giây từ khi tạo attempt      | Attempt `failed`, invoice về `unpaid` nếu còn hạn hoặc `expired`. Lưu riêng `Late Success`. |
| Timeout của HTTP nhưng attempt vẫn chạy                        | Gửi lại đúng key để biết kết quả. Không suy diễn rằng charge đã thất bại.                   |

### Phục hồi sau gián đoạn — quyết định đã chốt

Lịch trả kết quả chỉ xác định khi nào mock provider cần gửi phản hồi. Backend chỉ công nhận thành công nếu thực sự nhận kết quả trước hạn của attempt. Thời gian gián đoạn không kéo dài hạn chờ.

Giả sử attempt đã commit, mock dự kiến trả thành công ở giây 5 và timeout là 30 giây. Có hai tình huống cần phân biệt khi một Deployment dừng từ giây 3 đến giây 35.

**Chỉ API dừng.** Nếu Redis, PostgreSQL và worker vẫn hoạt động, worker xử lý kết quả ở lượt quét đầu tiên đến hạn. Nếu business service nhận thành công trước giây 30, invoice chuyển sang `paid`. Khi API phục hồi, merchant bấm **Làm mới** để xem kết quả.

**Toàn bộ worker dừng hoặc Redis gián đoạn.** Nếu lượt quét đầu tiên sau phục hồi nhận kết quả ở giây 35, áp dụng quy tắc sau.

1. Khi phục hồi, backend xác định attempt đã timeout ở giây 30 và ghi nhận `failed`. Invoice về `unpaid` nếu link còn hạn hoặc `expired` nếu đã hết hạn.
2. Khi backend nhận thành công ở giây 35, ghi phản hồi vào lịch sử và lưu riêng `Late Success` kèm mã giao dịch để đối soát. Giữ nguyên trạng thái invoice và mọi attempt.

Nếu backend nhận kết quả ở giây 29.999 và transaction tiếp nhận commit ở giây 35, kết quả vẫn đúng hạn. Kiểm chứng riêng trường hợp phản hồi đã commit trước hạn nhưng transaction cập nhật invoice hoàn tất ở giây 35. Cả hai đều dùng `receivedAt` gốc.

## 7. Phân loại phản hồi và truy vết

### Thứ tự phản hồi của cùng attempt — đã chốt

API và worker xét từng attempt theo `receivedAt` tăng dần. **Chỉ khi `receivedAt` bằng nhau mới xét `receiptSequence` nhỏ hơn trước.** Thứ tự worker lấy khóa không ảnh hưởng đến kết quả. Nếu transaction tiếp nhận trước còn đang chạy, chờ commit hoặc rollback theo mục 6 rồi đọc lại các phản hồi đã lưu dưới khóa. Bỏ qua lần ghi đã rollback.

Mỗi lần provider gửi phản hồi, kể cả gửi lặp, được cấp một số thứ tự riêng. Khi retry xử lý hoặc tiếp quản cùng bản ghi, worker giữ nguyên cả `receivedAt` và `receiptSequence`. Chỉ dùng `receivedAt` để xét timeout. Việc xác định phản hồi lặp vẫn dựa trên attempt, mã giao dịch và kết quả.

Phản hồi hợp lệ đầu tiên có `receivedAt` trước hạn quyết định kết quả của attempt đang `pending`. Nếu không có phản hồi hợp lệ trước hạn khi đã đến mốc timeout, ghi timeout trước khi phân loại các phản hồi muộn. Khi attempt đã kết thúc, giữ nguyên kết quả và xét từng phản hồi còn lại theo bảng dưới đây. Mỗi lần provider thực sự gửi phản hồi có một sự kiện riêng. Việc worker đọc lại cùng bản ghi đã xử lý không tạo sự kiện nhận mới.

**Ví dụ kiểm chứng AC-40 đến AC-42.** Giả sử cùng một attempt, link còn hạn và timeout 30 giây. Ở giây 7, worker phụ trách phản hồi thứ hai lấy khóa trước worker phụ trách phản hồi thứ nhất.

| Nhận ở giây 5    | Nhận ở giây 6    | Kết quả sau khi xử lý cả hai                                                                                   |
| ---------------- | ---------------- | -------------------------------------------------------------------------------------------------------------- |
| Thất bại, mã X   | Thành công, mã X | Attempt `failed`, invoice `unpaid`. Ghi một mục `Late Success` cho X dù cả hai phản hồi đều đến trước timeout. |
| Thành công, mã X | Thất bại, mã X   | Invoice `paid`. Thất bại chỉ ghi lịch sử.                                                                      |
| Thành công, mã X | Thành công, mã X | Invoice `paid` đúng một lần. Phản hồi lặp chỉ ghi lịch sử.                                                     |
| Thành công, mã X | Thành công, mã Y | X thanh toán invoice. Ghi một mục `Potential Duplicate Payment` cho Y.                                         |

**Kiểm chứng khi trùng thời điểm.** Với cùng attempt và mã X, cả hai phản hồi đều đến lúc `10:00:05.123` trước timeout. Giả sử worker đọc phản hồi số 102 trước số 101.

- Nếu 101 báo thất bại và 102 báo thành công, attempt là `failed`. Ghi một mục `Late Success` cho X.
- Nếu 101 báo thành công và 102 báo thất bại, invoice là `paid`. Phản hồi 102 chỉ ghi lịch sử.
- Nếu đổi thời điểm nhận của 102 thành `10:00:05.122`, xét 102 trước 101 vì `receivedAt` sớm hơn.

### Quy tắc phân loại

Khi attempt đang chờ xử lý thủ công theo mục 6, API và worker giữ nguyên kết quả đã lưu và dừng trước bước phân loại. Với các trường hợp khác, áp dụng bảng theo thứ tự cho từng phản hồi. Khi kiểm tra trùng, chỉ so sánh với những phản hồi đã xét trước đó của cùng attempt, kể cả phản hồi vừa xét trong cùng transaction.

| Điều kiện                                                         | Trạng thái và đối soát                                             |
| ----------------------------------------------------------------- | ------------------------------------------------------------------ |
| Đã xử lý phản hồi khác cùng attempt, mã giao dịch và kết quả      | Chỉ ghi thêm lịch sử nhận lặp.                                     |
| Attempt hiện hành còn chờ và kết quả đúng hạn                     | Chốt thành công hoặc thất bại theo mục 5.                          |
| Attempt đã kết thúc và phản hồi là thất bại                       | Chỉ ghi lịch sử, dù invoice đã được B thanh toán.                  |
| Thành công đầu tiên sau thất bại hoặc timeout                     | `Late Success`, kể cả khi cùng mã giao dịch trước đó báo thất bại. |
| Đã có thành công và lần này là mã giao dịch khác của cùng attempt | `Potential Duplicate Payment` cho mã mới.                          |

Một kết quả muộn không được phép thay đổi invoice hay attempt khác. Merchant chỉ xem bảy nhóm thông tin đối soát của mình theo [mục 1.5](requirements.md#15-kết-quả-đến-muộn-và-đối-soát). Không có hành động hoàn tiền.

**Ví dụ.** A đã timeout. B thanh toán thành công. A báo thành công với mã X hai lần. Lịch sử có cả hai phản hồi của A, đối soát có một mục `Late Success` cho X và invoice vẫn `paid` nhờ B. Nếu chính B báo thêm thành công với một mã khác mã của B ban đầu, mã mới thuộc `Potential Duplicate Payment`.

Audit ghi sự kiện theo thứ tự trên từng invoice, gồm các trường liên quan ở [mục 2.4](requirements.md#24-lịch-sử-truy-vết). Ghi riêng từng retry và yêu cầu bị từ chối, kể cả khi chưa có attempt. Với lỗi bị chặn trước transaction nghiệp vụ, vẫn cần đường ghi nhận sự kiện đã loại dữ liệu nhạy cảm. Không đưa audit lên UI. Khi chính PostgreSQL mất kết nối, cần ghi rõ giới hạn về khả năng lưu audit trong khoảng gián đoạn thay vì cam kết không mất sự kiện.

## 8. Cách đánh giá đề xuất

Bảng này gắn bằng chứng dự kiến với [45 tiêu chí nghiệm thu](requirements.md#3-tiêu-chí-nghiệm-thu-acceptance-criteria). Các tình huống dưới đây dành cho giai đoạn kiểm chứng sau khi có triển khai.

| Nhóm                        | Tình huống có giá trị phân biệt                                                                                                                                                                                             | Tiêu chí           |
| --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ |
| Danh tính và quyền riêng tư | Thử tải lại, đăng xuất từ tab khác cùng phiên, JWT tự hết hạn và phiên độc lập. Kiểm tra hai merchant, cửa sổ ẩn danh, link sai và yêu cầu công khai không kèm Bearer, chỉ trả dữ liệu công khai.                           | AC-01–03, AC-25–28 |
| Tiền và invoice             | Đối chiếu chuỗi nhập, đơn vị lưu và giá trị hiển thị. Kiểm tra số 0, sai độ chính xác, số lớn, ký hiệu khoa học và điều kiện mô tả.                                                                                         | AC-04–06, AC-29–31 |
| Hành trình người trả        | Thử cả hai nút với 4 phương thức × 2 loại tiền. Để yên trang và kiểm tra FE không tự hỏi trạng thái. Bấm **Làm mới** trước và sau khi có kết quả, xác nhận không tạo thêm attempt. Thử lại, đổi phương thức và mở lại link. | AC-07–10           |
| Vòng đời và thời gian       | Tách mốc nhận yêu cầu, tạo attempt và nhận kết quả. Thử chờ khóa, đảo thứ tự hủy và trả, ghi DB muộn. Đổi hạn link, delay và timeout khi đang chờ rồi đối chiếu invoice và attempt trước và sau khi đổi.                    | AC-11–17, AC-32–35 |
| Gửi đồng thời               | Thử rollback, retry sau commit, Redis gián đoạn, khóa Outbox và worker dừng sau khi provider charge. Với hai kết nối PostgreSQL, kiểm tra một attempt, một cặp Outbox và một lần charge dù có nhiều lần gọi kỹ thuật.       | AC-18–22, AC-36–39 |
| Audit và đối soát           | Đưa phản hồi lặp, trái ngược và khác mã vào luồng mock trong kiểm thử. Đếm riêng sự kiện, giao dịch đối soát và số lần invoice được ghi nhận paid.                                                                          | AC-23, AC-40–44    |
| Bàn giao                    | Người chấm tự chạy bằng một lệnh và thử trên bản công khai. README giải thích lựa chọn, đánh đổi và bằng chứng kiểm tra đầu ra agent.                                                                                       | AC-24, AC-45       |

Với khung 3–4 giờ, phần rủi ro nhất là phối hợp request đồng thời, timeout và phản hồi muộn. Có thể chia song song theo ranh giới xác thực, nghiệp vụ invoice và tiền, attempt và đối soát, UI và đánh giá. Các bên cần dùng chung ví dụ ở mục 5–7 trước khi chia việc để tránh diễn giải khác nhau về một lần thanh toán.

### Checklist kiểm chứng trước khi bàn giao

Các bước dưới đây cụ thể hóa [yêu cầu bàn giao](requirements.md#23-nền-tảng-bảo-mật-và-bàn-giao). Các dấu kiểm phát hành áp dụng cho [PR #3, bản `9fc7547`](https://github.com/duydlam/nexxo-payment-links/pull/3#issuecomment-7881279435). Các thay đổi sau PR #3 chỉ có bằng chứng local cho tới khi phát hành lại.

- [x] Từ bản sao sạch của repository, chạy một lệnh theo README. Xác nhận migration hoàn tất, PostgreSQL, Redis, API, worker và web hoạt động. Tạo invoice và kiểm tra worker xử lý thanh toán khi đóng tab.
- [x] Đối chiếu commit trên `main` với lần chạy GitHub Actions. Kiểm tra format, lint và tests thành công trước khi đẩy image lên GHCR riêng tư. Xác nhận K3s chạy đúng phiên bản web, API và worker, trong đó API và worker dùng cùng image.
- [x] Trên bản công khai, tự đăng ký merchant, tạo invoice, sao chép link và mở ở cửa sổ ẩn danh. Chọn **Charge Fail**, bấm **Làm mới**, thử lại khi link còn hạn với **Charge Success**. Xác nhận cả hai phía thấy `paid` sau khi làm mới.
- [x] Đính kèm kết quả kiểm thử về tiền, gửi lại yêu cầu, phân quyền và audit. Ảnh chụp chỉ dùng dữ liệu mô phỏng và không để lộ thông tin xác thực. Đối chiếu các thay đổi của agent với kết quả kiểm thử và ghi rõ phần ứng viên đã kiểm tra hoặc điều chỉnh.
- [x] Kiểm tra repository công khai, giấy phép mã nguồn mở, fingerprint, dấu nhận diện commit và `agent-log/`. README nêu phạm vi, cách chạy, lý do chọn cơ chế xác thực và mật mã, đánh đổi, hạn chế và hướng cải thiện. Xác minh các đường dẫn đến repository, ứng dụng và bằng chứng kiểm thử.

### Đối chiếu triển khai trước khi bàn giao

- [Middleware](apps/api/src/payment/admission/payment-admission.middleware.ts) đăng ký theo link trước khi Nest đọc JSON. Mỗi API dành bốn kết nối PostgreSQL. Hết chỗ hoặc vượt 250 ms để đăng ký thì trả 503. Body chưa hoàn tất sau 5 giây giữ chỗ thì trả 408. Khi lỗi kết nối, 408 hoặc 503, người trả có thể bấm **Thử gửi lại** với key và payload gốc. Không ghi nhận attempt cho lượt chưa qua bước này.
- [Transaction tiếp nhận](apps/api/src/payment/admission/payment-admission-pool.ts) giữ khóa chia sẻ theo invoice qua validation đến khi commit hoặc rollback. Nếu client rời đi trước khi xử lý, middleware giải phóng chỗ. Khi service bắt đầu, kết nối HTTP bị đóng vẫn cho phép transaction hoàn tất. Worker và lệnh hủy xét lại hạn dưới khóa độc quyền. Đồng hồ API và PostgreSQL cần đồng bộ. Mốc nhận bắt đầu ở backend, sau mọi bước đệm của proxy.
- Khi chuyển Outbox từ FAILED sang RECOVERED, transaction ghi thêm OUTBOX_RECOVERED với thời điểm, nguồn, mã Outbox, loại việc, trạng thái, lỗi và lượt xử lý. Quyền ghi lease được kiểm tra sau khi khóa dòng. Mỗi lần phục hồi có claim riêng để chặn kết quả cũ.
- [Checkout](apps/web/src/app/checkout.tsx) lấy thời gian máy chủ từ header `X-Server-Time` lúc trả kết quả và tính thời gian trôi qua bằng `performance.now()`. Bộ hẹn giờ cục bộ chỉ áp dụng cho `unpaid`. Khi quay lại tab hoặc bấm thanh toán mới, FE kiểm tra lại hạn. Nếu thời gian trôi qua theo đồng hồ máy vượt thời gian đo bằng `performance.now()` hơn một giây và bộ đếm vẫn còn hạn, checkout [đọc lại invoice một lần](docs/ACCEPTANCE.md#checkout-after-a-suspended-tab) để lấy giờ server. Không dùng giờ máy để kết luận hết hạn. Không polling, không tự gửi lệnh charge. Khi mất mạng, chặn thanh toán mới đến khi người trả làm mới thành công. Giữ nguyên cơ chế thủ công với pending và yêu cầu chưa rõ kết quả. Thiếu mẫu giờ hợp lệ thì giữ trạng thái backend cho tới khi có phản hồi mới. [Bằng chứng](docs/ACCEPTANCE.md#local-boundary-review) tách kiểm thử local khỏi production.

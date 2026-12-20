<!-- nexxo-fp: b09771b4 -->

# Payment Links — Phạm vi đã chốt

Merchant tạo yêu cầu thanh toán (invoice), tự chia sẻ đường dẫn (payment link) và kiểm tra kết quả. Người có link có thể thanh toán mô phỏng mà không cần tài khoản. Người chấm có thể chủ động tạo cả kết quả thành công lẫn thất bại trên ứng dụng đã triển khai.

Tài liệu này ghi nhận các quyết định sau [buổi brainstorm](brainstorm.md) và các ràng buộc trong đề Technical Lead, Core Technology của Nexxo Ventures. Các tiêu chí nghiệm thu mô tả hành vi cần đạt.

## 1. Quy tắc nghiệp vụ (Business rules)

### 1.1. Merchant và người trả

Mỗi tài khoản đại diện cho một merchant độc lập. Khi đăng ký, merchant nhập email, mật khẩu và tên hiển thị. Tên bắt buộc có ít nhất một ký tự khác khoảng trắng và dài tối đa 100 ký tự.

- Đăng ký bằng email đã sử dụng bị từ chối với thông báo “Email đã được sử dụng”.
- Merchant đăng nhập bằng email và mật khẩu. Email không tồn tại và mật khẩu sai đều nhận thông báo “Email hoặc mật khẩu không chính xác”.
- Đăng xuất thu hồi phiên hiện tại trên tất cả tab dùng chung phiên đó. Các phiên độc lập của cùng merchant trên thiết bị khác vẫn hoạt động. Sau khi đăng xuất hoặc hết phiên, merchant phải đăng nhập lại để tiếp tục quản lý trên các tab bị ảnh hưởng. Link công khai vẫn hoạt động theo trạng thái invoice.
- Merchant chỉ được quản lý invoice và xem đối soát của mình. Nếu merchant truy cập trực tiếp dữ liệu quản lý của người khác hoặc yêu cầu hủy invoice của họ, hệ thống từ chối mà không tiết lộ sự tồn tại của invoice hay thông tin đối soát đó.
- Sau khi đăng nhập lại, merchant vẫn thấy danh sách invoice và trạng thái hiện tại. Merchant bấm **Làm mới** để cập nhật và **Sao chép link** để tự chia sẻ ở mọi trạng thái, kể cả với invoice có tổng tiền bằng 0.

Bất kỳ ai có link hợp lệ, kể cả người được chuyển tiếp link, đều có thể mở trang thanh toán mà không cần tài khoản. Trang chỉ công khai sáu thông tin của invoice gồm tên hiển thị merchant, mô tả khoản thu, số tiền, loại tiền, trạng thái và thời hạn thanh toán. Email merchant, lịch sử giao dịch, dữ liệu đối soát và quyền quản lý đều thuộc phạm vi riêng tư.

Với link sai định dạng, không tồn tại hoặc bị sửa thành link không hợp lệ, trang hiển thị “Payment link không tồn tại hoặc không hợp lệ”, không tiết lộ thông tin merchant hay invoice và không cho thanh toán. Link hết hạn vẫn cho xem thông tin theo mục 1.4.

### 1.2. Invoice và số tiền

Merchant nhập một mô tả khoản thu bắt buộc, dài tối đa 255 ký tự và có ít nhất một ký tự khác khoảng trắng. Merchant nhập tổng tiền và chọn VND hoặc USD trên giao diện. **Nội dung invoice cố định ngay khi tạo thành công**, kể cả trước khi chia sẻ. Người trả chỉ có thể thanh toán đúng tổng tiền và loại tiền đã ghi trên invoice.

Số tiền phải không âm, viết dưới dạng số thông thường và quy đổi chính xác sang đơn vị tiền tệ nhỏ nhất. Phần thập phân vượt độ chính xác của loại tiền được chấp nhận khi tất cả chữ số dư đều là 0. Giao diện luôn hiển thị hai chữ số thập phân cho cả hai loại tiền.

| Loại tiền | Giá trị hợp lệ  | Đơn vị lưu trữ               | Hiển thị               | Ví dụ bị từ chối |
| --------- | --------------- | ---------------------------- | ---------------------- | ---------------- |
| VND       | `100`, `100.00` | 100 đồng                     | `100.00 VND`           | `-1`, `100.01`   |
| USD       | `1.000`, `1.25` | 100 cent, 125 cent tương ứng | `1.00 USD`, `1.25 USD` | `-0.01`, `1.001` |

- Từ chối ký hiệu khoa học như `1e5` hoặc `1.25e2`. Sai độ chính xác phải báo lỗi, không tự làm tròn.
- Không đặt hạn mức tối đa theo nghiệp vụ. Nếu số tiền vượt khả năng lưu trữ chính xác, từ chối tạo invoice và thông báo số tiền vượt giới hạn hỗ trợ.
- **Tổng tiền bằng 0** thì invoice có link và chuyển ngay sang `paid` khi tạo. Merchant có thể chia sẻ link để xem. Không phát sinh attempt hay yêu cầu tới mock provider.
- **Tổng tiền lớn hơn 0** thì invoice bắt đầu ở `unpaid`. Chỉ xác nhận thành công hợp lệ của mock provider mới chuyển invoice sang `paid`. Mỗi invoice chỉ được ghi nhận thanh toán thành công một lần, đủ toàn bộ số tiền.

### 1.3. Trải nghiệm thanh toán mô phỏng

Một **attempt** là một lần thanh toán được chấp nhận để xử lý. Mỗi attempt có kết quả riêng. Một invoice có thể có nhiều attempt thất bại trước khi thanh toán thành công.

Cả **Credit/Debit Card**, **Bank Transfer**, **QR Code** và **E-Wallet** đều dùng được với VND và USD. Mỗi phương thức chỉ cần hai nút **Charge Success** và **Charge Fail** để người chấm chọn kết quả mô phỏng. Mock provider trả kết quả sau khoảng trễ cấu hình. Việc chọn nút chưa phải là xác nhận thanh toán.

- Khi đang `pending`, người trả có thể bấm **Làm mới** để kiểm tra trạng thái. Thao tác này không tạo attempt mới. Người trả không thể đổi phương thức hoặc bắt đầu lần thanh toán khác. Người khác mở cùng link chỉ được xem thông tin và kiểm tra trạng thái.
- Đóng trình duyệt hoặc mất mạng không làm dừng attempt. Mở lại link cho phép xem trạng thái hiện tại. Nếu mất phản hồi khi gửi lệnh thanh toán, người trả có thể bấm **Thử gửi lại** theo mục 2.1.
- Chỉ hiển thị thông báo thất bại khi người trả bấm **Làm mới** trên chính tab đã gửi lệnh thanh toán và nhận kết quả `failed` của lần đó. Khi invoice còn `unpaid` và link còn hạn, người trả được chủ động thử lại trên cùng link bằng phương thức cũ hoặc mới.
- Khi mở lại link hoặc mở ở tab khác, trang chỉ hiển thị thông tin và trạng thái hiện tại của invoice, không nhắc lại lỗi cũ. Nếu invoice vẫn `unpaid` và link còn hạn, trang hiển thị hai nút **Charge Success** và **Charge Fail**.

### 1.4. Vòng đời invoice và quyền sử dụng link

**Backend phải nhận yêu cầu thanh toán mới trước thời điểm link hết hạn.** Yêu cầu mới đến đúng hoặc sau hạn bị từ chối kể cả khi người trả đã bấm trước đó. Nếu backend đã nhận lệnh gốc trước hạn và transaction của lệnh đó còn mở, lần gửi lại cùng key và payload phải chờ. Nếu transaction gốc commit tạo attempt, trả đúng attempt đó. Nếu rollback, từ chối lần gửi lại đã đến đúng hoặc sau hạn, không tạo attempt mới. Thời điểm nhận yêu cầu dùng để xét hạn link. Timeout chỉ bắt đầu khi attempt được tạo thành công. Thời gian chờ khóa trước đó không tính vào timeout.

| Tình huống                                                              | Trạng thái và quyền thao tác                                                                                                                                  |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Invoice `unpaid`, link còn hạn                                          | Khi bắt đầu thanh toán, invoice chuyển sang `pending`. Nếu merchant hủy trước khi thanh toán bắt đầu, invoice chuyển sang trạng thái đã hủy.                  |
| Hủy và thanh toán gần như đồng thời                                     | Thao tác hợp lệ được ghi nhận trước có hiệu lực. Hủy trước thì từ chối thanh toán. Thanh toán trước thì invoice chuyển sang `pending` và từ chối hủy.         |
| Đã có attempt `pending`                                                 | Không cho hủy hoặc đổi phương thức. Từ chối ngay yêu cầu thanh toán mới. Yêu cầu bị từ chối không tự chạy sau đó. Quy tắc gửi lại chính yêu cầu cũ ở mục 2.1. |
| Link hết hạn                                                            | Invoice `unpaid` chuyển sang `expired` khi không còn yêu cầu hợp lệ nhận trước hạn đang xử lý. Invoice `pending` tiếp tục chờ kết quả của attempt.            |
| Mock provider báo thành công trước timeout khi attempt đang `pending`   | Invoice chuyển sang `paid`, kể cả khi link đã hết hạn trong lúc chờ.                                                                                          |
| Attempt `pending` nhận kết quả thất bại trước timeout hoặc chạm timeout | Attempt chuyển sang `failed`. Invoice về `unpaid` nếu link còn hạn, hoặc `expired` nếu đã hết hạn.                                                            |
| Merchant hủy lại invoice đã hủy                                         | Trả về trạng thái đã hủy. Chỉ ghi nhận lần gửi lại vào lịch sử, không có thay đổi nghiệp vụ mới.                                                              |
| Merchant yêu cầu hủy invoice `paid` hoặc `expired`                      | Từ chối, thông báo lý do tương ứng và giữ nguyên trạng thái.                                                                                                  |

Invoice đã hủy, `expired` hoặc `paid` giữ nguyên trạng thái cuối cùng. Người có link vẫn xem được thông tin nhưng không thể thanh toán thêm.

### 1.5. Kết quả đến muộn và đối soát

Mọi phản hồi của mock provider đến sau khi attempt kết thúc đều được ghi vào lịch sử. Chúng không thay đổi kết quả của attempt đó, trạng thái invoice hoặc attempt khác. Việc đối soát phụ thuộc vào kết quả và mã giao dịch của cùng attempt.

| Phản hồi của mock provider                                                                                | Ghi nhận ngoài lịch sử                                                                    |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Cùng mã giao dịch và cùng kết quả đã nhận                                                                 | Phản hồi lặp. Không thêm mục đối soát, kể cả khi phản hồi trước đã được đưa vào đối soát. |
| Lần đầu nhận kết quả thành công cho attempt đã thất bại hoặc timeout, kể cả cùng mã với phản hồi thất bại | Lưu riêng giao dịch thành công với lý do `Late Success`.                                  |
| Đã ghi nhận một giao dịch thành công, sau đó nhận thành công với mã giao dịch khác                        | Lưu riêng giao dịch thứ hai với lý do `Potential Duplicate Payment`.                      |
| Thất bại đến sau khi attempt đã kết thúc                                                                  | Chỉ lưu lịch sử, kể cả khi invoice đã được thanh toán bởi attempt khác.                   |

Merchant chỉ được **xem** danh sách đối soát của mình. Mỗi mục hiển thị mã invoice, mã payment attempt, mã giao dịch của mock provider, số tiền và loại tiền, phương thức thanh toán, lý do cần đối soát và thời điểm ghi nhận. Danh sách này phục vụ đối soát và hoàn tiền về sau. Lịch sử truy vết đầy đủ ở mục 2.4 không hiển thị trên UI.

### 1.6. Ngoài phạm vi bài test

- Tài khoản có nhiều thành viên, vai trò quản trị viên, xác minh email và khôi phục mật khẩu.
- Tự gửi link qua email, tự động cập nhật trạng thái trên trang thanh toán hoặc danh sách của merchant và giao diện xem lịch sử truy vết.
- Danh sách nhiều mặt hàng, thanh toán từng phần, phí, thuế, giảm giá, thao tác xử lý đối soát và hoàn tiền.
- Chuyển tiền thật, tích hợp nhà cung cấp bên ngoài và nút mô phỏng timeout riêng.

## 2. Ràng buộc kỹ thuật (Technical constraints)

### 2.1. Tính đúng đắn và xử lý đồng thời

API nhận và trả số tiền dưới dạng **chuỗi số nguyên không âm theo đơn vị nhỏ nhất**, tính bằng đồng cho VND và cent cho USD. Loại tiền được truyền riêng. FE kiểm tra độ chính xác theo mục 1.2 trước khi quy đổi và định dạng hai chữ số thập phân khi hiển thị. Ví dụ, merchant nhập `1234.5 USD`, FE gửi `"123450"` và nhận lại `"123450"`. Backend dùng `BigInt` và PostgreSQL lưu trực tiếp số đơn vị này bằng `BIGINT`, từ 0 đến `9223372036854775807`. Không dùng số thực dấu phẩy động, làm tròn hay cắt bớt chữ số có nghĩa.

Cả tạo invoice và thanh toán đều bắt buộc có **idempotency key**. Khi mất kết nối, gặp lỗi HTTP 5xx hoặc timeout trước khi nhận kết quả, FE báo lỗi tương ứng và hiển thị nút **Thử gửi lại**. FE không tự gửi lại yêu cầu, kể cả khi có mạng trở lại. Khi người dùng bấm nút, FE gửi lại đúng key và nội dung ban đầu. Mỗi lần gửi lại được ghi vào lịch sử.

| Thao tác    | Phạm vi key                                                              | Cùng key và cùng nội dung                                                                                                                                 | Cùng key nhưng khác nội dung                                                          |
| ----------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Tạo invoice | Riêng từng merchant. Hai merchant dùng cùng key vẫn tạo invoice độc lập. | Trả lại đúng invoice và link đã tạo. Nếu hai yêu cầu hợp lệ đến đồng thời, cả hai nhận cùng kết quả sau khi tạo xong.                                     | Trong cùng merchant, từ chối yêu cầu khác nội dung.                                   |
| Thanh toán  | Toàn hệ thống payment. Key đã dùng cho invoice khác bị từ chối.          | Trả đúng attempt và kết quả hiện tại. Mock provider có idempotency riêng. Gọi lại cùng key và nội dung trả kết quả và mã giao dịch cũ, không charge thêm. | Từ chối, kể cả khi chỉ đổi phương thức hoặc kết quả mock. Giữ nguyên attempt ban đầu. |

- Khi tạo invoice, FE lưu tạm idempotency key và payload gốc trong `sessionStorage` của tab hiện tại. Nếu chưa có kết quả xác định, giữ dữ liệu khi tải lại tab hoặc khi JWT tự hết hạn. Sau khi đăng nhập lại, chỉ đúng merchant đã gửi yêu cầu mới được bấm **Thử gửi lại** với key và payload ban đầu. Khi có kết quả xác định, xóa dữ liệu của yêu cầu đó. Khi merchant chủ động đăng xuất, xóa key và payload tạm của phiên vừa đăng xuất trên tất cả tab dùng chung phiên. Giữ nguyên dữ liệu của các phiên độc lập.
- Trong mỗi tab, **mỗi merchant chỉ được có một yêu cầu tạo invoice chưa rõ kết quả**. FE chặn riêng merchant đó tạo invoice tiếp theo cho đến khi yêu cầu thành công hoặc bị từ chối dứt điểm. Sau đó, yêu cầu mới dùng key mới và tạo invoice cùng link độc lập, kể cả khi nội dung giống nhau. Nếu JWT của A tự hết hạn và B đăng nhập cùng tab, B được tạo invoice riêng. B không thể xem, gửi lại, ghi đè hay xóa yêu cầu của A. Khi A đăng nhập lại, FE khôi phục yêu cầu của A và chờ A bấm **Thử gửi lại**.
- Mỗi lần thanh toán mới hợp lệ dùng key mới. Sau khi attempt thất bại và link còn hạn, người trả phải chủ động thử lại với key mới dù giữ hay đổi phương thức. Điều này cũng áp dụng cho người trước đó bị từ chối vì có attempt khác đang xử lý.
- Gửi lại yêu cầu đã có attempt chỉ trả về kết quả của attempt đó. Khi A đã `failed` và B thanh toán thành công, API vẫn trả `failed` cho yêu cầu của A. Khi A bấm **Thử gửi lại**, trang chỉ hiển thị invoice `paid`, không báo lỗi cũ của A và không cho thanh toán thêm.
- Payment link có **state machine riêng**. Key nhận diện yêu cầu gửi lại. Quyền bắt đầu thanh toán mới phụ thuộc vào trạng thái và thời hạn ở mục 1.4, kể cả khi dùng key khác.
- Bắt buộc dùng **transaction và row lock** khi xử lý đồng thời các yêu cầu có cùng idempotency key trong cùng phạm vi. Mỗi invoice có tối đa một attempt `pending` tại một thời điểm và tối đa một lần được ghi nhận thanh toán thành công.

### 2.2. Cấu hình thời gian

Cả ba khoảng thời gian đều cấu hình được qua `.env`. Thời hạn mới áp dụng cho invoice tạo sau thay đổi. Độ trễ và timeout mới áp dụng cho attempt bắt đầu sau thay đổi.

| Tham số               | Mặc định | Mốc xác định và hiệu lực                                                        |
| --------------------- | -------- | ------------------------------------------------------------------------------- |
| Thời hạn payment link | 10 phút  | Tính từ lúc tạo invoice. Mỗi invoice giữ nguyên hạn ban đầu.                    |
| Độ trễ mock provider  | 5 giây   | Tính từ lúc tạo attempt thành công. Attempt đang `pending` giữ độ trễ ban đầu.  |
| Timeout của attempt   | 30 giây  | Tính từ lúc tạo attempt thành công. Gửi lại cùng yêu cầu không đặt lại timeout. |

Backend xét thời điểm thực sự nhận kết quả. Phản hồi hợp lệ đầu tiên đã lưu trước hạn vẫn có hiệu lực dù cập nhật invoice muộn. Nếu chưa nhận được phản hồi hợp lệ trước hạn, attempt chuyển sang `failed` tại mốc timeout. Thành công đến đúng hoặc sau mốc đó được ghi nhận là `Late Success`. Để mô phỏng timeout, đặt độ trễ lớn hơn thời gian chờ.

Khi đã lưu phản hồi đúng hạn nhưng cả hai bản ghi Outbox của attempt đều `FAILED`, worker bắt đầu tính thời gian chờ từ lúc bản ghi thứ hai chuyển sang `FAILED`. Mặc định, lần phục hồi đầu tiên đến hạn sau 60 giây, tối đa 3 lần, cách nhau 60 giây. Số lượt và thời gian chờ cấu hình qua `.env`. Nếu hết lượt vẫn thất bại, giữ cả hai bản ghi `FAILED` để xử lý thủ công. Trong thời gian chờ xử lý thủ công, attempt và invoice vẫn `pending`. Khi người trả hoặc merchant xem trạng thái hay bấm **Làm mới**, API chỉ trả `pending`, không áp dụng phản hồi đã lưu và không khởi động lại phục hồi.

Timeout khi chờ phản hồi request chưa xác định kết quả attempt. Khi gửi lại request này phải giữ key cũ. Quy tắc dùng key mới chỉ áp dụng khi người trả chủ động bắt đầu một lần thanh toán khác được phép.

### 2.3. Nền tảng, bảo mật và bàn giao

- Nền tảng đã thống nhất gồm Nx monorepo, NestJS REST API với class-validator, TypeORM, PostgreSQL và Redis, cùng React, MUI và Axios. Hai ứng dụng nhận cấu hình qua dotenv, có Dockerfile riêng và dùng Docker Compose chung cho môi trường local.
- Đăng nhập bằng email và mật khẩu phải đơn giản và bảo đảm an toàn. Giữ an toàn cho thông tin đăng nhập, bí mật và phiên đăng nhập. Tuân thủ quy tắc bảo vệ dữ liệu nhạy cảm trong [AGENTS.md](AGENTS.md).
- Kiểm tra format, lint và tests qua GitHub Actions. Quy trình release từ `main` sử dụng image riêng tư trên GHCR và triển khai lên K3s tại Waterbase. Ứng dụng phải sử dụng được ở local và trên môi trường công khai.
- Đề bài yêu cầu khởi đầu từ repository trống, cho phép framework starter, khoảng 3–4 giờ làm tập trung và một tuần để nộp. Nhiều AI agent thực hiện song song phần lớn công việc lập trình. Ứng viên quyết định phạm vi và kiểm tra đầu ra. Thiết kế và code được đánh giá về tính đơn giản, rõ ràng.
- Repository công khai có giấy phép mã nguồn mở. Tuân thủ quy định về mã ứng viên, fingerprint, nhật ký từng tác vụ và dấu nhận diện trong commit theo [AGENTS.md](AGENTS.md).
- Bàn giao đường dẫn repository, ứng dụng đang hoạt động, tests/evaluations và `agent-log/`. README nêu phạm vi, cách chạy bằng một lệnh, quyết định chính, lý do chọn cách xác thực, cơ chế mật mã, các đánh đổi, phần có thể cải thiện và những chỗ ứng viên đã can thiệp.

### 2.4. Lịch sử truy vết

Lịch sử ghi mọi thay đổi của invoice, payment link và từng attempt, kể cả hủy, hết hạn, thất bại, timeout, phản hồi lặp, kết quả đến muộn và sự kiện đối soát. Phải phân biệt được các attempt dù invoice quay lại `unpaid` nhiều lần.

Ghi nhận **từng lần retry hợp lệ** và **từng yêu cầu bị từ chối kèm lý do** dù trạng thái không thay đổi. Retry của yêu cầu đã được xử lý không tạo thêm invoice hay attempt. Yêu cầu thanh toán bị từ chối trước khi bắt đầu không tạo attempt.

Mỗi sự kiện ghi lại các thông tin sau khi có liên quan:

- Mã invoice và mã payment attempt.
- Loại sự kiện.
- Trạng thái trước và sau thay đổi.
- Đối tượng thực hiện (merchant, người trả, hệ thống hoặc mock provider).
- Số tiền và loại tiền.
- Mã giao dịch.
- Thời điểm ghi nhận.
- Lý do thay đổi, thất bại hoặc từ chối.

### 2.5. Bộ nhớ đệm Redis

- Bộ nhớ đệm luôn bật cho đọc link công khai và gửi lại yêu cầu tạo invoice hoặc thanh toán. Không thêm cờ bật tắt, phiên bản khóa, khóa chống dồn truy vấn hoặc giới hạn tần suất đăng nhập.
- PostgreSQL quyết định trạng thái và quyền thanh toán. Link công khai chỉ lưu tên merchant, mô tả, số tiền, loại tiền và hạn thanh toán bất biến trong 7 ngày. Trạng thái cuối paid, cancelled, expired được lưu cùng năm trường đó trong 7 ngày. Trạng thái unpaid và pending luôn được đọc trực tiếp sau khi xử lý cập nhật theo quy tắc hiện có.
- Chỉ link đúng định dạng nhưng không tồn tại mới được lưu kết quả không tìm thấy trong 30 giây. Không lưu lỗi kỹ thuật hoặc link sai định dạng.
- Tạo invoice dùng phạm vi merchant. Thanh toán dùng phạm vi toàn hệ thống. Snapshot gửi lại có thời hạn 24 giờ, gồm payloadHash, resultId và rejection. Kết quả thanh toán luôn phản ánh trạng thái hiện tại của attempt. Chỉ lưu quyết định đã commit. Giữ snapshot thanh toán đã chấp nhận khi chờ phản hồi bị timeout.
- Khi Redis lỗi hoặc quá thời gian chờ 50 ms, xử lý qua PostgreSQL. Bản ghi cache không hợp lệ bị loại và yêu cầu quay về PostgreSQL. Mỗi TTL cố định từ lúc ghi, không gia hạn khi đọc. Lỗi ghi cache không làm thất bại giao dịch đã commit. Lỗi ghi audit khi xử lý cache hit phải trả 503. Key trùng nhưng nội dung khác trả 409 và giữ nguyên snapshot.
- Trước khi xóa dữ liệu thử nghiệm có liên quan, chỉ xóa các khóa thuộc phạm vi đó và xác nhận xóa thành công. Nếu không xác nhận được thì dừng thao tác xóa PostgreSQL. Kiểm tra lại sau khi xóa để xử lý các lần ghi cache đến muộn. Không dùng lệnh xóa toàn bộ Redis.

## 3. Tiêu chí nghiệm thu (Acceptance criteria)

### 3.1. Từ đăng ký đến khi nhận thanh toán

| Mã    | Tình huống                                                                                                                           | Kết quả mong đợi                                                                                                                                                                 |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-01 | Đăng ký thiếu tên rồi đăng ký hợp lệ. Đăng nhập trên hai thiết bị. Mở hai tab cùng phiên trên thiết bị đầu, đăng xuất ở một tab.     | Thiếu tên bị từ chối. Đăng nhập được bằng email và mật khẩu. Cả hai tab mất quyền quản lý, JWT cũ bị từ chối. Phiên trên thiết bị kia vẫn hoạt động.                             |
| AC-02 | Merchant A đăng nhập lại. Merchant B thử truy cập trực tiếp invoice, hủy hoặc xem đối soát của A.                                    | A thấy danh sách và trạng thái hiện tại. B bị từ chối mà không biết dữ liệu có tồn tại. B vẫn có quyền như người trả khi mở link công khai.                                      |
| AC-03 | Hai người lần lượt mở và chuyển tiếp link hợp lệ mà không đăng nhập.                                                                 | Cả hai thấy đúng sáu thông tin ở mục 1.1, gồm cả hạn thanh toán. Không thấy email, lịch sử, đối soát hay quyền quản lý.                                                          |
| AC-04 | Tạo invoice lần lượt với `100 VND`, `1.25 USD`, số âm, `100.5 VND` và `1.005 USD`.                                                   | Hai giá trị đầu được chấp nhận. Ba trường hợp sau báo lỗi và không tạo invoice từ giá trị làm tròn.                                                                              |
| AC-05 | Tạo invoice `0 VND` hoặc `0.00 USD`, sao chép và chia sẻ link.                                                                       | Invoice lập tức `paid`. Link cho xem thông tin. Không có attempt, không gọi mock provider và không cho thanh toán thêm.                                                          |
| AC-06 | Xem invoice ngay sau khi tạo và sau khi đã chia sẻ.                                                                                  | Cả hai thời điểm đều không cho sửa. Người trả chỉ có thể thanh toán đủ tổng tiền bằng đúng loại tiền của invoice.                                                                |
| AC-07 | Dùng cấu hình mặc định. Với từng cặp phương thức và loại tiền, chọn **Charge Success** trên một invoice mới có số tiền dương.        | Cả 8 tổ hợp đều hỗ trợ hai nút. Trong khoảng trễ, trạng thái là `pending`. Sau xác nhận, người trả và merchant đều thấy `paid` khi bấm **Làm mới** trên trang của mình.          |
| AC-08 | Với từng tổ hợp ở AC-07, chọn **Charge Fail**. Chờ kết quả khi link còn hạn, bấm **Làm mới** trên tab đã thanh toán rồi mở lại link. | Chỉ tab đã thanh toán báo thất bại sau khi bấm **Làm mới** và cho thử lại. Mở lại link thấy `unpaid` và hai nút thanh toán, không hiện lỗi cũ. Lịch sử ghi một attempt `failed`. |
| AC-09 | Sau AC-08, chủ động thử lại trên cùng link, giữ hoặc đổi phương thức rồi chọn **Charge Success**.                                    | Attempt mới dùng key mới. Invoice chuyển sang `paid` sau xác nhận. Lịch sử giữ được cả hai lần.                                                                                  |
| AC-10 | Đóng trình duyệt hoặc mất mạng khi `pending`, rồi mở lại link.                                                                       | Attempt vẫn tiếp tục. Link phản ánh trạng thái đang xử lý hoặc kết quả hiện tại.                                                                                                 |

### 3.2. Thời hạn, hủy và kết quả đến muộn

| Mã    | Tình huống                                                                                                                    | Kết quả mong đợi                                                                                                                                                  |
| ----- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-11 | Merchant hủy và người trả thanh toán gần như cùng lúc. Kiểm tra cả hai thứ tự ghi nhận.                                       | Hủy trước thì thanh toán bị từ chối. Thanh toán trước thì invoice `pending` và hủy bị từ chối.                                                                    |
| AC-12 | Khi `pending`, thử đổi phương thức và thanh toán từ tab khác. Sau khi hết lượt phục hồi ở mục 2.2, bấm **Làm mới** nhiều lần. | Chỉ xem thông tin và trạng thái. Không thể đổi phương thức, hủy hay tạo attempt thứ hai. Khi chờ xử lý thủ công, API trả `pending`, giữ cả hai Outbox `FAILED`.   |
| AC-13 | Merchant sao chép link ở lần lượt các trạng thái `unpaid`, `pending`, `paid`, đã hủy và `expired`.                            | Mọi link đều xem được thông tin và trạng thái hiện tại. Chỉ `unpaid` còn hạn mới cho bắt đầu thanh toán.                                                          |
| AC-14 | Backend nhận yêu cầu hợp lệ 2 giây trước khi link hết hạn. Mock provider báo thành công sau 5 giây với timeout 30 giây.       | Invoice vẫn `pending` khi link hết hạn, sau đó chuyển sang `paid`.                                                                                                |
| AC-15 | Cùng mốc thời gian như AC-14 nhưng mock provider báo thất bại.                                                                | Attempt là `failed`, invoice là `expired`. Không cho thử lại.                                                                                                     |
| AC-16 | Đặt độ trễ mock lớn hơn timeout. Kiểm tra khi link còn hạn và khi đã hết hạn vào lúc timeout.                                 | Hết thời gian chờ, attempt là `failed`. Invoice lần lượt là `unpaid` hoặc `expired`. Chỉ trường hợp đầu được thử lại. Không cần nút riêng để tạo timeout.         |
| AC-17 | Sau khi A timeout, thành công hoặc thất bại của A đến khi chưa có B, khi B đang `pending` hoặc khi B đã thành công.           | Mỗi phản hồi đều có lịch sử. A vẫn `failed`, không ảnh hưởng B hay invoice. Thành công muộn có mục `Late Success` kèm mã giao dịch. Thất bại muộn chỉ có lịch sử. |

### 3.3. Retry, tính nhất quán và bằng chứng

| Mã    | Tình huống                                                                                                                                                                                                        | Kết quả mong đợi                                                                                                                                                                                                                          |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-18 | Thử tạo invoice thiếu key. Một merchant mất phản hồi khi tạo invoice 1, thử tạo invoice 2 cùng tab trước và sau khi tải lại, rồi bấm **Thử gửi lại**. Thử riêng đăng xuất từ tab khác cùng phiên.                 | Thiếu key bị từ chối. FE báo lỗi, không tự gửi lại, chặn invoice 2 khi chưa rõ kết quả. Gửi lại đúng key và payload trả invoice 1 và link cũ. Sau đó tạo invoice 2 với key mới. Xóa dữ liệu tạm khi có kết quả hoặc đăng xuất cùng phiên. |
| AC-19 | Thử thiếu key. Với lệnh hợp lệ, làm mất phản hồi, khôi phục kết nối rồi bấm **Thử gửi lại**. Kiểm tra thêm HTTP 5xx và timeout.                                                                                   | Thiếu key bị từ chối. FE báo lỗi, không tự gửi lại. Khi bấm, FE giữ nguyên key và payload. Nếu đã có attempt, API trả đúng trạng thái hoặc kết quả của lần đó, kể cả `failed`. Không tạo attempt trùng.                                   |
| AC-20 | Gửi đồng thời hai lệnh cùng key FE và nội dung. Thử thêm lần gửi lại sau hạn khi lệnh gốc còn chờ commit. Dừng worker A sau charge, trước khi lưu phản hồi. Worker B gọi lại cùng `paymentAttemptId` và nội dung. | Lần gửi lại chờ transaction gốc. Khi commit tạo attempt, cả hai nhận cùng attempt, còn `pending` nếu chưa có kết quả. Kiểm tra row lock. B nhận đúng kết quả và mã giao dịch cũ. Đếm riêng số lần gọi và một lần charge.                  |
| AC-21 | Dùng lại key nhưng đổi phương thức hoặc đổi **Charge Success** thành **Charge Fail** hay ngược lại.                                                                                                               | Yêu cầu khác nội dung bị từ chối. Attempt ban đầu và kết quả của nó được giữ nguyên.                                                                                                                                                      |
| AC-22 | A và B đồng thời thanh toán cùng invoice bằng hai key khác nhau. A được ghi nhận trước rồi thất bại khi link còn hạn.                                                                                             | Chỉ A được xử lý. B bị từ chối ngay, không tạo attempt và không tự chạy sau khi A thất bại. B chỉ có thể chủ động thử lại với key mới.                                                                                                    |
| AC-23 | Đối chiếu lịch sử tạo, hủy, hết hạn, thất bại, timeout, thành công, thử lại và các phản hồi đến muộn.                                                                                                             | Mỗi sự kiện truy vết được với các trường liên quan ở mục 2.4. UI không hiển thị lịch sử này. Danh sách đối soát chỉ hiển thị thông tin ở mục 1.5.                                                                                         |
| AC-24 | Người chấm làm theo README ở local và tự đăng ký trên ứng dụng công khai.                                                                                                                                         | Chạy local bằng một lệnh. Trên ứng dụng công khai, người chấm tự hoàn tất luồng tạo, chia sẻ, thất bại, thử lại và xác nhận `paid`. Có đủ bằng chứng bàn giao ở mục 2.3.                                                                  |

### 3.4. Tài khoản, dữ liệu công khai và nội dung invoice

| Mã    | Tình huống                                                                                                                                                                      | Kết quả mong đợi                                                                                                                                                                                                           |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-25 | Đăng ký với tên rỗng, toàn khoảng trắng, tên hợp lệ dài 100 ký tự hoặc tên dài 101 ký tự. Thử lại với email đã đăng ký.                                                         | Trong bốn tên, chỉ tên 100 ký tự được chấp nhận. Email trùng bị từ chối với thông báo “Email đã được sử dụng”.                                                                                                             |
| AC-26 | Đăng nhập sai mật khẩu hoặc nhập email chưa đăng ký.                                                                                                                            | Cả hai lần đều báo “Email hoặc mật khẩu không chính xác” và không cấp quyền quản lý.                                                                                                                                       |
| AC-27 | JWT của A hết hạn khi chưa rõ kết quả tạo invoice. Người trả mở link. Cùng tab, B đăng nhập, tạo invoice rồi đăng xuất. A đăng nhập lại.                                        | B tạo được invoice riêng, không thấy hay gửi lại yêu cầu của A. A phải xác định kết quả cũ trước khi tạo mới. **Thử gửi lại** dùng key và payload gốc, không tự gửi. Link công khai vẫn hoạt động theo trạng thái invoice. |
| AC-28 | Mở link sai định dạng, không tồn tại hoặc bị sửa thành link không hợp lệ.                                                                                                       | Cả ba trường hợp đều báo “Payment link không tồn tại hoặc không hợp lệ”. Không có dữ liệu merchant, invoice hay quyền thanh toán.                                                                                          |
| AC-29 | Nhập mô tả rỗng, chỉ có khoảng trắng, 255 hoặc 256 ký tự có nội dung.                                                                                                           | Trong các trường hợp trên, chỉ mô tả 255 ký tự hợp lệ.                                                                                                                                                                     |
| AC-30 | Trên FE, tạo invoice với `100.00 VND`, `1.000 USD`, `1.25 USD` và `1234.5 USD`. Đối chiếu request, response, dữ liệu lưu và giao diện.                                          | FE chỉ cho chọn VND và USD. API nhận và trả `"100"`, `"100"`, `"125"`, `"123450"` tương ứng. DB lưu 100 đồng, 100 cent, 125 cent, 123450 cent. UI hiển thị `100.00`, `1.00`, `1.25`, `1234.50` kèm loại tiền.              |
| AC-31 | Trên FE, thử `100.01 VND`, `1.001 USD`, `1e5`, `1.25e2`. Gửi trực tiếp API chuỗi `"1234.5"` hoặc số JSON `123450`. Thử ngưỡng `BIGINT` và vượt một đơn vị cho cả hai loại tiền. | FE từ chối sai độ chính xác và ký hiệu khoa học. API từ chối sai kiểu hoặc định dạng. Tại ngưỡng, lưu và hiển thị chính xác. Vượt ngưỡng thì báo số tiền vượt giới hạn hỗ trợ và không tạo invoice. Không làm tròn.        |

### 3.5. Thời gian và thao tác lặp

| Mã    | Tình huống                                                                                                                                                                                                 | Kết quả mong đợi                                                                                                                                                                                                                    |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-32 | Link hết hạn 10:10:00.000. Thử ba lệnh mới độc lập trước hạn 1 ms, đúng hạn và sau hạn 1 ms. Với lệnh gốc trước hạn bị rollback do API dừng, gửi lại cùng key và payload sau hạn, trước hoặc sau rollback. | Chỉ lệnh mới trước hạn đủ điều kiện. Nếu giao dịch còn mở, lần gửi lại chờ. Sau rollback, từ chối vì hết hạn, không tạo attempt. Invoice `unpaid` chuyển `expired` nếu không còn lệnh hợp lệ khác trước hạn. Nếu commit, xem AC-20. |
| AC-33 | Tạo attempt thành công sau khi chờ khóa 10 giây. Với timeout 30 giây, kiểm tra thành công sau `25`, `29.999`, `30.000` và `30.001` giây kể từ lúc tạo thành công trên bốn invoice độc lập.                 | Hai lần đầu chuyển invoice sang `paid`. Hai lần sau đều timeout, attempt `failed` và có `Late Success`. Trạng thái invoice theo AC-16.                                                                                              |
| AC-34 | Đổi hạn link từ 10 lên 30 phút, đồng thời đổi delay và timeout khi A đang `pending`.                                                                                                                       | Invoice cũ giữ hạn 10 phút, invoice mới có hạn 30 phút. A giữ cả hai giá trị cũ. Attempt mới dùng cả hai giá trị mới, kể cả trên invoice cũ còn hạn.                                                                                |
| AC-35 | Hủy một invoice `unpaid` còn hạn rồi hủy lại. Thử hủy invoice `paid` hoặc `expired`.                                                                                                                       | Chỉ lần hủy đầu thay đổi trạng thái. Hủy lại trả về trạng thái đã hủy. Hai trường hợp cuối bị từ chối với lý do tương ứng, giữ nguyên trạng thái.                                                                                   |
| AC-36 | Cùng merchant gửi đồng thời hai yêu cầu tạo invoice giống nhau và cùng key. Sau đó dùng lại key đó với nội dung khác.                                                                                      | Hai yêu cầu đầu cùng nhận một invoice và một link khi hoàn tất. Yêu cầu khác nội dung bị từ chối.                                                                                                                                   |
| AC-37 | Cùng merchant dùng hai key cho hai invoice giống nội dung. Một merchant khác dùng lại một trong hai key đó.                                                                                                | Ba invoice độc lập có ba link riêng, mỗi merchant chỉ quản lý invoice của mình.                                                                                                                                                     |
| AC-38 | Dùng lại key thanh toán của invoice A cho invoice B, kể cả khi thuộc hai merchant khác nhau.                                                                                                               | Từ chối yêu cầu cho B, không tạo attempt cho B và không thay đổi A.                                                                                                                                                                 |
| AC-39 | Gửi lại đúng yêu cầu của A đã `failed` khi B đang `pending`, rồi kiểm tra **Thử gửi lại** trên tab A sau khi B thành công.                                                                                 | Cả hai lần API đều trả `failed` của A. Invoice lần lượt vẫn là `pending` và `paid`. Khi invoice đã `paid`, tab A chỉ hiển thị invoice đã thanh toán, không báo lỗi cũ và không cho thanh toán thêm. Không tạo attempt mới.          |

### 3.6. Đối soát, truy vết và đánh giá

| Mã    | Tình huống                                                                                                                                                       | Kết quả mong đợi                                                                                                                                                                                                                  |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC-40 | Mock provider gửi lại cùng kết quả cho cùng attempt và cùng mã giao dịch, kể cả kết quả đã có trong danh sách đối soát.                                          | Mỗi phản hồi lặp chỉ ghi lịch sử. Không thêm mục đối soát và không thay đổi trạng thái.                                                                                                                                           |
| AC-41 | Cùng attempt và cùng mã giao dịch báo thất bại rồi báo thành công. Kiểm tra cả thứ tự ngược lại.                                                                 | Thành công sau thất bại được ghi lịch sử và lưu riêng là `Late Success`. Thất bại sau thành công chỉ ghi lịch sử. Giữ nguyên kết quả đã chốt và trạng thái invoice.                                                               |
| AC-42 | Một attempt đã đưa invoice sang `paid`. Mock provider báo thành công lần nữa cho cùng attempt với mã giao dịch khác.                                             | Invoice vẫn `paid`. Giao dịch thứ hai có lịch sử và một mục `Potential Duplicate Payment` riêng với mã giao dịch thứ hai.                                                                                                         |
| AC-43 | Merchant mở danh sách có cả hai lý do đối soát.                                                                                                                  | Merchant chỉ thấy các mục của mình, đủ bảy nhóm thông tin ở mục 1.5, chỉ được xem. Không có thao tác xử lý hoặc hoàn tiền.                                                                                                        |
| AC-44 | Gửi lại nhiều lần các yêu cầu tạo invoice và thanh toán đã được ghi nhận. Gửi thêm các yêu cầu bị từ chối vì `pending`, hết hạn hoặc khác nội dung với cùng key. | Lịch sử phân biệt được từng lần retry và từng lần từ chối kèm lý do. Không có thêm invoice hoặc attempt.                                                                                                                          |
| AC-45 | Đối chiếu các bằng chứng đánh giá của ứng viên với yêu cầu trong đề gốc.                                                                                         | Có căn cứ đánh giá độ chính xác của tiền và việc không dùng số thực dấu phẩy động, retry an toàn, khả năng truy vết, tính đơn giản và bảo mật khi đăng nhập, độ rõ ràng của thiết kế và code, cách kiểm tra đầu ra của các agent. |

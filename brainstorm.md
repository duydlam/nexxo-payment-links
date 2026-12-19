<!-- nexxo-fp: 976713df -->

# Brainstorm: Payment Links

## Mục đích và giới hạn

Phân tích đề bài, nhận diện điều đã rõ, câu hỏi còn mở và tình huống cần thảo luận trước khi quyết định phạm vi nghiệp vụ. Tài liệu không đưa ra giải pháp, kiến trúc, mô hình dữ liệu, API, thuật toán hoặc kế hoạch triển khai.

Nguồn: bản đề **Technical Lead, Core Technology | Nexxo Ventures** do người dùng cung cấp, phần **The Technical Test**. Các câu hỏi bên dưới là nội dung brainstorm, chưa phải yêu cầu đã được xác nhận.

## Checklist của lần brainstorm này

- [x] Đọc lại đề gốc và quy định trong `AGENTS.md`.
- [x] Ghi nhận yêu cầu bắt buộc của đề.
- [x] Tách câu hỏi mở khỏi yêu cầu đã rõ.
- [x] Liệt kê tình huống nghiệp vụ và điểm cần có bằng chứng đánh giá.
- [x] Rà soát để không đưa hướng giải quyết hoặc tự chốt phạm vi.

## 1. Đề Payment Links thực sự nói gì?

> A merchant creates an invoice, shares a payment link, and sees it marked as paid.

Ba kết quả được mô tả rõ:

1. Merchant tạo được một invoice.
2. Merchant chia sẻ được payment link.
3. Merchant thấy invoice được đánh dấu đã thanh toán.

Đề chưa mô tả người thanh toán thao tác như thế nào, tiền có thực sự được chuyển hay không, hoặc điều kiện nào đủ để invoice được coi là đã thanh toán. Đây là khoảng trống cần làm rõ, không phải quyền mặc định chọn một hành vi.

## 2. Ràng buộc chung của bài test

| Nội dung              | Yêu cầu được nêu trong đề                                                                                |
| --------------------- | -------------------------------------------------------------------------------------------------------- |
| Sản phẩm              | Có frontend và backend; triển khai để người đánh giá có thể sử dụng.                                     |
| Phạm vi và thời gian  | Ứng viên tự xác định phạm vi; khoảng 3–4 giờ làm tập trung; có một tuần để nộp.                          |
| Authentication        | Bắt buộc có xác thực; giải thích lựa chọn cách đăng nhập và các đánh đổi.                                |
| Bảo mật xác thực      | Lưu credentials, secrets và sessions an toàn; giải thích cơ chế mật mã được sử dụng.                     |
| Trải nghiệm đăng nhập | Đơn giản cho người dùng mà không làm yếu bảo mật.                                                        |
| Tiền                  | Không dùng số thực dấu phẩy động cho số tiền; retry an toàn; có bản ghi của mọi thay đổi.                |
| Cách làm              | Bắt đầu từ repository trống; được dùng framework starter; nhiều AI agents làm song song phần lớn code.   |
| Công khai             | Repository public, có giấy phép open source.                                                             |
| Hồ sơ bàn giao        | Link repository, link web app, README nêu scope, chạy bằng một lệnh và các quyết định chính.             |
| Bằng chứng            | Evaluations/tests kiểm tra code của agents; thư mục `agent-log`; README ghi nơi ứng viên phải can thiệp. |
| Quy tắc agents        | Candidate code 16 chữ số hợp lệ theo Luhn; fingerprint file, task log và dấu nhận diện trong commit.     |

Các kỳ vọng rộng trong mô tả vị trí tuyển dụng không tự động trở thành tính năng bắt buộc của bài Payment Links. Phạm vi đánh giá trực tiếp của bài test gồm cách giới hạn công việc, điều phối agents, tính đúng đắn của tiền, xác thực, sự đơn giản và khả năng chạy xuyên suốt.

## 3. Người tham gia và điều cần hiểu

| Góc nhìn        | Điều đã rõ                                                                | Câu hỏi mở                                                                                              |
| --------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Merchant        | Tạo invoice, chia sẻ link, thấy kết quả paid.                             | Merchant là cá nhân hay tổ chức? Một tài khoản đại diện cho ai? Ai được xem hoặc thay đổi invoice?      |
| Người nhận link | Link được chia sẻ cho một người nhận; đề chưa mô tả vai trò này chi tiết. | Người nhận có phải người trả tiền? Có cần đăng nhập? Link có thể được chuyển tiếp cho người khác không? |
| Người đánh giá  | Cần có app live để đăng ký và sử dụng.                                    | Họ cần tự trải nghiệm những bước nào để xác nhận toàn bộ luồng?                                         |

## 4. Câu hỏi về invoice

- Invoice cần thể hiện những thông tin nghiệp vụ nào để người nhận hiểu mình đang trả cho ai và vì điều gì?
- Số tiền do ai xác định? Người trả có được thay đổi số tiền không?
- Invoice thuộc một người nhận cụ thể hay bất kỳ ai có link đều có thể thanh toán?
- Invoice có thời hạn không? Nếu có, thời điểm hết hạn được hiểu theo quy tắc nào?
- Merchant có được chỉnh sửa hoặc hủy sau khi đã chia sẻ link không?
- Nếu nội dung thay đổi khi người trả đang xem, thông tin nào được xem là thỏa thuận thanh toán?
- “Invoice” trong bài test mang nghĩa yêu cầu thanh toán đơn giản hay có yêu cầu về hóa đơn pháp lý? Đề chưa xác định điều này.

## 5. Câu hỏi về ý nghĩa của “paid”

- “Paid” xác nhận điều gì: một thao tác demo, một thông báo thanh toán hay việc tiền đã được nhận?
- Bài test yêu cầu giao dịch thật hay mô phỏng? Mức độ mô phỏng nào được chấp nhận?
- Ai hoặc nguồn thông tin nào có thẩm quyền xác nhận việc thanh toán?
- Người trả và merchant có cần thấy kết quả cùng thời điểm không? Độ trễ chấp nhận được là bao nhiêu?
- Khi kết quả chưa rõ, merchant và người trả cần hiểu tình trạng hiện tại như thế nào?
- Sau khi đã paid, có tình huống nào được phép thay đổi kết quả không?
- Thanh toán thiếu, thanh toán thừa, trả nhiều lần, hoàn tiền và tranh chấp có nằm trong phạm vi không? Đề không yêu cầu rõ các khả năng này.

## 6. Câu hỏi về tiền và khả năng truy vết

- Hỗ trợ loại tiền tệ nào? Quy tắc về đơn vị nhỏ nhất và số chữ số thập phân là gì?
- Số tiền bằng không, số âm, số quá lớn hoặc sai định dạng phải được hiểu ra sao về mặt nghiệp vụ?
- Có phí, thuế hoặc chênh lệch giữa số tiền người trả trả và merchant nhận không?
- Một thao tác bị gửi lại được xem là cùng một yêu cầu hay một yêu cầu mới trong những điều kiện nào?
- “A record of every change” bao gồm những thay đổi nào? Ai cần được xem lịch sử đó?
- Khi có bất đồng về kết quả, những sự kiện và thông tin nào cần đủ rõ để giải thích điều đã xảy ra?

## 7. Câu hỏi về xác thực và quyền truy cập

- Những ai bắt buộc phải có tài khoản: merchant, người trả hay cả hai?
- Một người dùng cần chứng minh danh tính ở bước nào trong hành trình?
- Người có link được phép biết những thông tin nào về merchant, invoice và người trả?
- Người có link có được xem lịch sử thay đổi hoặc kết quả sau khi đã thanh toán không?
- Merchant này có được nhìn thấy invoice của merchant khác trong bất kỳ trường hợp nào không?
- Khi phiên đăng nhập kết thúc giữa một thao tác, người dùng cần biết điều gì về kết quả thao tác đó?
- Phạm vi đánh giá xác thực có bao gồm đăng xuất, khôi phục quyền truy cập và quản lý phiên không?

## 8. Tình huống cần thảo luận

Các tình huống dưới đây dùng để phát hiện yêu cầu còn thiếu. Chúng chưa quy định kết quả mong đợi hoặc cơ chế xử lý.

| Tình huống                                             | Điều cần làm rõ                                                             |
| ------------------------------------------------------ | --------------------------------------------------------------------------- |
| Merchant tạo invoice và chia sẻ link                   | Người nhận cần biết gì để tin rằng nội dung thanh toán là đúng?             |
| Người nhận mở link không tồn tại                       | Có thể cung cấp thông tin gì mà không tiết lộ dữ liệu ngoài quyền truy cập? |
| Người nhận mở lại link đã paid                         | Còn hành động nào hợp lệ? Người nhận cần thấy thông tin nào?                |
| Hai người cùng mở và thanh toán một invoice            | Một invoice có thể được thanh toán bởi bao nhiêu người hoặc bao nhiêu lần?  |
| Người dùng bấm lại vì chưa thấy phản hồi               | Khi nào một thao tác lặp được coi là cùng một ý định thanh toán?            |
| Mạng ngắt sau khi người dùng xác nhận                  | Người dùng có thể chắc chắn điều gì về kết quả tại thời điểm đó?            |
| Merchant sửa hoặc hủy khi người trả đang thao tác      | Ý định nào còn hợp lệ và mốc thời gian nào quyết định điều đó?              |
| Người dùng sửa số tiền hoặc thông tin trên trình duyệt | Giá trị nào được công nhận về mặt nghiệp vụ?                                |
| Người dùng truy cập invoice không thuộc quyền của mình | Ranh giới thông tin và hành động được phép là gì?                           |
| Kết quả thanh toán đến muộn hoặc mâu thuẫn             | Ai có thẩm quyền xác định kết quả cuối cùng?                                |

## 9. Câu hỏi để chốt phạm vi trước khi giải bài

1. Người đánh giá cần trải nghiệm một khoản thanh toán thật hay một luồng mô phỏng?
2. Chính xác điều gì khiến invoice được coi là paid, và ai xác nhận điều đó?
3. Ai cần đăng ký, đăng nhập và có quyền thực hiện từng hành động?
4. Quy tắc về số tiền, tiền tệ và số lần thanh toán của một invoice là gì?
5. Invoice có được sửa, hủy hoặc hết hạn sau khi chia sẻ không?
6. Những gì cần được ghi nhận trong lịch sử thay đổi để đáp ứng đề?
7. Những khả năng nào được xác nhận thuộc phạm vi và những khả năng nào được để ngoài phạm vi 3–4 giờ?

Chưa có câu trả lời nào được mặc định trong tài liệu này.

## 10. Bằng chứng cần xác định khi yêu cầu đã rõ

- Người đánh giá có thể theo dõi hành trình từ tạo invoice, chia sẻ link đến merchant nhìn thấy kết quả paid.
- Có căn cứ đánh giá tính đúng đắn của số tiền, thao tác lặp và lịch sử thay đổi theo các quy tắc đã thống nhất.
- Có căn cứ đánh giá xác thực và quyền truy cập, bao gồm cả các thao tác không được phép.
- Kết quả hiển thị cho merchant và người trả phù hợp với ý nghĩa nghiệp vụ đã chốt.
- README phân biệt rõ phạm vi thực hiện, giới hạn, các đánh đổi và phần có thể bổ sung khi có thêm thời gian.
- Tests/evaluations và agent logs cho thấy ứng viên đã kiểm tra đầu ra của agents như thế nào.

Đây là các mục tiêu đánh giá rút ra từ đề và các câu hỏi mở, chưa phải thiết kế test hay tiêu chí nghiệm thu chi tiết.

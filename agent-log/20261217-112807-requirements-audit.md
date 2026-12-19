<!-- nexxo-fp: 2be9bfd0 -->

# Audit phạm vi Payment Links

- Công cụ và model dùng để audit là Codex / GPT-6.3 Astra.
- Nhiệm vụ là đối chiếu `requirements.md` với phần The Technical Test trong đề Nexxo, các quyết định chốt scope và những tình huống trong `brainstorm.md`.
- Tệp tạo trong tác vụ là `agent-log/20261217-112807-requirements-audit.md`.
- Đã đọc 24 tiêu chí, đối chiếu từng nhóm quyết định, kiểm tra các tình huống chồng lấn, số thứ tự AC, fingerprint và tính hợp lệ theo Luhn của mã ứng viên. Đây là đánh giá tài liệu. Các dòng tham chiếu bên dưới thuộc bản `requirements.md` tại thời điểm audit.

## Đối chiếu đề gốc

| Nội dung trong đề                            | Bằng chứng trong tài liệu               | Nhận xét                                                                                                                                                                                     |
| -------------------------------------------- | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Payment Links, dòng 148                      | Mục 1.1–1.4, AC-02, AC-03, AC-07, AC-24 | Đủ hành trình tạo, chia sẻ, thanh toán và merchant thấy paid. Đề cho ứng viên tự chọn phạm vi và không bắt buộc chuyển tiền thật.                                                            |
| Authentication, dòng 152–159 và 210          | Dòng 13–17, 103, 107 và AC-01–03        | Có lựa chọn đăng nhập, bảo vệ thông tin, giải thích mật mã và đánh đổi. Yêu cầu đăng nhập đơn giản mà vẫn an toàn chưa được nêu rõ. Các AC mới kiểm một phần hành vi xác thực và phân quyền. |
| Money, dòng 166 và 209                       | Dòng 21–30, 71–86, AC-04–06, AC-18–23   | Đã nêu độ chính xác, retry an toàn và lịch sử thay đổi. Các ví dụ số tiền nhỏ trong AC-04 không đủ chứng minh ràng buộc cấm dùng số thực dấu phẩy động.                                      |
| Quy trình và bàn giao, dòng 141–143, 161–204 | Dòng 102–107, AC-24 và AGENTS.md        | Có phạm vi, thời gian, agent song song, giấy phép, bản chạy công khai, README, chạy một lệnh, đánh giá và nhật ký. AC-24 dẫn chiếu toàn bộ mục 2.3.                                          |
| Tiêu chí đánh giá, dòng 206–212              | Dòng 105–107 và AC-24                   | Có luồng xuyên suốt. Độ đơn giản và rõ ràng của thiết kế, code là tiêu chí chấm riêng của đề, chưa được nêu trực tiếp.                                                                       |

## Các điểm có thể dẫn đến kết quả nghiệp vụ khác nhau

1. **Mốc hết hạn.** Câu 15 dùng thời điểm người trả bấm. Dòng 50 dùng thời điểm được ghi nhận. AC-14–15 chỉ mô tả lúc bắt đầu. Bấm ở giây 599 nhưng được ghi nhận ở giây 601 là trường hợp có hai cách hiểu. Quy tắc ghi nhận trước ở câu 40 chỉ chốt thứ tự giữa hủy và thanh toán.
2. **Kết quả cũ đến muộn.** Dòng 55 áp dụng chung cho thất bại, dòng 56 và AC-17 chỉ xét thành công muộn sau timeout. Khi A timeout, B đã pending hoặc paid rồi kết quả thất bại của A mới tới, chưa rõ quy tắc nào áp dụng. Trường hợp B đã paid còn xung đột với tính cuối cùng ở dòng 58 nếu áp dụng máy móc dòng 55.
3. **Hai người thanh toán đồng thời.** AC-22 chỉ giới hạn số attempt xử lý cùng lúc và số lần thành công. Nếu yêu cầu thứ hai tự bắt đầu ngay khi lần đầu thất bại, AC-22 riêng lẻ vẫn có thể đạt trong khi vi phạm yêu cầu chủ động thử lại ở dòng 40, 79 và câu 41.
4. **Retry tạo invoice.** Dòng 72 và AC-18 ghi đúng trường hợp gửi lại sau mất phản hồi. Chưa phân biệt hai lần tạo có chủ đích với cùng mô tả, số tiền và tiền tệ, hoặc hai lần gửi khi lần đầu chưa có kết quả.
5. **Phạm vi key.** Dòng 77–81, AC-19–21 chưa xác định kết quả khi hai invoice khác nhau dùng cùng key. Cũng chưa có ca gửi lại key của A đã failed khi B đang pending hoặc invoice đã paid. Kết quả riêng của A và trạng thái hiện tại của invoice lúc này khác nhau.

## Tình huống còn thiếu tiêu chí cụ thể

- Dòng 45–58, 94–98 và AC-14–17 chưa xét đúng thời điểm link hết hạn, kết quả về đúng giây timeout, phản hồi lặp hoặc trái ngược nhau của cùng attempt. Việc đổi thời gian cấu hình chưa có tiêu chí cho link hoặc attempt đã tồn tại.
- Dòng 14–16, 29, 58 và AC-05 chưa chốt khả năng sao chép link của invoice 0 đồng đã paid ngay từ lúc tạo. AC-13 nói về mở lại link đã có. Dòng 21 và AC-06 chỉ ràng buộc sửa invoice sau khi chia sẻ. Quyền sửa trước lần chia sẻ đầu tiên chưa được xác định.
- AC-01–03, AC-13 chưa xét sai mật khẩu, email đăng ký trùng, phiên hết hạn giữa thao tác, link không tồn tại, quyền truy cập trực tiếp thông tin quản lý từ người giữ link hoặc dữ liệu riêng tư ngoài các trường công khai.
- AC-04–06 chưa xét số rất lớn, số thập phân vượt độ chính xác chỉ bằng chữ số 0, loại tiền ngoài VND/USD, số tiền cao hơn tổng tiền hay đổi loại tiền lúc thanh toán. Không có hạn mức nghiệp vụ là quyết định đã chốt.
- AC-11–13 chưa kiểm trực tiếp yêu cầu hủy lặp lại hoặc hủy khi invoice đã paid hay expired. AC-23 yêu cầu truy vết nhưng chưa nói bằng chứng lịch sử nào đủ để xác định thứ tự các hành động đồng thời.
- Mục 2.3 tóm tắt nền tảng. Những yêu cầu setup trước đó như JWT request context, Terminus cho PostgreSQL/Redis, công cụ kiểm tra trước commit, quyền chỉ đọc khi kéo image và bằng chứng ảnh chụp chưa được liệt kê đầy đủ ở đây. Đây là khác biệt về độ bao phủ của tài liệu, chưa phải kết luận về hệ thống đang chạy.

Các tình huống còn mở trong bản audit là nhận xét về phạm vi và khả năng nghiệm thu. Chúng chưa được người dùng chốt thành yêu cầu mới.

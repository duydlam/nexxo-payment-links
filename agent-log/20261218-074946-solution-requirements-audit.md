<!-- nexxo-fp: 8929938a -->

# Audit thiết kế Payment Links so với yêu cầu đã chốt

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.
- Nhiệm vụ là tìm phần thiếu, mâu thuẫn và tình huống biên trong [solution.md](../solution.md) so với [requirements.md](../requirements.md). Từng quyết định còn mở sẽ được hỏi riêng.
- Chỉ tạo `agent-log/20261218-074946-solution-requirements-audit.md`. Giữ nguyên hai tài liệu gốc và mã ứng dụng.
- Đọc các quy tắc nghiệp vụ, ràng buộc kỹ thuật, từng AC và các luồng thiết kế. Kiểm tra tham chiếu, định dạng và fingerprint. Các tình huống dưới đây là phân tích trên tài liệu, chưa phải kết quả chạy ứng dụng.

## Phạm vi kiểm tra

Mục 8 của thiết kế tham chiếu mỗi AC từ 01 đến 45 đúng một lần. Bảng sau phân biệt nội dung đã mô tả với các điểm còn thiếu. Số dòng ứng với phiên bản kiểm tra có tiền tố SHA-256 `2a4c5b6c9fc4` cho yêu cầu và `7cceaa6ae8a6` cho thiết kế.

| AC           | Đã mô tả trong thiết kế                                                                                  | Cần kiểm tra thêm                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 01–03, 25–28 | Đăng ký, hết phiên, logout theo thiết bị, quyền merchant, sáu trường công khai và lỗi link không hợp lệ. | Phân biệt kết quả riêng của tab đã gửi lệnh với thông tin công khai khi mất phản hồi, xem điểm 7. |
| 04–06, 29–31 | Tiền dạng chuỗi, đơn vị nhỏ nhất, số 0, độ chính xác, nội dung bất biến.                                 | Điểm 9 về thông báo vượt khả năng lưu trữ.                                                        |
| 07–10        | Bốn phương thức, hai tiền tệ, Làm mới thủ công, thử lại, mở lại link không hiện lỗi cũ.                  | Điểm 7 về mất phản hồi đầu tiên.                                                                  |
| 11–17, 32–35 | Hủy, hạn link, timeout, cấu hình cố định theo từng invoice và attempt.                                   | Điểm 1, 2, 4, 5 và 8 về thứ tự sự kiện, phục hồi và kiểm tra mốc thời gian.                       |
| 18–22, 36–39 | Phạm vi key, xung đột nội dung, khóa dòng, trả lại kết quả của attempt cũ.                               | Điểm 5, 6 và 7 về tính duy nhất của lệnh mock, thiếu key và retry khi mất phản hồi.               |
| 23, 40–44    | Lịch sử, từ chối, phản hồi lặp, hai nhóm giao dịch đối soát và giới hạn theo merchant.                   | Điểm 2, 3 và 4 về audit hết hạn, thứ tự phản hồi và phản hồi muộn chưa được áp dụng.              |
| 24, 45       | Dự kiến chạy một lệnh, kiểm tra bản công khai và ghi bằng chứng đánh giá.                                | Điểm 10 về phạm vi bàn giao và bằng chứng.                                                        |

## Các tình huống có thể làm sai kết quả

### 1. Phản hồi đúng hạn còn đang được lưu

[AC-33](../requirements.md#L206) dùng thời điểm backend nhận kết quả. [Bước tiếp nhận](../solution.md#L235) và [ví dụ ghi DB muộn](../solution.md#L384) chưa phân biệt hai tình huống.

- Phản hồi đã commit ở giây 29,999 và chỉ phần cập nhật invoice hoàn tất ở giây 35. Thiết kế đã xử lý được.
- Backend nhận thành công ở giây 29,999 nhưng transaction lưu phản hồi tới giây 35 mới commit. Ở giây 30, API hoặc worker có thể chưa thấy phản hồi, kết luận timeout rồi cho phép attempt B. Khi phản hồi xuất hiện, quy tắc giữ nguyên attempt đã kết thúc xung đột với AC-33. Cần phân biệt cả trường hợp transaction tiếp nhận bị rollback.

### 2. Hết hạn khi không có attempt hoặc khi request còn chờ khóa

[Mục 1.4](../requirements.md#L54) và [AC-32](../requirements.md#L205) yêu cầu xét thời điểm backend nhận request. [Sơ đồ](../solution.md#L124) có `unpaid → expired`, còn [lịch quét](../solution.md#L163) chỉ mô tả Outbox và attempt quá hạn. Invoice chưa ai thanh toán có thể không có cả hai. Chưa rõ khi nào ghi sự kiện hết hạn nếu không ai mở lại link.

Một request đến trước hạn 1 ms nhưng lấy được khóa sau khi bên khác ghi `expired`. [Thiết kế](../solution.md#L362) yêu cầu bảo vệ request hợp lệ, đồng thời coi `expired` là trạng thái cuối. Chưa mô tả cách phân xử để giữ được cả hai điều kiện.

### 3. Phản hồi trái ngược được xử lý ngược thứ tự nhận

[AC-40 đến AC-42](../requirements.md#L218) phân biệt theo thứ tự phản hồi. [Mục 7](../solution.md#L388) chỉ so với phản hồi đã xử lý. Nếu đã lưu thất bại ở giây 5 rồi thành công cùng mã ở giây 6, nhưng xử lý thành công trước, invoice có thể thành `paid` thay vì giữ attempt `failed` và ghi `Late Success`. Cần xét cả hai phản hồi có cùng thời điểm nhận và hai giao dịch thành công khác mã.

### 4. Phản hồi muộn đã lưu nhưng hết lượt xử lý

[AC-17](../requirements.md#L175) yêu cầu đối soát thành công muộn dù đã có attempt khác. Nếu phản hồi muộn đã lưu nhưng bước ghi audit và đối soát lỗi đến hết retry, [Outbox dừng tại FAILED](../solution.md#L317). [Phục hồi](../solution.md#L335) tập trung vào attempt còn `pending`. Attempt đã timeout có thể không còn đường hoàn tất đối soát. Ngoài ra, sơ đồ ở dòng 225 chỉ minh họa phục hồi timeout đã `FAILED`, trong khi phần mô tả còn xét tác vụ chưa chạy. Trạng thái cuối của tác vụ timeout chưa chạy hoặc đang được giữ cần rõ khi API tự kết thúc attempt do timeout.

### 5. Một lệnh mock khi worker dừng giữa chừng

[AC-20](../requirements.md#L183) đòi một lần gọi mock. [Luồng nhận việc](../solution.md#L197) kiểm tra phản hồi đã lưu. Nếu mock đã thực thi nhưng phản hồi chưa commit, worker tiếp quản chưa có bằng chứng phân biệt với trường hợp chưa gọi. Mã giao dịch ổn định và một lần chuyển sang `paid` chưa đủ chứng minh số lần gọi. Cần xác định ranh giới của một lần gọi trong mô phỏng.

## Thiếu chi tiết hoặc bằng chứng

6. **Thiếu idempotency key.** [AC-18 và AC-19](../requirements.md#L181) bắt buộc từ chối cả tạo invoice và thanh toán khi thiếu key. [Mục 5](../solution.md#L146) mô tả nhánh có key hợp lệ, chưa ghi rõ nhánh thiếu key, không tạo dữ liệu nghiệp vụ và ghi audit lý do. Yêu cầu đã rõ.
7. **Mất phản hồi đầu tiên.** [Tham chiếu của tab](../solution.md#L87) và [retry cùng key](../solution.md#L142) chưa mô tả cách tab lấy lại quyền xem kết quả khi backend đã commit nhưng phản hồi đầu tiên bị mất. Cần phân biệt gửi lại đúng yêu cầu với bấm Làm mới, nhất là khi A thất bại và B đã bắt đầu. Tương tự, chưa rõ cách giữ key tạo invoice qua lần tải lại trang khi merchant chưa biết kết quả.
8. **Delay và thời điểm phản hồi.** [Ví dụ mở đầu](../solution.md#L9) đúng nếu mock thật sự phản hồi ở giây 603. Với các lượt quét ở giây 600 và 605, tại giây 603 kết quả có thể vẫn là `pending` theo [mục 6](../solution.md#L172). [AC-34](../requirements.md#L207) kiểm tra đổi hạn link, delay và timeout. Đổi riêng interval như ở [mục 8](../solution.md#L413) chưa kiểm tra đủ ba tham số.
9. **Giới hạn lưu trữ.** [AC-31](../requirements.md#L199) yêu cầu thông báo riêng khi số tiền vượt giới hạn hỗ trợ. [Mục 4](../solution.md#L110) gộp với các lỗi tiền khác. Chưa có ví dụ sát ngưỡng lưu trữ chính xác. Không có yêu cầu đặt trần nghiệp vụ.
10. **Bàn giao.** [Mục 2.3](../requirements.md#L122) rộng hơn [bảng đánh giá](../solution.md#L416). Chưa chỉ rõ bằng chứng chạy local một lệnh gồm cả worker và migration, release từ main với image riêng tư, kiểm tra phiên bản API và worker, giấy phép, nhật ký agent, nội dung README về mật mã và các can thiệp của ứng viên. Đây là khoảng trống trong kế hoạch kiểm chứng. Audit này không kết luận repo hay VPS thiếu các thành phần đó.

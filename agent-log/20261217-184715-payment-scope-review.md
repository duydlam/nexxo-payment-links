<!-- nexxo-fp: dc66d8d8 -->

# Đối chiếu 41 câu trả lời sau audit Payment Links

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.3 Astra.
- Cập nhật `requirements.md` theo phạm vi đã chốt và tạo nhật ký `agent-log/20261217-184715-payment-scope-review.md`.
- Đã đối chiếu phần The Technical Test của đề Nexxo, audit trước và 41 câu trả lời với quy tắc nghiệp vụ, ràng buộc và tiêu chí nghiệm thu. Đã kiểm tra fingerprint, định dạng, số thứ tự và tham chiếu chéo. Phạm vi kiểm tra là tài liệu.
- Các tình huống được rà chéo gồm thời hạn link và timeout của attempt, gửi lại yêu cầu cũ và bắt đầu thanh toán mới, phản hồi trùng và kết quả mâu thuẫn, quyền xem đối soát và lịch sử riêng tư.
- Câu 20 rút lại giả định người trả có quyền sửa invoice. Câu 24 giới hạn lựa chọn trên FE. Cả hai được đối chiếu với phạm vi đã có.

| Câu | Nội dung                                   | Tiêu chí            |
| --- | ------------------------------------------ | ------------------- |
| 1   | Mốc backend nhận yêu cầu                   | AC-32               |
| 2   | Kết quả muộn sau timeout                   | AC-17, AC-41        |
| 3   | Từ chối ngay yêu cầu mới trong lúc pending | AC-22               |
| 4   | Key tạo invoice và nội dung                | AC-18, AC-36, AC-37 |
| 5   | Key thanh toán trên toàn hệ thống          | AC-38               |
| 6   | Gửi lại attempt cũ                         | AC-39               |
| 7   | Đúng mốc timeout                           | AC-33               |
| 8   | Phản hồi lặp                               | AC-40               |
| 9   | Thất bại rồi thành công cùng mã            | AC-41               |
| 10  | Hai mã cùng báo thành công                 | AC-42               |
| 11  | Key tạo invoice theo merchant              | AC-37               |
| 12  | Tạo invoice đồng thời                      | AC-36               |
| 13  | Thanh toán đồng thời cùng key              | AC-20               |
| 14  | Cố định nội dung từ khi tạo                | AC-06               |
| 15  | Link cho invoice bằng 0                    | AC-05               |
| 16  | Sao chép ở mọi trạng thái                  | AC-13               |
| 17  | Hủy lặp                                    | AC-35               |
| 18  | Hủy khi đã paid hoặc expired               | AC-35               |
| 19  | Link không hợp lệ                          | AC-28               |
| 20  | Bỏ giả định người trả có thể sửa invoice   | AC-06               |
| 21  | Đơn vị lưu, số 0 dư và hiển thị            | AC-30, AC-31        |
| 22  | Ký hiệu khoa học                           | AC-31               |
| 23  | Vượt khả năng lưu chính xác                | AC-31               |
| 24  | FE giới hạn hai loại tiền                  | AC-30               |
| 25  | Hạn link khi đổi cấu hình                  | AC-34               |
| 26  | Delay và timeout của attempt đang chạy     | AC-34               |
| 27  | Mô tả bắt buộc                             | AC-29               |
| 28  | Mô tả tối đa 255 ký tự                     | AC-29               |
| 29  | Email trùng                                | AC-25               |
| 30  | Lỗi đăng nhập chung                        | AC-26               |
| 31  | Phiên hết hạn                              | AC-27               |
| 32  | Tên tối đa 100 ký tự, có nội dung          | AC-25               |
| 33  | Sáu trường công khai                       | AC-03               |
| 34  | Đối soát chỉ xem                           | AC-43               |
| 35  | Phạm vi đối soát theo merchant             | AC-02, AC-43        |
| 36  | Bảy nhóm dữ liệu đối soát                  | AC-43               |
| 37  | Đúng mốc hết hạn link                      | AC-32               |
| 38  | Tám nhóm dữ liệu truy vết                  | AC-23               |
| 39  | Ghi nhận từ chối và lý do                  | AC-44               |
| 40  | Ghi nhận từng retry                        | AC-44               |
| 41  | Bảo mật giữa các merchant                  | AC-02, AC-03        |

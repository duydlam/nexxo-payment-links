<!-- nexxo-fp: da0cb309 -->

# Payment Links — Đối chiếu lại thiết kế sau khi chốt đơn vị tiền trên API

Đã đối chiếu [requirements.md](../requirements.md) với [solution.md](../solution.md) và [10 phát hiện lần trước](20261218-074946-solution-requirements-audit.md). Hai tài liệu khớp về đơn vị tiền, quy tắc gửi lại thủ công và phần lớn trạng thái nghiệp vụ. Điểm có thể làm thay đổi kết quả thanh toán là mốc bắt đầu attempt khi yêu cầu phải chờ khóa.

## 1. Những tình huống cần làm rõ

### A. Mốc bắt đầu attempt khi phải chờ khóa — ưu tiên cao

[AC-32 và AC-33](../requirements.md#L206) tách hạn nhận yêu cầu và hạn nhận kết quả. [Thiết kế](../solution.md#L476) cũng ghi rõ tiếp nhận yêu cầu chưa tạo attempt, nhưng [mốc bắt đầu attempt](../solution.md#L492) chưa gắn với sự kiện cụ thể.

| Giây | Sự kiện                                                |
| ---- | ------------------------------------------------------ |
| 0    | Backend nhận yêu cầu hợp lệ.                           |
| 1    | Link hết hạn trong lúc yêu cầu chờ khóa.               |
| 10   | Backend chấp nhận thanh toán và ghi attempt `pending`. |
| 35   | Backend nhận thành công.                               |

Nếu tính từ giây 0, kết quả muộn 5 giây và cần đối soát. Nếu tính từ giây 10, kết quả đến sau 25 giây và invoice là `paid`. Có thể gặp tình huống này khi worker chạy trễ dù cấu hình delay chỉ 5 giây. Mốc nhận yêu cầu trước hạn link đã chốt. Phần còn thiếu là mốc dùng để tính delay và timeout của attempt.

### B. Gửi lại khi kết quả cũ khác trạng thái invoice hiện tại — ưu tiên cao

[AC-19](../requirements.md#L183) và [AC-39](../requirements.md#L213) yêu cầu trả chính xác kết quả của A. [AC-08](../requirements.md#L162) chỉ cho báo thất bại khi bấm **Làm mới** trên tab gốc. [Thiết kế giao diện](../solution.md#L91) phân biệt hai nút, nhưng chưa diễn tả đầy đủ trường hợp sau.

1. Tab A mất phản hồi đầu tiên. Trong lúc mất kết nối, A thất bại.
2. Người khác mở link, bắt đầu B và trả thành công.
3. Tab A bấm **Thử gửi lại**. API trả A là `failed` trong khi invoice đã `paid`.

Kết quả của A không đủ để suy ra invoice là `unpaid`. Giao diện phải giữ đúng trạng thái hiện tại, không mở lại quyền thanh toán và không tự bật thông báo lỗi cũ. Cần mô tả dữ liệu nào giúp tab này biết trạng thái hiện tại, kể cả khi phản hồi đầu tiên chứa tham chiếu của attempt đã bị mất. Kiểm tra thêm biến thể B còn `pending` và biến thể chưa có B.

### C. Nhiều yêu cầu tạo invoice chưa rõ kết quả trong cùng tab

[Quy tắc lưu tạm](../requirements.md#L102) và [thiết kế](../solution.md#L75) bảo vệ dữ liệu theo merchant. Chưa mô tả khi merchant đang chờ kết quả của invoice A rồi chủ động tạo invoice B trong cùng tab. Nếu chỉ lưu một mục cho merchant, B có thể ghi đè thông tin cần để gửi lại A. Nếu phản hồi A về trễ, việc dọn dữ liệu A có thể xóa nhầm B. Cần phân biệt một lần bấm đúp với hành động chủ động tạo invoice độc lập theo [AC-36 và AC-37](../requirements.md#L210).

## 2. Khoảng trống kỹ thuật và kiểm chứng

Các mục này có thể rà theo các nguyên tắc đã thống nhất, chưa cần mở rộng phạm vi mock provider.

| Mức độ | Tình huống còn thiếu                                                                                                                                                                                                                                                                                                                  | Đối chiếu                                                                                                                        |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Cao    | API ghi nhận yêu cầu trước hạn rồi dừng trước khi tạo attempt. Quy tắc chờ đã chốt nhưng thiếu dấu hiệu để các replica phân biệt yêu cầu còn xử lý với yêu cầu đã bị bỏ dở. Cần kiểm chứng invoice không bị treo và không bị chốt hết hạn nhầm.                                                                                       | [AC-32](../requirements.md#L206), [thiết kế](../solution.md#L478)                                                                |
| Cao    | Phản hồi đúng hạn đã lưu nhưng ghi nghiệp vụ thất bại tới khi cả hai bản ghi Outbox đều `FAILED`. Không ai mở link. Sơ đồ quét bổ sung chỉ thể hiện nhánh không có phản hồi đúng hạn. Nhánh phục hồi đối soát dành cho kết quả muộn. Chưa rõ lần quét nào hoàn tất kết quả đúng hạn và chốt trạng thái của hai bản ghi khi đó.        | [Sơ đồ](../solution.md#L268), [phục hồi timeout](../solution.md#L422), [đối soát](../solution.md#L443)                           |
| Vừa    | Đăng xuất ở một tab khi tab khác cùng phiên còn dữ liệu tạo invoice. Chưa có bước kiểm tra rằng tab còn lại xóa yêu cầu của phiên đã đăng xuất, trong khi trường hợp JWT tự hết hạn phải giữ dữ liệu.                                                                                                                                 | [AC-18](../requirements.md#L182), [AC-27](../requirements.md#L196), [đăng xuất](../solution.md#L60)                              |
| Vừa    | Áp dụng cùng định nghĩa thời gian trong ví dụ. Với lượt quét ở giây 600 và 605, giao dịch bắt đầu ở giây 598 đến hạn mock ở giây 603, có thể vẫn `pending` khi làm mới ở giây 603. Ví dụ mở đầu đúng nếu có phản hồi thực sự ở giây 603. Việc đổi interval trong mục 8 chưa kiểm tra việc đổi hạn link, delay và timeout trong AC-34. | [Ví dụ đầu](../solution.md#L9), [nhịp quét](../solution.md#L211), [AC-34](../requirements.md#L208), [mục 8](../solution.md#L571) |
| Vừa    | Kế hoạch bàn giao còn thiếu cách xác minh chạy local một lệnh gồm migration và worker, quy trình Actions từ main qua GHCR riêng tư đến K3s, giấy phép, log agent và nội dung README về xác thực, mật mã, các đánh đổi và can thiệp của ứng viên. Đây là khoảng trống tài liệu, chưa kiểm tra hiện trạng hạ tầng.                      | [Ràng buộc bàn giao](../requirements.md#L123), [kế hoạch](../solution.md#L574)                                                   |

## 3. Đối chiếu 10 phát hiện trước

| Điểm cũ                                | Kết quả ở cấp tài liệu   | Bằng chứng hiện tại                                                                                                          |
| -------------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| 1. Phản hồi đúng hạn chưa commit       | Đã chốt                  | [Chờ transaction, đọc lại sau commit hoặc rollback](../solution.md#L312).                                                    |
| 2. Invoice hết hạn và request đang chờ | Một phần                 | [API và job quét đều kiểm tra](../solution.md#L463). Còn tình huống API dừng và mốc bắt đầu attempt.                         |
| 3. Thứ tự phản hồi                     | Đã chốt                  | [Ưu tiên receivedAt rồi receiptSequence](../solution.md#L523).                                                               |
| 4. Thiếu đối soát khi hết retry        | Đã chốt cho Late Success | [Phục hồi ở giây 60, 120, 180](../solution.md#L451). Hết lượt thì giữ `FAILED` để xử lý thủ công.                            |
| 5. Gọi lại khi worker dừng             | Đã chốt                  | [AC-20](../requirements.md#L184) và [thiết kế](../solution.md#L301) phân biệt gọi kỹ thuật với charge.                       |
| 6. Thiếu key                           | Đã chốt                  | [Từ chối và ghi lý do](../solution.md#L173).                                                                                 |
| 7. Mất phản hồi đầu tiên               | Một phần                 | [Gửi lại thủ công](../solution.md#L93) và [khôi phục theo merchant](../solution.md#L73) đã rõ. Còn tình huống B và C ở trên. |
| 8. Delay và lịch quét                  | Còn thiếu                | Cần ghi rõ giả định về nhịp quét và kiểm tra ba cấu hình của AC-34.                                                          |
| 9. Kiểu tiền và giới hạn lưu trữ       | Đã chốt                  | [Chuỗi số nguyên và giới hạn BIGINT](../solution.md#L126) khớp [AC-30 và AC-31](../requirements.md#L199).                    |
| 10. Bằng chứng bàn giao                | Còn thiếu                | Mục 8 còn khái quát so với AC-24 và AC-45.                                                                                   |

## 4. Phạm vi và cách kiểm tra

- Công cụ và model dùng cho tác vụ là Codex / GPT-6. Chỉ tạo `agent-log/20261218-094210-payment-links-reaudit.md`.
- Tiền tố SHA-256 của `requirements.md` là `e0669fd0fe24`, của `solution.md` là `f59922272ee7`. Dùng hai mốc này để kiểm tra tài liệu gốc không thay đổi.
- Đọc từng AC và đối chiếu quy tắc, bảng trạng thái, sơ đồ, các ví dụ. Mục 8 tham chiếu mỗi mã AC-01 đến AC-45 đúng một lần. Kiểm tra riêng các liên kết tới dòng của từng AC.
- Đối chiếu bằng số thập phân chính xác cả 5 ví dụ hợp lệ ở mục 4. Với VND và USD, hai cặp sát ngưỡng đều cho đúng số đơn vị `2^63 - 1` và `2^63`. Kiểm tra lại mốc 603 và 605 với chu kỳ 5 giây.
- Chỉ kiểm tra tính nhất quán của tài liệu. Chưa chạy ứng dụng, thử giao dịch thật, thay đổi mã hay cấu hình.

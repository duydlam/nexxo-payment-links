<!-- nexxo-fp: 4849987c -->

# Đối chiếu dữ liệu self-check và chuyển Redis production sang DB 1

Codex / GPT-6 · 19/12/2026 UTC · Waterbase · Ứng dụng Nexxo Payment Links

## Phạm vi và nhận diện

Yêu cầu xóa đúng dữ liệu từ các lần tự kiểm tra, chuyển API và worker sang Redis DB 1, giữ lịch sử BullMQ cũ trong namespace riêng. Không tạo thêm tài khoản hoặc hóa đơn khi xác minh production sau deploy.

Đối chiếu hai báo cáo phát hành và ACL trước đó, tên merchant QA, địa chỉ thử nghiệm thuộc example.test, thời gian UTC, số tiền, trạng thái, phương thức và ID. Dưới đây chỉ ghi tiền tố ID để tra cứu. Khi xóa đã dùng UUID đầy đủ.

| Tạo lúc UTC | Merchant | Invoice                      | Đặc điểm                                            |
| ----------- | -------- | ---------------------------- | --------------------------------------------------- |
| 14:31:40    | afab3d25 | Không có                     | Lần kiểm tra bị ngắt, còn một phiên test trong nhóm |
| 14:31:56    | d3027c52 | 2417801d, acbd2083, 58133159 | USD 123,45 đã trả, miễn phí, hủy                    |
| 14:33:25    | b395958a | 3101c212, d4fec9f1           | Chrome 325.000 và 86.000 VND đã trả                 |
| 14:43:18    | 002b8b50 | e9d64f8b, b30873f2, b0484340 | Kiểm tra ACL, USD 123,45 đã trả, miễn phí, hủy      |

## Bằng chứng trước và sau

Truy vấn phân biệt nhóm mục tiêu và phần còn lại trên từng bảng. Chạy thử với ROLLBACK trước khi chạy COMMIT. Transaction SERIALIZABLE khóa merchant, invoice và attempt bằng FOR UPDATE, kiểm tra số lượng và quan hệ trước khi xóa. Sáu request bị từ chối được đối chiếu bằng payload_hash của invoice và hành động mock, kèm lý do từ chối. Audit chỉ xóa nếu mọi ID liên quan đều thuộc nhóm đã xác minh. Kiểm tra lại sau commit và sau deploy lúc 15:33 UTC.

| Bảng            | Trước, thuộc test | Sau commit, thuộc test | Toàn bảng sau deploy |
| --------------- | ----------------: | ---------------------: | -------------------: |
| merchants       |                 4 |                      0 |                    0 |
| invoices        |                 8 |                      0 |                    0 |
| attempts        |                 8 |                      0 |                    0 |
| mock_charges    |                 8 |                      0 |                    0 |
| receipts        |                 8 |                      0 |                    0 |
| outbox          |                16 |                      0 |                    0 |
| request_keys    |                22 |                      0 |                    0 |
| audit_events    |                56 |                      0 |                    0 |
| reconciliations |                 0 |                      0 |                    0 |
| Tổng            |               130 |                      0 |                    0 |

Các bảng trên không có hàng ngoài phạm vi khi xóa. Bảng payment_migrations nằm ngoài phạm vi và vẫn còn 1 hàng. Không reset sequence, không dùng TRUNCATE, FLUSHDB hoặc FLUSHALL. Một session Redis được xóa sau khi so sánh giá trị merchant với danh sách ID ngay trong Redis. Sau đó còn 0 session Nexxo. Không xóa bản sao lưu hay log hạ tầng.

## Redis và phát hành

- [PR #2](https://github.com/duydlam/nexxo-payment-links/pull/2) đã merge sau khi cả [CI nhánh](https://github.com/duydlam/nexxo-payment-links/actions/runs/50504329089) và [CI PR](https://github.com/duydlam/nexxo-payment-links/actions/runs/50504411212) pass trên 8d93110. [CI main](https://github.com/duydlam/nexxo-payment-links/actions/runs/50504890636) và [Release](https://github.com/duydlam/nexxo-payment-links/actions/runs/50504890595) thành công cho 24792ded022465924aad048c3b1e21a510d1bec4.
- Thay đổi repo được ghi trong agent-log/20261219-152136-redis-database.md. Báo cáo này chỉ lưu local. VPS cập nhật ACL riêng của Nexxo và /opt/waterbase/deploy/nexxo-payment-links/restore-acl.sh để cho phép SELECT 1. SELECT 2 và key ngoài prefix bị từ chối. Timer active và service trả mã 0. Redis giữ nguyên run_id. DB logic vẫn dùng chung server và tài nguyên.
- Trước rollout có 5 kết nối Nexxo tại DB 0 và DB 1 trống. Sau rollout đối chiếu CLIENT LIST theo IP từng pod có 1 kết nối API và 4 kết nối worker tại DB 1. Không còn kết nối Nexxo tại DB 0.
- Chỉ chuyển metadata sau khi DB 0 ngừng cập nhật, không có job chờ hoặc đang chạy, DB 1 có lịch scan và đã hoàn tất job. Đã thử cả xung đột tên trên Redis cô lập. Kiểm tra loại key, danh sách cho phép và đích trống trước khi chạy RENAMENX và MOVE trong Redis. Không ghi đè key đích.
- Đã chuyển 30 key từ DB 0 vào DB 1 dưới nexxo-payment-links:archive:db0:24792de:nexxo:payments:. Đối chiếu kích thước từng key ngay khi chuyển. Giữ đủ 20 job hoàn tất và 3.681 sự kiện. Kết quả SCAN cuối cùng tại DB 0 là 0 key Nexxo. Namespace chạy thực tế tại DB 1 là nexxo-payment-links:nexxo:payments: với 1 lịch và 0 job lỗi. Mốc hoàn tất tăng từ 1797694374169 lên 1797694404127 ms.
- Local pass format, lint, typecheck, build, 108 test API và 43 test web. Integration test đã ghi và xóa phiên trong DB 1, kiểm tra 2 worker và 1 lịch thực tế, không thấy các key tương ứng ở DB 0.
- Production API, web và worker đều Ready 1/1, 0 restart trên bản mới. Migration Complete 1/1. Web HTTP 200. Health status ok với PostgreSQL và Redis đều up.

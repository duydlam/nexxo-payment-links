<!-- nexxo-fp: 54867208 -->

# Kiểm tra production sau khi chuyển Redis sang DB 1

Codex / GPT-6 · 19/12/2026 · 15:36–15:44 UTC · [Nexxo](https://nexxo-payment-links.waterbase.io.vn) · 24792ded022465924aad048c3b1e21a510d1bec4

Kiểm tra session, BullMQ và thanh toán mô phỏng trên production, sau đó chỉ dọn dữ liệu mới tạo. Repo chỉ thêm nhật ký này. Ba ảnh Chrome cùng báo cáo được đóng gói trong Downloads. Không thay đổi cấu hình hoặc mã ứng dụng.

## Phiên và 29 request HTTPS

| Kiểm tra                   | DB 0 | DB 1 | Kết quả                                    |
| -------------------------- | ---: | ---: | ------------------------------------------ |
| Đăng ký và đăng nhập lại   |    0 |    2 | TTL 3.593–3.594 giây                       |
| Đăng xuất phiên A          |    0 |    1 | A nhận 401, B còn hiệu lực, TTL 3.589 giây |
| Đăng xuất phiên B          |    0 |    0 | B nhận 401                                 |
| Chrome sau khi tạo invoice |    0 |    1 | TTL 3.483 giây, tải lại vẫn thấy paid      |
| Chrome sau đăng xuất       |    0 |    0 | Quay lại trang đăng nhập                   |

Đếm session theo merchant ID trên cả hai DB. 29 request API trả đúng mã mong đợi, bao gồm đăng ký, đăng nhập, thu hồi từng phiên, tạo invoice và charge đồng thời cùng key, từ chối payload khác, từ chối hủy và charge khác khi pending, trả kết quả failed cũ sau khi paid, hóa đơn 0 tự paid, hủy lặp, từ chối thanh toán sau hủy và danh sách đối soát rỗng. Các thao tác Chrome được kiểm tra riêng.

## Xác nhận worker

| Hóa đơn    | Phương thức   | Kết quả   | Giây | Actor  | Receipt đã xử lý |
| ---------- | ------------- | --------- | ---: | ------ | ---------------: |
| 123,45 USD | Bank Transfer | failed    | 7,28 | worker |                1 |
| Cùng link  | E-Wallet      | succeeded | 6,53 | worker |                1 |
| 94.000 VND | Card          | failed    | 8,01 | worker |                1 |
| Cùng link  | QR            | succeeded | 5,50 | worker |                1 |

PostgreSQL ghi nhận 4 MOCK_PROVIDER_RESULT DONE và 4 PAYMENT_TIMEOUT SKIPPED. Trước khi bấm Làm mới lần cuối, QR đã thành công trong DB. Chrome ẩn danh hiển thị pending với nút charge bị ẩn, sau refresh hiện paid. Merchant cập nhật đúng sau refresh và reload.

Redis CLIENT LIST đối chiếu IP pod cho thấy API 1 và worker 4 kết nối DB 1. DB 0 không có key Nexxo. DB 1 có 1 lịch quét và 0 job lỗi. Mốc hoàn tất tăng từ 1797694614128 lên 1797695044121 ms. Archive giữ nguyên 30 key, 20 job hoàn tất và 3.681 sự kiện. API, web và worker đều Ready, 0 restart. Health ok, PostgreSQL và Redis up.

## Phạm vi cleanup

Merchant 3549c41c có các invoice 7a919d8a, 915ca726 và 9af2b7de. Merchant 67e68b96 có invoice 3855242d. Báo cáo chỉ ghi tiền tố. Transaction SERIALIZABLE dùng UUID đầy đủ, kiểm tra tên QA, email test, quan hệ sở hữu, trạng thái và thứ tự các lần thanh toán. Request bị từ chối được đối chiếu bằng hash payload và lý do. Chạy thử ROLLBACK trước COMMIT rồi truy vấn lại độc lập.

| Bảng               | Ban đầu | Trước dọn | Sau commit |
| ------------------ | ------: | --------: | ---------: |
| merchants          |       0 |         2 |          0 |
| invoices           |       0 |         4 |          0 |
| attempts           |       0 |         4 |          0 |
| mock_charges       |       0 |         4 |          0 |
| receipts           |       0 |         4 |          0 |
| outbox             |       0 |         8 |          0 |
| request_keys       |       0 |        11 |          0 |
| audit_events       |       0 |        28 |          0 |
| reconciliations    |       0 |         0 |          0 |
| Tổng nghiệp vụ     |       0 |        65 |          0 |
| payment_migrations |       1 |         1 |          1 |

Không có bản ghi nghiệp vụ ngoài nhóm test khi dọn. Phiên được thu hồi qua logout. Không xóa queue, lịch sử vận hành hoặc archive Redis.

Ảnh kèm theo gồm nexxo-db1-1538-failed.png, nexxo-db1-1538-paid.png và nexxo-db1-1538-merchant.png.

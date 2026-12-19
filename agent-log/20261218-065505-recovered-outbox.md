<!-- nexxo-fp: 0bcfc58f -->

# Trạng thái RECOVERED sau khi phục hồi timeout

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.3 Astra.
- Ghi nhận quyết định chuyển PAYMENT_TIMEOUT từ FAILED sang RECOVERED khi phục hồi thành công và giữ thông tin lỗi cùng lịch sử retry.
- Tệp thay đổi gồm `solution.md` và `agent-log/20261218-065505-recovered-outbox.md`.
- Đối chiếu sơ đồ với mô tả phục hồi từ API và worker, rollback, phản hồi muộn và lịch sử truy vết. Kiểm tra định dạng và fingerprint tài liệu.

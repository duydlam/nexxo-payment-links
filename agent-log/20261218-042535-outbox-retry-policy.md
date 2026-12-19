<!-- nexxo-fp: fe865606 -->

# Chính sách retry Outbox

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.3 Astra.
- Ghi nhận retry có giới hạn theo exponential backoff, cấu hình qua môi trường và trạng thái FAILED khi hết lượt.
- Tệp thay đổi gồm `solution.md` và `agent-log/20261218-042535-outbox-retry-policy.md`.
- Đối chiếu sơ đồ với quy tắc rollback, lịch quét chung, thời hạn gốc và kết quả Charge Fail. Kiểm tra fingerprint và định dạng tài liệu.

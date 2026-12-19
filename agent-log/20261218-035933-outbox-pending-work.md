<!-- nexxo-fp: 6dc1d8c9 -->

# Outbox cho công việc thanh toán đang chờ

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.3 Astra.
- Ghi nhận quyết định giữ Transactional Outbox trong PostgreSQL và dùng một lịch BullMQ chung để worker quét định kỳ.
- Tệp thay đổi gồm `solution.md` và `agent-log/20261218-035933-outbox-pending-work.md`.
- Rà soát sơ đồ, rollback, retry, phục hồi và trường hợp timeout ở giây 30 trước phản hồi thành công ở giây 40. Kiểm tra định dạng, fingerprint và tham chiếu AC của tài liệu.

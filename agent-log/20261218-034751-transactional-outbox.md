<!-- nexxo-fp: 5f2e3396 -->

# Transactional Outbox cho payment attempt

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.3 Astra.
- Ghi nhận quyết định ghi outbox cùng transaction PostgreSQL với attempt, worker chuyển job sang BullMQ và gửi lại sau gián đoạn Redis.
- Tệp thay đổi gồm `solution.md` và `agent-log/20261218-034751-transactional-outbox.md`.
- Rà soát sơ đồ và các trường hợp rollback, mất xác nhận, giao lại job và hạn gốc. Kiểm tra Markdown và fingerprint tài liệu.

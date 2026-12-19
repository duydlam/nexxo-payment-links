<!-- nexxo-fp: 91334c72 -->

# Phân chia lô Outbox giữa các worker

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.3 Astra.
- Ghi nhận quyết định sử dụng PostgreSQL FOR UPDATE SKIP LOCKED khi nhiều worker cùng lấy việc.
- Tệp thay đổi gồm `solution.md` và `agent-log/20261218-070012-worker-batch-locks.md`.
- Đối chiếu tài liệu PostgreSQL và BullMQ với sơ đồ, thời hạn khóa, hai dòng cùng attempt và lịch quét chung. Rà định dạng, fingerprint và tham chiếu nghiệm thu.

<!-- nexxo-fp: 25fe9eec -->

# Các lượt quét Outbox chạy đồng thời

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.3 Astra.
- Ghi nhận quyết định cho phép một replica nhận lượt mới khi replica khác vẫn xử lý lượt trước và dùng PostgreSQL FOR UPDATE SKIP LOCKED.
- Tệp thay đổi gồm `solution.md` và `agent-log/20261218-070950-overlapping-outbox-scans.md`.
- Đối chiếu sơ đồ với ví dụ hai lượt chồng nhau, thời hạn khóa và tình huống tiếp quản. Kiểm tra định dạng, fingerprint và tham chiếu nghiệm thu.

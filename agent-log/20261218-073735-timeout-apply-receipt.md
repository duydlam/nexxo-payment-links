<!-- nexxo-fp: 09c22d02 -->

# Áp dụng phản hồi đúng hạn khi xử lý timeout

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.
- Ghi nhận quyết định cho tác vụ timeout gọi business service để áp dụng ngay phản hồi đã lưu và thu hồi quyền ghi của worker cũ.
- Cập nhật `solution.md` và tạo `agent-log/20261218-073735-timeout-apply-receipt.md`.
- Kiểm tra sơ đồ, ví dụ worker quay lại trước hạn giữ việc, trường hợp rollback và ranh giới timeout. Đối chiếu fingerprint, định dạng và 45 tham chiếu nghiệm thu. Chỉ kiểm tra tài liệu.

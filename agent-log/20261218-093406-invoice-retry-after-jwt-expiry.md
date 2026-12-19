<!-- nexxo-fp: 847ba8a2 -->

# Gửi lại yêu cầu tạo invoice sau khi JWT hết hạn

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.
- Ghi nhận quyết định giữ key và payload gốc trong cùng tab khi JWT hết hạn. Chỉ khôi phục quyền gửi lại thủ công sau khi xác thực đúng merchant.
- Tệp thay đổi gồm `requirements.md`, `solution.md` và `agent-log/20261218-093406-invoice-retry-after-jwt-expiry.md`.
- Đối chiếu AC-01, AC-02, AC-18 và AC-27, kiểm tra sự khác nhau giữa hết hạn và đăng xuất, tham chiếu 45 tiêu chí, fingerprint và định dạng. Chỉ kiểm tra tài liệu.

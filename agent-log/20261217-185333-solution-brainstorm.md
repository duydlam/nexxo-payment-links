<!-- nexxo-fp: ba915c17 -->

# Brainstorm hướng giải quyết Payment Links

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.3 Astra.
- Yêu cầu là viết bản thảo giải pháp dựa trên phạm vi đã chốt và hỏi lần lượt từng điểm chưa rõ.
- Tệp tạo mới gồm `solution.md` và `agent-log/20261217-185333-solution-brainstorm.md`.
- Đối chiếu `requirements.md`, nền tảng NestJS và React hiện tại, tài liệu PostgreSQL về khóa dòng và xung đột, hướng dẫn OWASP về mật khẩu và phiên.
- Rà soát luồng gửi đồng thời, retry, hai mốc hết hạn, phản hồi muộn và quyền đối soát. Kiểm tra độ phủ mã AC, liên kết nội bộ, định dạng Markdown và fingerprint. Các kịch bản đánh giá trong bản thảo dành cho giai đoạn triển khai sau.

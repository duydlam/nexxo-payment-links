<!-- nexxo-fp: 14da6907 -->

# Gửi lại cùng key sau hạn khi transaction gốc chưa kết thúc

- Công cụ và model là Codex / GPT-6.
- Cập nhật `requirements.md` mục 1.4, AC-20 và AC-32, `solution.md` mục 5 và 6, `implementation-plan.md` T18, T23 cùng bảng nghiệm thu. Tạo nhật ký này.
- Đối chiếu hai nhánh commit và rollback khi nhận lệnh gốc trước hạn 1 ms và gửi lại sau hạn 1 ms. Kiểm tra liên kết, fingerprint, Prettier, 45 tiêu chí và thứ tự 30 task.
- Chỉ kiểm tra tài liệu. Hai tình huống với PostgreSQL là kế hoạch kiểm thử, chưa triển khai hay chạy.

<!-- nexxo-fp: a05b19c8 -->

# Hết hạn link sau khi API dừng và transaction tạo attempt rollback

- Công cụ và model là Codex / GPT-6.
- Ghi nhận quyết định từ chối gửi lại sau hạn nếu transaction đã rollback và chưa tạo attempt.
- Cập nhật vòng đời invoice và AC-32 trong `requirements.md`, phần xử lý yêu cầu đến trước hạn trong `solution.md` và tạo nhật ký này.
- Đối chiếu AC-19 và AC-32 với trường hợp đã commit, còn yêu cầu khác đang xử lý và rollback đã xác nhận. Kiểm tra fingerprint, Prettier, liên kết và bảng đối chiếu 45 tiêu chí. Chỉ kiểm tra tài liệu, chưa triển khai hay chạy ứng dụng.

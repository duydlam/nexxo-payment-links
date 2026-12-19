<!-- nexxo-fp: 76f99560 -->

# Phục hồi phản hồi đúng hạn khi cả hai bản ghi Outbox đều lỗi

- Công cụ và model là Codex / GPT-6.
- Cập nhật `requirements.md` mục 2.2, sơ đồ và quy tắc worker trong `solution.md`, tạo nhật ký này.
- Ghi nhận giới hạn mặc định 3 lần phục hồi cách nhau 60 giây, sau đó giữ `FAILED` để xử lý thủ công. Phân biệt thời điểm nhận kết quả và thời điểm cập nhật invoice.
- Kiểm tra Prettier, fingerprint, liên kết, 45 tiêu chí, cấu trúc nhánh sơ đồ và ví dụ lịch quét. Chỉ kiểm tra tài liệu, chưa chạy ứng dụng.

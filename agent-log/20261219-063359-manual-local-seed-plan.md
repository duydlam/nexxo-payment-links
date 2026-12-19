<!-- nexxo-fp: 2d34d5b1 -->

# Khởi động local với DB sạch và seed thủ công

- Công cụ và model là Codex / GPT-6.
- Cập nhật T25–T28 trong `implementation-plan.md` và tạo nhật ký này. Ghi nhận `pnpm seed:local` là lệnh tùy chọn sau migration. Phân biệt DB mới với khởi động lại trên volume đã có dữ liệu.
- Kiểm tra Prettier, fingerprint, dependency, liên kết, 45 tiêu chí và thứ tự kiểm tra DB sạch trước seed trên commit PR. Chỉ kiểm tra tài liệu. Chưa triển khai lệnh, chạy Compose hay thay đổi DB.

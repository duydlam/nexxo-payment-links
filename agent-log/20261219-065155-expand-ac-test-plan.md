<!-- nexxo-fp: 8060376a -->

# Bổ sung kế hoạch kiểm thử 26 tiêu chí nghiệm thu

- Công cụ và mô hình dùng cho tác vụ là Codex / GPT-6.
- Yêu cầu là bổ sung chi tiết kiểm thử cho 26 AC có nhãn “Bổ sung” trong [báo cáo audit](20261219-064037-coverage-edge-case-audit.md), tập trung vào độ bao phủ và trường hợp biên.
- Các tệp thay đổi gồm [implementation-plan.md](../implementation-plan.md) và nhật ký mới `agent-log/20261219-065155-expand-ac-test-plan.md`.
- Kế hoạch quy định điều kiện kiểm thử, thao tác, kết quả cần đối chiếu và task cung cấp bằng chứng. Hai bảng riêng mô tả sáu tổ hợp phản hồi muộn của AC-17 và bốn mốc thời gian của AC-33. Tách kiểm tra theo thời điểm có API và worker tích hợp.
- Kiểm tra tài liệu bằng cách so khớp mã và task với báo cáo, đối chiếu bảng nghiệm thu đủ 45 AC, kiểm tra liên kết, thứ tự và phụ thuộc của 30 task, fingerprint, định dạng Prettier và tính toàn vẹn của các tài liệu nguồn.
- Chưa triển khai hoặc chạy kiểm thử nghiệp vụ. Các ô nghiệm thu vẫn để trống.

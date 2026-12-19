<!-- nexxo-fp: cbfe344f -->

# Độ chính xác và giới hạn số tiền

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.
- Ghi nhận quyết định dùng chuỗi trên API, `BigInt` trong backend và `BIGINT` trong PostgreSQL. Bổ sung trường hợp sát ngưỡng cho AC-31.
- Tệp thay đổi gồm `requirements.md`, `solution.md` và `agent-log/20261218-093525-bigint-invoice-amounts.md`.
- Đối chiếu giới hạn trong tài liệu PostgreSQL. Dùng phép tính số nguyên để kiểm tra số đồng và cent tại ngưỡng và vượt một đơn vị. Kiểm tra định dạng, fingerprint và các tham chiếu nghiệm thu. Chưa triển khai mã ứng dụng.

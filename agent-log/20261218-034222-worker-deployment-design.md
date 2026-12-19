<!-- nexxo-fp: 2bf8aeb2 -->

# Triển khai độc lập API và worker

- Công cụ và model dùng cho tác vụ là Codex / GPT-6.3 Astra.
- Ghi nhận quyết định dùng chung codebase và Docker image, chạy hai process trong hai Deployment K3s để điều chỉnh số replica độc lập.
- Tệp thay đổi gồm `solution.md` và `agent-log/20261218-034222-worker-deployment-design.md`.
- Rà lại vai trò trong sơ đồ BullMQ, tình huống gián đoạn từng Deployment và các tham chiếu nghiệm thu. Kiểm tra định dạng và fingerprint tài liệu.

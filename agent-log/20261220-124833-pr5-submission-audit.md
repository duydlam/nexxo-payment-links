<!-- nexxo-fp: fcb3a24b -->

# PR #5 và kiểm tra trước khi nộp Payment Links

Codex / GPT-6. Yêu cầu đăng bằng chứng Chrome fullscreen và audit kế hoạch so với đề gốc, requirements và solution. Không sửa ứng dụng, checklist, cấu hình hoặc dữ liệu production. Chỉ thêm nhật ký này vào thư mục làm việc. Trên nhánh riêng codex/pr5-production-proof đã thêm 11 PNG trong evidence/pr5-fullscreen và bản báo cáo 20261220-124149-pr5-fullscreen-audit.md, căn lại bảng Markdown trên nhánh proof. [Bình luận PR #5](https://github.com/duydlam/nexxo-payment-links/pull/5#issuecomment-7886917967) có ảnh so sánh, bản ghi DOM và giới hạn kết luận. Tải lại 11 ảnh theo commit đã ghim và đối chiếu byte thành công.

## Phạm vi kiểm chứng

- Đọc đề Technical Lead được đính kèm, [yêu cầu](../requirements.md), [thiết kế](../solution.md), [kế hoạch](../implementation-plan.md), README, [bằng chứng](../docs/ACCEPTANCE.md), Git, Actions và mã liên quan. Kiểm tra tự động 80 ô đã đánh dấu, T01–T30 và 45 AC xuất hiện đúng một lần mỗi AC trong bảng cuối kế hoạch. Đã kiểm tra đích file của liên kết Markdown nội bộ trong năm tài liệu trên.
- PR head f280b83 và main 816df56 có cùng Git tree. [CI](https://github.com/duydlam/nexxo-payment-links/actions/runs/50598869490) và [release](https://github.com/duydlam/nexxo-payment-links/actions/runs/50598869255) thành công. Kiểm tra trực tiếp /register HTTP 200, /api/health báo PostgreSQL và Redis up. SHA-256 JS khớp bản [production PR #5](https://github.com/duydlam/nexxo-payment-links/pull/5#issuecomment-7886663197).
- Dùng kết quả đã ghi cho 142 test API, 67 test web và hai kiểm tra Docker HTTP. Không chạy lại toàn bộ suite hoặc tạo giao dịch mới trong lần audit này. Các kết quả Chrome cũ chỉ phản ánh phiên bản đã kiểm tra.

## Đối chiếu theo phase

| Phase | Task   | Kiểm chứng và giới hạn                                                                                                                                                                                                          |
| ----- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0     | T01–03 | Hợp đồng ở ACCEPTANCE, schema.ts có migration và unique index. Kiểm tra tranh chấp và rollback trong schema, boundaries và payment-admission. Không suy ra thứ tự làm việc ban đầu từ test cuối.                                |
| 1     | T04–08 | DTO, money.ts, API public, worker độc lập, cấu hình, một lịch hai worker ở scan.spec.ts. requestKey trong shared.ts khóa dòng theo scope và digest. Xem ngoại lệ Unicode bên dưới.                                              |
| 2     | T09–12 | Argon2id, JWT và phiên Redis, thu hồi từng phiên, merchant riêng, link công khai, invoice 0 và chưa rõ kết quả theo merchant/tab. Có test auth, merchant, edge-cases và bằng chứng Chrome cũ.                                   |
| 3     | T13–19 | Hai Outbox, claim, receipt, idempotency provider, manual refresh, đổi method và retry. Ma trận 16 tổ hợp có integration tests và ảnh kiểm tra trước đây. PR #5 tập trung expiry.                                                |
| 4     | T20–26 | Kiểm tra đồng thời, timeout, lease và phục hồi trong payment.integration, recovery.integration, worker-crash.integration và scan.spec. Có kết quả ngắt API, Redis, worker và seed hai loại đối soát, cleanup trên bản trước.    |
| 5     | T27–30 | CI và deploy đạt. Ảnh PR #5 trước merge chủ yếu về tab bị treo. Sau merge có luồng chính, xác nhận paid hai phía, kiểm tra expiry và cleanup. Thiếu căn cứ kết luận mọi ca thủ công T28 đã được chạy lại trước merge ở f280b83. |

## Ngoại lệ theo mức ưu tiên

1. **Bằng chứng T27–T30, AC-24 và AC-45.** README dòng 9, solution mục 8, đầu kế hoạch và ACCEPTANCE vẫn trỏ PR #3. Bằng chứng PR #5 ở bình luận riêng. Không tìm thấy biên bản trên SHA cuối cho đủ 16 tổ hợp Chrome, seed và cleanup giữ invoice riêng, đổi tài khoản, logout nhiều tab, mất phản hồi và giữ dữ liệu qua restart. Lịch sử trước merge không thể bổ sung hồi tố. Tách kiểm tra lại sau merge khỏi bằng chứng cũ.
2. **AC-25 và AC-29.** [Tên](../apps/web/src/app/auth-screen.tsx#L35) và [mô tả](../apps/web/src/app/invoices.tsx#L464) dùng độ dài UTF-16. Đối chiếu trực tiếp class-validator của API bằng Node với 99 hoặc 254 chữ a và một emoji. FE đếm 101 hoặc 256, trong khi Length và MaxLength chấp nhận tại biên 100 hoặc 255. Đây là kiểm tra biểu thức và thư viện, không phải HTTP hoặc UI. Cùng khác biệt có thể ảnh hưởng giới hạn mật khẩu.
3. **Mục 2.4 và AC-44.** Có audit cho các từ chối nghiệp vụ và validation DTO. Middleware trả thẳng 408 khi body chưa hoàn tất, pool trả 503 khi hết chỗ. Không thấy ghi PAYMENT_REJECTED cho các nhánh trước nghiệp vụ này. Test admission xác nhận mã HTTP. AC-44 nêu các tình huống nghiệp vụ cụ thể, còn mục 2.4 dùng từ mọi yêu cầu bị từ chối. Cần phân định phạm vi trước khi tuyên bố bao phủ toàn bộ.
4. **Yêu cầu mục 1.6 và PR #5.** Dòng 85 loại tự cập nhật trạng thái khỏi phạm vi. Checkout vẫn có ngoại lệ đếm hạn unpaid và đồng bộ một GET khi lệch đồng hồ. Kết quả thanh toán pending và danh sách merchant vẫn làm mới thủ công. Ảnh xám phụ thuộc cách capture. Thiếu DOM đồng thời để giải thích riêng bản ghi desktop production từng báo unpaid.
5. **Đề gốc.** Repo public MIT, README có lệnh Compose, scope, auth, mật mã, đánh đổi, hướng cải thiện, phân công agent và can thiệp của ứng viên. AGENTS.md và CLAUDE.md có từ root commit. Luhn đạt, 23/23 commit main có dòng Agent cuối, 119 nhật ký trên main. Có một fingerprint log cũ sai đã đính chính ở README. Không sửa log cũ. Không kiểm tra nội dung file nhạy cảm. Thời gian tập trung và hạn nộp không suy ra được từ Git. Các log production mới trên nhánh proof hoặc ở local không tự xuất hiện trên main.

Chưa thấy bằng chứng lỗi chặn luồng tạo, chia sẻ, trả thất bại, thử lại và xác nhận paid. Chưa thể xác nhận hoàn tất mọi chi tiết trong checklist trên cùng một SHA. Không gửi bài thay ứng viên.

[CI của nhánh bằng chứng](https://github.com/duydlam/nexxo-payment-links/actions/runs/50627009267) kiểm tra commit 993e5e4 sau chỉnh định dạng. Nhánh này không phát hành lên production.

<!-- nexxo-fp: 6dba465b -->

# Audit API tại 88eb536

Codex / GPT-6. Yêu cầu rà clean code, ownership, NestJS, TypeORM và 12 vị trí gọi SQL trực tiếp. Chỉ tạo nhật ký này. Không sửa source, test, cấu hình, PR hay production.

## Kiểm chứng

- Kiểm kê 82 file TypeScript trong apps/api/src. Rà các đường gọi HTTP, admission, idempotency, settlement, worker, auth, audit và persistence. Nx lint và typecheck API pass khi bỏ cache. Chạy pnpm test:integration trên PostgreSQL 18.6 và Redis tạm, 174/174 test trong 25 file pass.
- Đếm 12 điểm gọi .query() ngoài schema và seed. Không tìm thấy SELECT hay RETURNING lấy toàn bộ cột bằng wildcard trong API và tests. Số điểm gọi không phải số truy vấn mỗi request. QueryBuilder vẫn chứa biểu thức SQL.
- Đã xóa database của từng phép thử và gỡ hai container tạm. Không benchmark tải hoặc kiểm tra production.

## Lỗi tái hiện ngoài suite

1. P1, outbox/outbox.repository.ts dòng 65. Hai kết nối PostgreSQL. Đặt lease còn 600 ms, giữ khóa dòng ở kết nối thứ nhất, gọi fail ở kết nối thứ hai. Sau 150 ms xác nhận lease còn hạn và có backend bị chặn bằng pg_blocking_pids. Sau tổng 900 ms xác nhận hết hạn rồi mới commit kết nối giữ khóa. Kết quả RETRY cùng OUTBOX_RETRY_SCHEDULED. Đã tái hiện hai lần. Theo solution.md mục quyền ghi worker, phải giữ nguyên và chờ tiếp quản. Thêm test chờ khóa xuyên hạn, kể cả khi hết retry. Kiểm tra quyền sau khi đã lấy khóa trong cùng transaction.
2. P1, outbox/outbox.repository.ts dòng 134. Đặt hai job FAILED có receipt đúng hạn, nhận recovery rồi đưa recover_at về quá khứ, giữ nguyên claim_id. canRecover trả false nhưng failRecovery vẫn ghi last_error, dời recover_at và phát OUTBOX_RECOVERY_FAILED. Kiểm tra cả trường hợp chưa có worker mới và sau takeover. Chưa thấy thay đổi invoice trong hai phép thử.
3. P2, validation.filter.ts dòng 29. Nest cục bộ với middleware, filter, ValidationPipe và PostgreSQL thật, service thanh toán được thay bằng stub vì cả hai request phải bị chặn trước handler. POST charge với JSON hợp lệ sai DTO trả 400 và có một sự kiện. JSON sai cú pháp trả 400 nhưng tổng sự kiện vẫn là một. Test riêng lỗi parse và xác nhận không ghi payload, token hay tạo attempt.

## Phân loại SQL trực tiếp

Đường dẫn tính từ apps/api/src.

| Vị trí                                               | Đánh giá                                                                                      |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| persistence/database-time.ts:4                       | Giữ đồng hồ PostgreSQL khi cần thời điểm thực sau chờ khóa.                                   |
| persistence/transaction-lock.ts:5                    | Giữ advisory lock theo khóa nghiệp vụ kể cả khi chưa có dòng.                                 |
| payment/admission/payment-admission-pool.ts:88       | Giữ giới hạn thời gian transaction nhàn rỗi.                                                  |
| payment/admission/payment-admission-pool.ts:91       | Giữ statement timeout sau admission.                                                          |
| payment/admission/payment-admission-pool.ts:107      | Giữ statement timeout ngắn trong bước đăng ký.                                                |
| payment/admission/payment-admission.repository.ts:25 | Giữ thao tác tra link và khóa shared cùng câu lệnh.                                           |
| outbox/outbox.repository.ts:23                       | Giữ claim theo lô, SKIP LOCKED, cấp lease và tính retry nguyên tử.                            |
| outbox/outbox.repository.ts:101                      | Giữ claim recovery theo điều kiện hai job và receipt.                                         |
| payment/admission/rejection-audit.ts:17              | Có thể dùng QueryBuilder. INSERT SELECT hiện phù hợp vì ghi một lần kể cả link không tồn tại. |
| outbox/outbox.repository.ts:163                      | UNION ALL phù hợp. LIMIT thiếu thứ tự ổn định, cần kiểm tra khi tồn đọng vượt 100 dòng.       |
| outbox/outbox.repository.ts:65                       | Ưu tiên sửa quyền ghi sau khi khóa. Có thể dùng TypeORM trong transaction.                    |
| outbox/outbox.repository.ts:134                      | Có thể dùng conditional update và affected, kiểm tra cả hạn recovery sau khóa.                |

## Nhận xét cấu trúc

- OutboxRepository đang quyết định backoff và audit bên cạnh SQL. Payment và Outbox cùng cập nhật outbox, Invoice và Payment cùng xử lý expiry. Cần rõ nơi quyết định chuyển trạng thái, tiếp tục dùng chung transactional manager.
- PaymentJob.kind là string và Claim khai báo claim_id luôn là string trong khi dòng FAILED của CTE trả null. Tách kiểu dữ liệu thô và claim còn hiệu lực. Hai kiểu InvoiceRow khác nghĩa và hai lớp chuyển đổi cho invoice merchant.
- PaymentAdmissionPool được đánh dấu Optional và có fallback, trong khi bootstrap HTTP yêu cầu pool. ConfigService, settings đọc process.env và new ConfigService cùng tồn tại. Kiểm tra cấu hình lúc khởi động và giảm khác biệt giữa test và runtime.
- Invoice list và reconciliation list không giới hạn số dòng. Batch giới hạn song song nhưng không giới hạn tổng số lần refresh. Đây là rủi ro khi tăng tải, chưa có số liệu latency.

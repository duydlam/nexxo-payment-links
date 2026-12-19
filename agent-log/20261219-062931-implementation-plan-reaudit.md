<!-- nexxo-fp: 75b22f35 -->

# Rà soát lại kế hoạch Payment Links sau khi chốt kiểm thử và bằng chứng PR

Đối chiếu [kế hoạch](../implementation-plan.md) với [requirements](../requirements.md), [solution](../solution.md) và [audit trước](20261219-062238-implementation-plan-audit.md). Cả 45 mã AC đều có mặt và 30 task không có vòng phụ thuộc. Còn ba điểm ưu tiên ảnh hưởng đến khả năng kiểm chứng. Các nhận xét dưới đây áp dụng cho kế hoạch, chưa kết luận ứng dụng có lỗi.

## 1. Ba điểm ưu tiên

### A. T26 và T28 chưa có nguồn dữ liệu cho ảnh đối soát

[T26](../implementation-plan.md#L91) cần thể hiện cả hai lý do đối soát. [T27–T28](../implementation-plan.md#L106) yêu cầu chạy từ DB trống và kiểm tra lại đúng commit PR. [AC-42–43](../requirements.md#L223) cần hai giao dịch thành công khác mã cho cùng attempt. Trong luồng chuẩn, [mock dùng lại cùng mã](../solution.md#L321). Bấm lại sau thất bại tạo attempt khác. Chỉnh delay vượt timeout chỉ giúp tạo `Late Success`.

T22 có thể đưa phản hồi khác mã vào kiểm thử BE theo [mục 8](../solution.md#L620). T26 chưa ghi cách tái tạo tình huống trong DB mà Chrome đang đọc. Không thể mặc định dữ liệu kiểm thử BE còn tồn tại ở local, nhất là sau T27.

**Cần chốt cách chuẩn bị dữ liệu local.** Có thể dùng lại kịch bản của T22 để đưa phản hồi mô phỏng qua service hoặc tạo trực tiếp dữ liệu mẫu cho riêng bước kiểm tra giao diện. Cả hai giữ nguyên hai nút thanh toán và không thêm endpoint công khai. Bằng chứng phải phân biệt kết quả kiểm tra phân loại của BE với kết quả hiển thị và phân quyền của UI. Kiểm tra đủ bảy nhóm thông tin, đúng merchant và không có thao tác xử lý.

### B. T21 có thể chạy khi worker vẫn dùng service giả

[T16](../implementation-plan.md#L74) dùng service giả đến T18. [T21](../implementation-plan.md#L86) chỉ chờ T16 nhưng yêu cầu thử mất Redis và restart. T18 và T21 có thể chạy cùng đợt. T21 kiểm tra được ngân sách retry và quyền nhận việc, chưa chắc kiểm chứng được kết quả thanh toán sau gián đoạn.

Giữ T21 cho phần retry độc lập. Giao rõ cho [T24](../implementation-plan.md#L89) kiểm tra gián đoạn trên hệ thống đã ghép vì T24 đã chờ cả T18 và T21. Theo [quy tắc phục hồi](../solution.md#L551), dừng riêng API thì worker vẫn có thể nhận kết quả đúng hạn. Nếu worker hoặc Redis dừng tới giây 35 và lúc đó mới nhận thành công, phải ghi timeout và một mục `Late Success`. Nếu đã nhận ở giây 29.999, commit ở giây 35 vẫn tính đúng hạn. Không đồng nhất thời điểm đến hạn mock với thời điểm thực nhận.

### C. Bảng AC chưa chỉ rõ ai kiểm tra đầy đủ các mốc tranh chấp

[T15, T16](../implementation-plan.md#L73), [T23–T24](../implementation-plan.md#L88) đã có các quy tắc tổng quát. Các ví dụ quyết định kết quả tiền dưới đây cần được ghi thành phép thử đích danh hoặc dẫn chiếu trực tiếp để người thực hiện không chỉ thử đường thành công.

| Nơi kiểm tra | Điều kiện phân biệt                                                                                 | Kết quả theo tài liệu gốc                                                                                                                                                                                                               |
| ------------ | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T15, T24     | Chờ khóa 10 giây trước khi tạo attempt. Kết quả sau 25, 29.999, 30.000 và 30.001 giây kể từ khi tạo | Hai lần đầu `paid`, hai lần sau timeout và ghi `Late Success`. [AC-33](../requirements.md#L209)                                                                                                                                         |
| T15, T24     | Transaction nhận phản hồi đúng hạn vẫn mở khi timeout chạy                                          | Chờ commit hoặc rollback. Nếu rollback, xét phản hồi hợp lệ khác trước khi kết luận timeout. [Bảng kết quả](../solution.md#L338)                                                                                                        |
| T16, T21     | Đúng `lockedUntil` khi chưa ai tiếp quản. Thử ghi lại sau khi đã đổi `claimId`                      | Worker cũ không ghi nghiệp vụ, audit, đối soát hay lịch retry ở cả hai thời điểm. [Quyền xử lý](../solution.md#L389)                                                                                                                    |
| T23          | Đổi hạn link, delay và timeout khi A đang xử lý. Tạo attempt mới trên invoice cũ và tạo invoice mới | A giữ mốc cũ. Attempt mới dùng cấu hình mới nhưng không gia hạn invoice cũ. [AC-34](../requirements.md#L210)                                                                                                                            |
| T24          | Cả hai Outbox đã `FAILED`. Người dùng làm mới trước khi hết lượt, rồi thử riêng sau khi đã hết lượt | Trước khi hết lượt, API áp dụng kết quả đúng hạn và worker không ghi lặp. Sau khi hết lượt, API chỉ trả `pending`. Thử lịch 130/190/250 ở kịch bản riêng không có truy cập. [API](../solution.md#L353) và [worker](../solution.md#L474) |

## 2. Những chỗ cần chỉnh nhẹ trong lần cập nhật kế hoạch sau

- **T02–T03.** [T02](../implementation-plan.md#L45) đứng trước migration và worker. Nên ghi đây là thử nghiệm độc lập bằng hai kết nối, nêu đầu ra cho T03 và T13 để nhận biết request trước hạn còn sống hay đã rollback. T23 kiểm lại trên ứng dụng thật. [Điểm còn cần kiểm chứng](../solution.md#L532)
- **T12 và invoice 0.** [Điều kiện qua phase 2](../implementation-plan.md#L67) nói không thanh toán được invoice 0. T12 có thể xong trước T13. Lúc này chỉ chứng minh được `paid`, link chỉ đọc và không có attempt khi tạo. Giao T18 gửi lệnh trực tiếp đến API trên invoice 0, xác nhận từ chối và không có charge, attempt hay Outbox theo [AC-05](../requirements.md#L161).
- **T09–T11.** Ghi rõ JWT TTL có thể cấu hình, tải lại không gia hạn, tab tạm dừng xử lý logout khi mở lại, link công khai độc lập với ID quản lý. [Phiên](../solution.md#L58) và [link](../solution.md#L92)
- **T17, T28.** [AC-08](../requirements.md#L164) yêu cầu thử mở lại ngay sau thất bại khi invoice vẫn `unpaid`. Nếu chỉ mở lại sau khi retry thành công thì chưa xác nhận được việc ẩn lỗi cũ. Tách hai tab và kiểm tra luồng này trước khi trả lại trên cùng link.
- **T27–T28.** [Kiểm tra mất phản hồi](../implementation-plan.md#L112) cần phân biệt lần chưa tới backend và lần mất phản hồi sau commit. Test BE chưa chứng minh FE giữ nguyên key và payload, không tự gửi lại khi gặp 5xx hoặc timeout. Kiểm tra hành vi trên cả tạo invoice và thanh toán, chỉ ghi kết quả so sánh, không chụp key. [Quy tắc retry](../requirements.md#L95)
- **Bảng bằng chứng.** [T28](../implementation-plan.md#L109) là lần kiểm tra local trên commit PR nhưng [bảng tổng hợp](../implementation-plan.md#L129) chưa gắn T28 cho các nhóm link công khai, hủy và UI đối soát. Gắn kết quả cuối với đúng phiên bản, kể cả khi ảnh T19 hoặc T26 được chụp trước T27. T30 kiểm tra lại luồng chính trên production. Quy tắc kiểm tra ảnh hoặc video trước merge hiện được mô tả ở mức quy trình.

## 3. Đối chiếu các phát hiện cũ và các quyết định mới

| Hạng mục                       | Kết luận hiện tại                                                                                                                                                                                |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Bốn điểm ưu tiên ở audit trước | Đã tách kiểm thử service T14 và khi worker dừng T24. T20 dùng dữ liệu dựng sẵn, T18 và T28 kiểm tra A/B. T24 kiểm tra B chờ khóa. Chuẩn bị phát hành đã chuyển trước khi ghi nhận SHA tại T27.   |
| Đầu vào T12, T23, T25          | T12 nhận phần xem link từ T06 qua T11 và chờ T07. T23 chờ T18. T25 có thể chạy sớm vì T27 đã chờ T24, T26 và tổng hợp audit sau phục hồi.                                                        |
| Kiểm thử và phát hành          | T18 có 16 ca BE, T27 đưa vào CI, T28 kiểm tra Chrome thủ công và phải có ảnh hoặc video trong PR. T29 yêu cầu kiểm tra lại khi có commit mới. T30 kiểm tra sau deploy. Không yêu cầu Playwright. |
| Thời gian                      | Lịch retry 5/10/20 giây và phục hồi 130/190/250 giây khi hai Outbox lỗi ở giây 40 và 70 khớp cả hai thứ tự. Mốc đối soát muộn tính riêng từ lúc bản ghi kết quả chuyển sang `FAILED`.            |

## 4. Phạm vi và bằng chứng audit

- Công cụ và model là Codex / GPT-6. Chỉ tạo `agent-log/20261219-062931-implementation-plan-reaudit.md`. Kiểm tra fingerprint, Prettier, liên kết và đối chiếu dòng nguồn. Không triển khai, chạy test nghiệp vụ, mở PR hoặc deploy.
- Kiểm tra đồ thị bằng sắp xếp topo cho 30 task, 6 phase và 4 vai trò. Mỗi task được phân công một lần. Không có vòng kể cả khi thêm thứ tự đề xuất của từng người. T27 phụ thuộc trực tiếp hoặc gián tiếp vào đủ T01–T26. Mọi task đều dẫn đến T30. Bảng có 45 mã duy nhất, khớp chính xác danh sách AC gốc. Kiểm tra 18 liên kết nội bộ trong kế hoạch.
- Tiền tố SHA-256 trước và sau audit của `implementation-plan.md` là `16d475569780`, `requirements.md` là `3e0ed49e6697` và `solution.md` là `086f691e222d`. Các nhận xét trên là kết quả rà tài liệu, chưa phải bằng chứng nghiệm thu ứng dụng.

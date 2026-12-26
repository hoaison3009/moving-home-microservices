# Demo Saga và truy vết phân tán

## Thực hiện bằng giao diện

Tại http://localhost:5173, tạo ba đơn mới theo TC01–TC04 trong README. Chỉ cần một báo giá hợp lệ và một lần cọc thành công cho từng đơn. Dùng giờ còn trống và thông tin giả. Ở vai trò dispatcher, mở đơn đã cọc, chọn xe, người phụ trách, thời lượng và **Kịch bản xác nhận lịch (demo)**.

| Ca | Chế độ | Quan sát trong thẻ Saga đặt lịch |
|---|---|---|
| TC09 | RETRY | Chọn “Lỗi hai lần, thành công lần 3”. Xác nhận lần 1, đợi 2 giây, thử lần 2, đợi 4 giây rồi lần 3 thành công. SUCCEEDED, đơn ASSIGNED, cọc được giữ. |
| TC10 | EXHAUST | Chọn “Lỗi cả 3 lần, nhả lịch và hoàn cọc”. Sau lần thứ ba, RELEASING → REFUNDING → COMPENSATED. Đơn CANCELLED, có dòng hoàn cọc. |
| TC11 | REJECT | Chọn “Từ chối ngay, nhả lịch và hoàn cọc”. Một lần xác nhận rồi bù. Dùng lại xe, người và giờ của TC10 để chứng minh lịch đã được giải phóng. |
| TC12 | Trace của TC10 | Mở liên kết Jaeger ở CONFIRMING lần 1. Đối chiếu Trace ID với log như hướng dẫn bên dưới. |

Dùng giờ khác cho TC09 vì xe và người vẫn có nhiệm vụ. Chế độ mặc định OK xác nhận ngay. HTTP 201 chỉ cho biết đã giữ lịch. HTTP 409 khi trùng xe hoặc người xảy ra trước khi giữ lịch, vì thế điều phối viên được chọn lại, đơn vẫn đã cọc. Thành công hoặc bù xong có thể mất thêm vài giây do thời gian phát và xử lý sự kiện.

## Kiểm tra tự động

Chạy trong PowerShell từ thư mục có compose.yaml sau khi dịch vụ đã sẵn sàng.

```powershell
docker compose exec -T gateway node scripts/saga.mjs
```

Script tạo ba đơn theo thứ tự EXHAUST, REJECT, RETRY để dùng lại cùng một bộ xe, người, giờ. Chương trình kiểm tra quyền xem nhật ký, số lần thử, trạng thái cuối, số tiền hoàn, khả năng tái sử dụng lịch, việc từ chối thu cọc lần hai và các dịch vụ xuất hiện trong Jaeger. Kết quả mong đợi là dòng PASS cuối cùng. Script cần Jaeger đang hoạt động. Dữ liệu được giữ để trình diễn. Nếu chạy trực tiếp trên máy với Node 22 trở lên, dùng `node scripts/saga.mjs` sau khi Compose đã chạy.

## Tìm một yêu cầu qua nhiều dịch vụ

- Saga ID gắn với tiến trình đặt lịch từ lúc duyệt giá đến khi phân công xong hoặc bù xong. Xem GET /api/orders/{id}/saga bằng quyền xem đơn.
- Mỗi yêu cầu độc lập có thể sinh Trace ID mới. Lấy mã từ header X-Trace-Id của POST /api/assignments, từ dòng in bởi script hoặc nút Trace ID trong thẻ Saga. Jaeger ở http://localhost:16686. Chọn liên kết của bước CONFIRMING để xem cả nhánh thử lại và bù. Chờ vài giây rồi tải lại nếu mới có một phần trace.
- Trong PowerShell, sao chép Trace ID rồi dùng lệnh dưới đây. Có thể thay bằng Saga ID để lọc các dòng nghiệp vụ của cả quá trình.

```powershell
$ma = (Get-Clipboard).Trim()
docker compose logs --no-color | Select-String -SimpleMatch $ma
```

Jaeger lưu tối đa 15.000 trace trong RAM. Trace có thể bị đẩy ra hoặc mất khi khởi động lại. Nhật ký Saga nằm trong PostgreSQL và còn sau docker compose down nếu giữ volume. Jaeger nhận trace qua OTLP HTTP cổng nội bộ 4318. Log ứng dụng ghi ra stdout. Máy không cần cài thêm dịch vụ logging.

## Đối chiếu mã nguồn

| Điểm kiểm tra | Vị trí và cơ chế |
|---|---|
| Điều phối | moving-order-service, BookingSaga.java. Ghi saga_instances, saga_steps và lệnh outbox trong giao dịch cục bộ. available_at lập lịch thử lại. |
| Giữ lịch | dispatch-service/saga.ts. Nhận confirm và release qua moving.dispatch. Ràng buộc lịch áp dụng cả khi HELD. |
| Hoàn cọc | payment-service, RefundConsumer.java. Nhận refund qua moving.refunds. Ghi refunds gắn với giao dịch gốc và trả refunded qua moving.orders. |
| Truyền ngữ cảnh | backend/common, Telemetry.java và Bus.java. Phía NestJS dùng backend/tracing.ts. Lưu ngữ cảnh W3C cùng thông điệp outbox và truyền qua header AMQP khi phát. |
| Trình bày | frontend/src/SagaPanel.tsx và infrastructure/jaeger.yaml. Mỗi nhóm bước cùng trace có một liên kết. |

Giới hạn ba lần chỉ áp dụng cho lỗi xác nhận lịch được phản hồi là tạm thời. Outbox tiếp tục thử gửi khi hạ tầng phục hồi. Khi có yêu cầu đối soát, kiểm tra trạng thái MANUAL_REVIEW, log và hàng đợi moving.dead trong RabbitMQ. Chưa có tác vụ tự phát hiện mọi phản hồi bị mất hoặc màn hình phát lại. Không dùng nút xóa hàng đợi trong lúc chạy. Giao dịch thu và hoàn đều là mô phỏng.

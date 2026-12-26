# Nhà Mới — Hệ thống quản lý dịch vụ chuyển nhà

Bài tập lớn Kiến trúc và thiết kế phần mềm. Bản demo chạy cục bộ bằng Docker Compose V2. Không cần cài JDK, Node, Maven, PostgreSQL hay RabbitMQ trên máy nếu chạy bằng Compose. Chỉ dùng dữ liệu giả lập.

**[Hướng dẫn Saga, Jaeger và kiểm thử TC09–TC12](docs/SAGA.md)**

Nếu đang chạy phiên bản cũ, thực hiện `docker compose down` trong thư mục cũ trước khi khởi chạy. Giải nén sang thư mục mới. Tên dự án Compose là moving-home-saga nên volume dữ liệu tách riêng với bản trước. Không cần xóa dữ liệu cũ.

## 1. Chạy trên Windows

1. Cài và mở Docker Desktop với Linux containers. Đợi Docker Engine hoạt động. Cần Internet cho lần tải image và thư viện đầu tiên. Để trống cổng 5173, 15672 và 16686.
2. Giải nén cả thư mục vào đường dẫn ngắn, ví dụ D:\Projects\moving-home-saga. Nhấp đúp **demo.cmd**. Script dựng ứng dụng, kiểm tra bảy tiến trình backend và mở trình duyệt. Nếu cửa sổ in lỗi, đọc phần xử lý sự cố bên dưới.
3. Có thể chạy bằng PowerShell tại thư mục chứa compose.yaml thay cho bước 2.

```powershell
docker compose config --quiet
docker compose up -d --build
docker compose exec -T gateway node scripts/ready.mjs
docker compose ps
```

Mở [http://localhost:5173](http://localhost:5173). Cổng quản lý RabbitMQ ở [http://localhost:15672](http://localhost:15672) với demo / local_queue. Jaeger ở [http://localhost:16686](http://localhost:16686). Cả ba cổng chỉ mở trên 127.0.0.1. Các endpoint nghiệp vụ dùng tiền tố /api trên cùng địa chỉ web.

## 2. Phiên đăng nhập

Mật khẩu ban đầu cho bảy tài khoản là **Demo@123**. Tên đăng nhập phân biệt theo từng người, vai trò cố định. Dùng các thẻ mới mở trực tiếp từ thanh địa chỉ để giữ riêng phiên khách hàng, kinh doanh, điều phối và vận chuyển. Token được lưu trong sessionStorage của thẻ. Đăng xuất làm mất hiệu lực các token của cùng tài khoản.

| Tài khoản | Quyền chính |
|---|---|
| customer, customer2 | Xem đơn của mình, tạo đơn, duyệt giá, thanh toán |
| sales | Tiếp nhận khảo sát, lập báo giá |
| dispatcher | Quản lý xe, phân công |
| mover, mover2 | Thực hiện nhiệm vụ được giao |
| admin | Quản lý tài khoản, giá, xe và hỗ trợ điều phối, kinh doanh |

## 3. Demo và chụp minh chứng

Giữ nguyên đơn giá mặc định để khớp số tiền trong báo cáo. Chờ vài giây sau mỗi thao tác phát sự kiện. Có thể bấm nút tải lại trên màn hình.

| Ca | Các bước và kết quả cần đối chiếu |
|---|---|
| TC01 | customer → Tạo yêu cầu. Nhập hai địa chỉ khác nhau, thông tin liên hệ giả, thời điểm trong tương lai và đồ đạc. Ghi lại mã CN. |
| TC02 | sales → mở đơn → Tiếp nhận khảo sát. Chọn 15 km, 3 nhân viên, cầu thang và đóng gói. Tính thử → Gửi báo giá. Tổng 1.675.000 đồng. |
| TC03 | customer → Yêu cầu báo lại. sales gửi lại với cùng thông số. customer đồng ý, chọn Thất bại và thanh toán. Có giao dịch FAILED, đơn vẫn chờ cọc. |
| TC04 | Chọn Mất phản hồi sau khi thu, nhấn Thanh toán, sau đó Thử lại cùng khóa. Có đúng một lần cọc thành công 502.500 đồng. |
| TC05 | dispatcher → mở đơn đã cọc → chọn xe, Quốc Huy (mover) và 2 giờ. Tạo thêm một đơn cùng giờ và cọc thành công. Chọn lại xe cũ với Đức Nam (mover2) để quan sát lỗi trùng lịch. Dùng xe khác và người khác nếu muốn tiếp tục đơn thứ hai. |
| TC06 | mover → Lịch vận chuyển → mở chuyến thứ nhất → bấm lần lượt sáu nút xác nhận đến Hoàn thành. Đơn chờ tất toán. |
| TC07 | customer → Thanh toán thành công 1.172.500 đồng. Kiểm tra hai khoản thu, trạng thái Hoàn thành và Thông báo. |
| TC08 | Chạy script dưới đây và chụp 8 dòng OK từ cửa sổ PowerShell. |

```powershell
docker compose exec -T gateway node scripts/smoke.mjs
docker compose exec -T gateway node scripts/saga.mjs
```

smoke.mjs đi qua Gateway với PostgreSQL và RabbitMQ, tự tạo ba đơn gồm một đơn hủy, một đơn hoàn tất và một đơn đã cọc dùng thử xung đột. Không chạy trên dữ liệu thật. Mỗi lần chạy giữ lại dữ liệu. Đảm bảo tài khoản mặc định chưa bị khóa, chưa đổi mật khẩu và còn xe hoạt động. Nếu giờ ngẫu nhiên trùng một chuyến đã có, kiểm tra lịch và chạy lại. Script kiểm tra 5 yêu cầu đồng thời có cùng Idempotency-Key và chặn key khác cho cùng kỳ thu.

saga.mjs tạo thêm ba đơn và truy vấn trực tiếp Jaeger để xác minh trace. Xem [hướng dẫn từng bước](docs/SAGA.md).

Các kiểm thử đơn vị chạy trong bước dựng image. Nếu đã cài công cụ lập trình trên máy, có thể chạy riêng từ thư mục gốc như sau.

```powershell
cd backend
mvn test
npm ci
npm test
cd ../frontend
npm ci
npm run build
cd ..
```

## 4. Cấu trúc và luồng dữ liệu

| Thư mục | Tiến trình và cổng nội bộ |
|---|---|
| backend/identity-service | Spring Boot 8081, tài khoản, JWT và BCrypt |
| backend/moving-order-service | Spring Boot 8082, đơn, lịch sử, consumer moving.orders |
| backend/pricing-service | Spring Boot 8083, đơn giá, báo giá theo phiên bản |
| backend/payment-service | Spring Boot 8084, giao dịch mô phỏng, idempotency |
| backend/common | Thư viện kỹ thuật Java dùng chung |
| backend/api-gateway | NestJS 3000, xác thực qua Identity và chuyển tiếp yêu cầu |
| backend/dispatch-service | NestJS 3001, điều phối, GiST và tstzrange |
| backend/notification-service | NestJS 3002, consumer moving.notes, SSE và lịch sử thông báo |
| frontend | React, TypeScript, Vite, Tailwind CSS, RTK Query, Nginx |
| docs/uml | 11 sơ đồ PNG và mã PlantUML chỉnh sửa được |

Mỗi dịch vụ nghiệp vụ sở hữu một database trong PostgreSQL 17. Tệp infrastructure/init.sql chỉ chạy khi khởi tạo volume rỗng. Flyway và TypeORM tạo bảng của từng dịch vụ. Pricing, Payment và Dispatch ghi outbox rồi chuyển sự kiện đến moving.orders. Order ghi inbox và lịch sử, sau đó phát moving.notes. Notification lưu bản ghi và đẩy SSE. Mỗi dịch vụ chạy một instance. Khách chỉ được tự hủy trước khi duyệt giá. Saga có thể hủy sau khi nhả lịch và hoàn cọc mô phỏng. Mức cọc là 30%. Một xe, một nhân viên phụ trách mỗi chuyến. Nhân công báo giá là số lượng tính tiền.

## 5. Dừng và xử lý sự cố

```powershell
docker compose logs --tail=80 identity orders payment dispatch
docker compose logs --tail=80 gateway notification pricing rabbit
docker compose down
```

- Dừng bằng lệnh trên giữ dữ liệu. Dựng lại bằng docker compose up -d --build sau khi sửa mã. Tránh dùng tùy chọn xóa volume nếu muốn giữ đơn và lịch sử.
- Nếu giao diện báo 502 hoặc 503 ngay sau khi mở, chạy lại scripts/ready.mjs qua gateway như mục 1. Kiểm tra docker compose ps và log của service có trạng thái Restarting hoặc Exited.
- Nếu thiếu bộ nhớ, tăng tài nguyên Docker Desktop hoặc dựng tuần tự bằng docker compose --parallel 1 build rồi chạy docker compose up -d.
- Nếu không tải được image, Maven hoặc npm, kiểm tra Internet và cấu hình proxy của Docker Desktop. Nếu cổng bị chiếm, dừng ứng dụng đang dùng cổng hoặc đổi cổng phía máy trong compose.yaml rồi mở URL mới.
- Mã này dành cho demo local. Không công khai các cổng nội bộ. Không có thanh toán ngân hàng thật, email, GPS, dịch vụ Redis hay cụm nhiều máy. Các mật khẩu mẫu và cơ chế tin cậy danh tính từ gateway chỉ dùng trong mạng demo.

## 6. Phạm vi xác minh

Đã chạy 8 kiểm thử JUnit, 5 kiểm thử Node, build React, 8 nhóm kiểm tra tích hợp cũ và 3 kịch bản Saga kèm truy vấn trace. Đã mở trace bù trên Chromium. Các tiến trình chạy trực tiếp trên Linux, JDK 21, Node 24, PostgreSQL 17, RabbitMQ 4 và Jaeger 2.23.0. Tệp Compose dùng Node 22. Đã kiểm tra cấu hình Compose và cấu hình Jaeger. Chưa khởi động Docker Engine hoặc Docker Desktop trong môi trường tạo gói.

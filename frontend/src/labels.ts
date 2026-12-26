export const state: Record<string, string> = {
  PENDING: "Chờ tiếp nhận",
  SURVEYING: "Đang khảo sát",
  QUOTED: "Chờ duyệt giá",
  CONFIRMED: "Chờ đặt cọc",
  DEPOSIT_PAID: "Chờ điều phối",
  RESERVING: "Đang giữ lịch",
  REFUND_PENDING: "Đang xử lý hoàn cọc",
  ASSIGNED: "Đã phân công",
  IN_PROGRESS: "Đang chuyển",
  DELIVERED: "Chờ tất toán",
  COMPLETED: "Hoàn thành",
  CANCELLED: "Đã hủy",
  HELD: "Tạm giữ",
  ACCEPTED: "Đã nhận việc",
  ARRIVED: "Đã đến điểm đi",
  LOADING: "Đang bốc hàng",
  TRANSPORTING: "Đang di chuyển",
  UNLOADING: "Đang dỡ hàng",
};
export const roles: Record<string, string> = {
  CUSTOMER: "Khách hàng",
  SALES: "Kinh doanh",
  DISPATCHER: "Điều phối",
  MOVER: "Vận chuyển",
  ADMIN: "Quản trị",
};
export const prices: Record<string, string> = {
  truck: "Thuê xe",
  km: "Mỗi km",
  staff: "Mỗi nhân viên",
  stairs: "Cầu thang",
  packing: "Đóng gói",
  packageFee: "Gói cơ bản",
  hourly: "Mỗi giờ",
};
export const money = (n: any) => Number(n).toLocaleString("vi-VN") + " đ";
export const time = (s: string) =>
  new Date(s).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" });
export const flow = [
  "ASSIGNED",
  "ACCEPTED",
  "ARRIVED",
  "LOADING",
  "TRANSPORTING",
  "UNLOADING",
  "COMPLETED",
];

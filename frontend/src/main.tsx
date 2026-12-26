import { SagaPanel } from "./SagaPanel";
import { useState, useEffect, FormEvent, ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import {
  Truck,
  ArrowRight,
  ArrowLeft,
  LogOut,
  PackageOpen,
  ClipboardList,
  Users,
  Wallet,
  Bell,
  RefreshCw,
  Plus,
  KeyRound,
  CalendarDays,
  MapPin,
  CheckCircle2,
} from "lucide-react";
import { api, session, enter, store, subscribe, reload } from "./api";
import { roles, state, prices, money, time, flow } from "./labels";
import "./style.css";

type Fields = Record<string, any>;
const user = session()?.user,
  role = user?.role,
  customer = role === "CUSTOMER",
  admin = role === "ADMIN",
  sales = admin || role === "SALES",
  dispatch = admin || role === "DISPATCHER",
  mover = role === "MOVER";
function useRows(url: string, skip = false) {
  return (
    api.useListQuery(url, { skip, pollingInterval: url === "orders" ? 5000 : 0 }).currentData || []
  );
}
function form(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget)) as Fields;
}
function field(name: string, label: string, type = "text", value?: any) {
  return (
    <label key={name}>
      {label}
      <input
        required
        name={name}
        type={type}
        min={type === "number" ? 1 : undefined}
        defaultValue={value}
      />
    </label>
  );
}
const brand = (
  <div className="brand">
    <Truck size={30} /> Nhà Mới
  </div>
);
const badge = (x: string) => <span className={"tag " + x}>{state[x] || x}</span>;
function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="empty">
      <PackageOpen />
      {children}
    </div>
  );
}
function Login() {
  const [register, set] = useState(false),
    [login, setLogin] = useState("customer"),
    [err, error] = useState("");
  const [request, { isLoading }] = api.useWriteMutation();
  async function submit(e: FormEvent<HTMLFormElement>) {
    const body = form(e);
    error("");
    try {
      if (register) await request({ url: "auth/register", body }).unwrap();
      enter(await request({ url: "auth/login", body }).unwrap());
    } catch (e: any) {
      error(e.data?.message || "Chưa kết nối được hệ thống. Thử lại sau khi khởi động xong.");
    }
  }
  return (
    <main className="login">
      <section>
        {brand}
        <h1>
          Quản lý dịch vụ
          <br />
          chuyển nhà
        </h1>
        <p>Từ báo giá đầu tiên đến chuyến xe cuối cùng.</p>
        <div className="route">
          <MapPin />
          <i />
          <Truck size={40} />
          <i />
          <CheckCircle2 />
        </div>
      </section>
      <form className="panel" onSubmit={submit}>
        <h2>{register ? "Đăng ký khách hàng" : "Đăng nhập"}</h2>
        {!register && (
          <>
            <p>Chọn tài khoản demo</p>
            <div className="flex gap-2 flex-wrap">
              {Object.entries(roles).map(([r, n]) => (
                <button
                  className={login === r.toLowerCase() ? "" : "soft"}
                  type="button"
                  key={r}
                  onClick={() => setLogin(r.toLowerCase())}
                >
                  {n}
                </button>
              ))}
            </div>
          </>
        )}
        {register && field("name", "Họ tên")}
        <label>
          Tên đăng nhập
          <input
            required
            pattern="[a-zA-Z0-9_.\-]{3,60}"
            value={login}
            onChange={(e) => setLogin(e.target.value)}
          />
        </label>
        <label>
          Mật khẩu
          <input
            type="password"
            required
            minLength={8}
            maxLength={50}
            name="password"
            key={String(register) + login}
            defaultValue={register ? "" : "Demo@123"}
          />
        </label>
        <input type="hidden" name="username" value={login} />
        <button disabled={isLoading}>
          {register ? "Tạo tài khoản" : "Đăng nhập"} <ArrowRight />
        </button>
        {err && <p className="text-red-700">{err}</p>}
        <button
          className="link"
          type="button"
          onClick={() => {
            set(!register);
            setLogin(register ? "customer" : "");
            error("");
          }}
        >
          {register ? "Quay lại đăng nhập" : "Đăng ký tài khoản khách hàng"}
        </button>
      </form>
    </main>
  );
}
type Run = (url: string, body?: Fields, method?: string, key?: string) => Promise<any>;
function Quote({ o, run }: { o: Fields; run: Run }) {
  const [method, set] = useState("DISTANCE"),
    [preview, show] = useState<any>();
  return (
    <form
      className="panel"
      onChange={() => show(null)}
      onSubmit={async (e) => {
        const data = form(e),
          p = {
            ...data,
            units: Number(data.units || 1),
            workers: Number(data.workers),
            stairs: !!data.stairs,
            packing: !!data.packing,
            orderId: o.id,
          };
        if (preview) await run("quotations", p);
        else show(await run("quotations/preview", p));
      }}
    >
      <h3>Khảo sát và báo giá</h3>
      <div className="grid2">
        <label>
          Cách tính
          <select name="method" onChange={(e) => set(e.target.value)}>
            <option value="DISTANCE">Theo quãng đường</option>
            <option value="PACKAGE">Trọn gói cơ bản</option>
            <option value="HOURLY">Theo giờ</option>
          </select>
        </label>
        {method !== "PACKAGE" &&
          field("units", method === "DISTANCE" ? "Khoảng cách (km)" : "Số giờ", "number", 15)}
        {field("workers", "Số nhân viên", "number", 3)}
      </div>
      <div className="row">
        {["stairs", "packing"].map((x) => (
          <label key={x}>
            <input type="checkbox" name={x} defaultChecked /> {prices[x]}
          </label>
        ))}
      </div>
      <label>
        Ghi chú khảo sát
        <textarea name="note" />
      </label>
      {preview && <b>Tổng báo giá {money(preview.total)}</b>}
      <button>{preview ? "Gửi báo giá" : "Tính thử"}</button>
    </form>
  );
}
function Detail({
  o,
  run,
  back,
  vehicles,
  users,
  assignments,
}: {
  o: Fields;
  run: Run;
  back: () => void;
  vehicles: any[];
  users: any[];
  assignments: any[];
}) {
  const path = "orders/" + o.id,
    s = o.status;
  const history = useRows(path + "/history"),
    quotes = useRows("quotations/" + o.id, !sales && !customer),
    payments = useRows("payments/" + o.id, !admin && !customer);
  const task = assignments.find((a) => a.order_id === o.id);
  const [retry, setRetry] = useState<any>();
  async function pay(p: Fields, key: string) {
    setRetry({ p, key });
    const result = await run("payments", p, "POST", key);
    if (result) setRetry(null);
  }
  return (
    <>
      <button className="link" onClick={back}>
        <ArrowLeft />
        Danh sách đơn
      </button>
      <div className="columns">
        <div className="stack">
          <section className="panel">
            <div className="row justify-between">
              <h2>{o.code}</h2>
              {badge(s)}
            </div>
            <div className="trip">
              <b>{o.origin}</b>
              <ArrowRight />
              <b>{o.destination}</b>
            </div>
            <p>
              Ngày chuyển <b>{time(o.scheduled)}</b>
            </p>
            <p>
              Liên hệ <b>{o.contact}</b>
            </p>
            <p>Đồ đạc và yêu cầu</p>
            <div>{o.items}</div>
            {o.total > 0 && <h3>{money(o.total)}</h3>}
            <div className="row">
              {sales && s === "PENDING" && (
                <button onClick={() => run(path + "/survey")}>Tiếp nhận khảo sát</button>
              )}
              {customer && s === "QUOTED" && (
                <>
                  <button onClick={() => run(path + "/accept", { quote: o.quote })}>
                    Đồng ý báo giá
                  </button>
                  <button className="soft" onClick={() => run(path + "/revise", { quote: o.quote })}>
                    Yêu cầu báo lại
                  </button>
                </>
              )}
              {(customer || sales) && ["PENDING", "SURVEYING", "QUOTED"].includes(s) && (
                <button
                  className="warn"
                  onClick={() => confirm("Hủy đơn này?") && run(path + "/cancel")}
                >
                  Hủy đơn
                </button>
              )}
            </div>
          </section>
          {sales && s === "SURVEYING" && <Quote o={o} run={run} />}
          {customer && (["CONFIRMED", "DELIVERED"].includes(s) || retry) && (
            <form
              className="panel"
              onSubmit={(e) => {
                const d = form(e);
                void pay(
                  {
                    orderId: o.id,
                    scenario: d.scenario,
                    kind: s === "CONFIRMED" ? "DEPOSIT" : "FINAL",
                  },
                  crypto.randomUUID(),
                );
              }}
            >
              <h3>Thanh toán giả lập</h3>
              {retry ? (
                <>
                  <p>Nếu mất phản hồi, hãy truy vấn lại bằng khóa cũ.</p>
                  <button type="button" onClick={() => pay(retry.p, retry.key)}>
                    Thử lại cùng khóa
                  </button>
                  <button className="soft" type="button" onClick={() => setRetry(null)}>
                    Đóng
                  </button>
                </>
              ) : (
                <>
                  <b>
                    {s === "CONFIRMED"
                      ? "Đặt cọc 30% • " + money(Math.round(o.total * 0.3))
                      : "Còn lại • " + money(o.total - Math.round(o.total * 0.3))}
                  </b>
                  <select name="scenario">
                    <option value="OK">Thành công</option>
                    <option value="FAIL">Thất bại</option>
                    <option value="TIMEOUT">Mất phản hồi sau khi thu</option>
                  </select>
                  <button>Thanh toán</button>
                </>
              )}
            </form>
          )}
          {dispatch && !task && s === "DEPOSIT_PAID" && (
            <form
              className="panel"
              onSubmit={(e) => {
                const b = form(e);
                run("assignments", { ...b, hours: Number(b.hours), orderId: o.id });
              }}
            >
              <h3>Phân công chuyến</h3>
              <label>
                Xe
                <select name="vehicle" required>
                  {vehicles
                    .filter((x) => x.active)
                    .map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.plate} • {v.kind}
                      </option>
                    ))}
                </select>
              </label>
              <label>
                Người phụ trách
                <select name="mover" required>
                  {users
                    .filter((x) => x.active && x.role === "MOVER")
                    .map((v) => (
                      <option value={v.id} key={v.id}>
                        {v.name}
                      </option>
                    ))}
                </select>
              </label>
              {field("hours", "Thời lượng (giờ)", "number", 2)}
              <label>
                Kịch bản xác nhận lịch (demo)
                <select name="mode">
                  <option value="OK">Thành công ngay</option>
                  <option value="RETRY">Lỗi hai lần, thành công lần 3</option>
                  <option value="EXHAUST">Lỗi cả 3 lần, nhả lịch và hoàn cọc</option>
                  <option value="REJECT">Từ chối ngay, nhả lịch và hoàn cọc</option>
                </select>
              </label>
              <p>
                Chỉ mô phỏng trên máy cục bộ. Hai kịch bản cuối sẽ hủy đơn và ghi khoản hoàn cọc giả
                lập.
              </p>
              <button>Phân công</button>
            </form>
          )}
          {task && (
            <section className="panel">
              <h3>
                {task.plate} • {task.mover_name}
              </h3>
              <p>
                {time(task.starts)} – {time(task.ends)}
              </p>
              {badge(task.status)}
              {mover && task.status !== "HELD" && task.status !== "COMPLETED" && (
                <button
                  onClick={() => run("assignments/" + task.id + "/next", { status: task.status })}
                >
                  Xác nhận • {state[flow[flow.indexOf(task.status) + 1]]}
                </button>
              )}
            </section>
          )}
          {o.sagaId && (
            <SagaPanel
              id={o.id}
              sagaId={o.sagaId}
              live={["CONFIRMED", "DEPOSIT_PAID", "RESERVING", "REFUND_PENDING"].includes(s)}
            />
          )}
          {quotes.map((q) => (
            <section className="panel" key={q.id}>
              <h3>
                {q.id === o.quote ? "Báo giá hiện tại" : "Báo giá trước"} • {money(q.total)}
              </h3>
              <p>
                {q.method === "DISTANCE"
                  ? q.units + " km"
                  : q.method === "PACKAGE"
                    ? "Trọn gói"
                    : q.units + " giờ"}{" "}
                • {q.workers} nhân viên {q.stairs ? " • Cầu thang" : ""}
                {q.packing ? " • Đóng gói" : ""}
              </p>
              <div>
                Vận chuyển {money(q.base)} · Nhân công {money(q.labor)} · Phụ phí {money(q.extra)}
              </div>
              <p>{q.note}</p>
            </section>
          ))}
        </div>
        <div className="stack">
          <section className="panel">
            <h3>Lịch sử đơn</h3>
            {history.map((v, i) => (
              <div className="step" key={i}>
                <CheckCircle2 />
                <div>
                  {state[v.state]}
                  <p>{time(v.at_time)}</p>
                </div>
              </div>
            ))}
          </section>
          {payments.length > 0 && (
            <section className="panel">
              <h3>Giao dịch</h3>
              {payments.map((v) => (
                <div className="line" key={v.id}>
                  <b>
                    {v.kind === "DEPOSIT" ? "Đặt cọc" : "Tất toán"} · {money(v.amount)}
                  </b>
                  <p>
                    {v.status === "SUCCESS" ? "Thành công" : "Thất bại"} • {time(v.created)}
                  </p>
                  {v.refund_id && (
                    <div className="mt-2 text-teal-800">
                      <b>Đã hoàn cọc · {money(v.refund_amount)}</b>
                      <p>{time(v.refunded_at)}</p>
                      <p>Mã hoàn · {v.refund_id}</p>
                    </div>
                  )}
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </>
  );
}
function App() {
  const [page, go] = useState("orders"),
    [id, select] = useState(""),
    [msg, tell] = useState(""),
    [q, search] = useState(""),
    [filter, set] = useState("");
  const [write, { isLoading }] = api.useWriteMutation();
  const orders = useRows("orders"),
    users = useRows("users", !dispatch),
    vehicles = useRows("vehicles", !dispatch),
    assignments = useRows("assignments", !dispatch && !mover),
    notes = useRows("notifications");
  const { data: rates } = api.useRatesQuery(undefined, { skip: !admin });
  useEffect(subscribe, []);
  useEffect(() => {
    if (msg) {
      const t = setTimeout(() => tell(""), 4500);
      return () => clearTimeout(t);
    }
  }, [msg]);
  const run: Run = async (url, body = {}, method = "POST", key) => {
    try {
      const result = await write({
        url,
        method,
        body,
        headers: key ? { "Idempotency-Key": key } : undefined,
      }).unwrap();
      if (!url.endsWith("preview"))
        tell(result?.status === "FAILED" ? "Giao dịch thất bại" : "Đã ghi nhận");
      setTimeout(reload, 1200);
      return result ?? true;
    } catch (e: any) {
      tell(e.data?.message || "Không thể xử lý. Kiểm tra dữ liệu và kết nối.");
      return null;
    }
  };
  function open(id: string) {
    select(id);
    go("detail");
    reload();
    window.scrollTo(0, 0);
  }
  const o = orders.find((x) => x.id === id),
    unread = notes.filter((x) => !x.seen).length;
  const nav: [string, string, typeof Truck, boolean][] = [
    ["orders", "Đơn chuyển nhà", ClipboardList, true],
    ["trips", "Lịch vận chuyển", CalendarDays, dispatch || mover],
    ["cars", "Phương tiện", Truck, dispatch],
    ["users", "Tài khoản", Users, admin],
    ["rates", "Bảng giá", Wallet, admin],
    ["notes", "Thông báo", Bell, true],
    ["profile", "Cá nhân", KeyRound, true],
  ];
  const title =
    page === "detail"
      ? "Chi tiết đơn"
      : page === "new"
        ? "Yêu cầu chuyển nhà"
        : nav.find((n) => n[0] === page)?.[1];
  const rows = orders.filter(
    (x) =>
      (!filter || x.status === filter) &&
      [x.code, x.origin, x.destination, x.contact].join(" ").toLowerCase().includes(q.toLowerCase()),
  );
  return (
    <div className="layout">
      <aside>
        {brand}
        <nav>
          {nav
            .filter((n) => n[3])
            .map(([p, n, Icon]) => (
              <button key={p} className={p === page ? "active" : ""} onClick={() => go(p)}>
                <Icon />
                {n}
                {p === "notes" && unread > 0 && <b>{unread}</b>}
              </button>
            ))}
        </nav>
        <div className="profile">
          <b>{user.name}</b>
          <p>{roles[role]}</p>
          <button
            onClick={async () => {
              await run("auth/logout");
              enter(null);
            }}
          >
            <LogOut />
            Đăng xuất
          </button>
        </div>
      </aside>
      <main className="work">
        <header>
          <h1>{title}</h1>
          <div className="row">
            <button title="Tải lại" className="soft" onClick={reload}>
              <RefreshCw />
            </button>
            {customer && page === "orders" && (
              <button onClick={() => go("new")}>
                <Plus />
                Tạo yêu cầu
              </button>
            )}
          </div>
        </header>
        {msg && (
          <button className="toast" onClick={() => tell("")}>
            {String(msg)} ×
          </button>
        )}
        <fieldset disabled={isLoading} className="stack min-w-0">
          {page === "orders" && (
            <>
              <div className="stats">
                {[
                  ["Tất cả", orders.length],
                  [
                    "Đang xử lý",
                    orders.filter((o) => !["CANCELLED", "COMPLETED"].includes(o.status)).length,
                  ],
                  ["Hoàn thành", orders.filter((o) => o.status === "COMPLETED").length],
                ].map(([n, v]) => (
                  <div key={n}>
                    <p>{n}</p>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
              <section className="panel">
                <div className="grid2">
                  <input
                    aria-label="Tìm kiếm"
                    placeholder="Tìm mã đơn, địa chỉ, liên hệ…"
                    value={q}
                    onChange={(e) => search(e.target.value)}
                  />
                  <select aria-label="Trạng thái" value={filter} onChange={(e) => set(e.target.value)}>
                    <option value="">Tất cả trạng thái</option>
                    {Object.entries(state)
                      .slice(0, 12)
                      .map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                  </select>
                </div>
                {rows.length === 0 ? (
                  <Empty>Chưa có đơn phù hợp</Empty>
                ) : (
                  rows.map((x) => (
                    <button key={x.id} onClick={() => open(x.id)} className="order">
                      <div>
                        <b>{x.code}</b>
                        <p>{time(x.scheduled)}</p>
                      </div>
                      <div>
                        {x.origin}
                        <p>→ {x.destination}</p>
                      </div>
                      <div>{badge(x.status)}</div>
                      <b>{x.total ? money(x.total) : "—"}</b>
                      <ArrowRight />
                    </button>
                  ))
                )}
              </section>
            </>
          )}
          {page === "new" && (
            <form
              className="panel"
              onSubmit={async (e) => {
                const d = form(e);
                const x = await run("orders", { ...d, scheduled: new Date(d.scheduled).toISOString() });
                if (x) {
                  search("");
                  set("");
                  open(x.id);
                }
              }}
            >
              <h3>Thông tin chuyến</h3>
              <div className="grid2">
                {field("origin", "Địa chỉ chuyển đi")}
                {field("destination", "Địa chỉ chuyển đến")}
                {field("contact", "Họ tên và số điện thoại")}
                {field("scheduled", "Ngày giờ dự kiến", "datetime-local")}
              </div>
              <label>
                Danh sách đồ đạc và yêu cầu đặc biệt
                <textarea name="items" required rows={4} />
              </label>
              <div className="row">
                <button>Gửi yêu cầu</button>
                <button type="button" className="soft" onClick={() => go("orders")}>
                  Quay lại
                </button>
              </div>
            </form>
          )}
          {page === "detail" &&
            (o ? (
              <Detail
                key={o.id}
                {...{ o, run, users, vehicles, assignments }}
                back={() => go("orders")}
              />
            ) : (
              <Empty>Đang đồng bộ đơn…</Empty>
            ))}
          {page === "trips" && (
            <section className="panel">
              {!assignments.length && <Empty>Chưa có lịch</Empty>}
              {assignments.map((a) => (
                <button key={a.id} className="order" onClick={() => open(a.order_id)}>
                  <b>{a.code}</b>
                  <div>
                    {time(a.starts)}
                    <p>đến {time(a.ends)}</p>
                  </div>
                  <div>
                    {a.plate}
                    <p>{a.mover_name}</p>
                  </div>
                  {badge(a.status)}
                  <ArrowRight />
                </button>
              ))}
            </section>
          )}
          {page === "cars" && (
            <>
              <form className="panel" onSubmit={(e) => run("vehicles", form(e))}>
                <div className="grid2">
                  {field("plate", "Biển số")}
                  {field("kind", "Loại xe")}
                </div>
                <button>Thêm xe</button>
              </form>
              {vehicles.map((v) => (
                <div className="panel" key={v.id}>
                  <div className="row justify-between">
                    <b>
                      {v.plate} • {v.kind}
                    </b>
                    <button className="soft" onClick={() => run("vehicles/" + v.id + "/toggle")}>
                      {v.active ? "Tạm ngừng xe" : "Đưa vào sử dụng"}
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}
          {page === "users" && (
            <>
              <form className="panel" onSubmit={(e) => run("users", form(e))}>
                <div className="grid2">
                  {field("name", "Họ tên")}
                  {field("username", "Tên đăng nhập")}
                  {field("password", "Mật khẩu (tối thiểu 8 ký tự)", "password")}
                  <label>
                    Vai trò
                    <select name="role">
                      {Object.entries(roles).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <button>Thêm tài khoản</button>
              </form>
              <section className="panel">
                {users.map((u) => (
                  <div className="line row justify-between" key={u.id}>
                    <div>
                      <b>{u.name}</b> @{u.username}
                      <p>{roles[u.role]}</p>
                    </div>
                    {u.id !== user.id && (
                      <button className="soft" onClick={() => run("users/" + u.id + "/toggle")}>
                        {u.active ? "Khóa" : "Mở khóa"}
                      </button>
                    )}
                  </div>
                ))}
              </section>
            </>
          )}
          {page === "rates" && rates && (
            <form
              className="panel"
              onSubmit={(e) =>
                run(
                  "rates",
                  Object.fromEntries(Object.entries(form(e)).map(([k, v]) => [k, Number(v)])),
                  "PUT",
                )
              }
            >
              <h3>Đơn giá (VNĐ)</h3>
              <div className="grid2">
                {Object.keys(prices).map((k) => field(k, prices[k], "number", rates[k]))}
              </div>
              <button>Lưu bảng giá</button>
            </form>
          )}
          {page === "notes" && (
            <section className="panel">
              <button className="soft" onClick={() => run("notifications/read")}>
                Đánh dấu tất cả đã đọc
              </button>
              {!notes.length && <Empty>Chưa có thông báo</Empty>}
              {notes.map((n) => (
                <button key={n.event_id} className="link line" onClick={() => open(n.order_id)}>
                  {!n.seen && "● "}
                  {n.code} • {state[n.state]}
                  <p>{time(n.created)}</p>
                </button>
              ))}
            </section>
          )}
          {page === "profile" && (
            <form
              className="panel"
              onSubmit={async (e) => {
                if (await run("auth/password", form(e))) enter(null);
              }}
            >
              <h2>{user.name}</h2>
              <p>
                @{user.username} • {roles[role]}
              </p>
              {field("password", "Mật khẩu cũ", "password")}
              {field("next", "Mật khẩu mới (từ 8 ký tự)", "password")}
              <button>Đổi mật khẩu</button>
            </form>
          )}
        </fieldset>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <Provider store={store}>{user ? <App /> : <Login />}</Provider>,
);

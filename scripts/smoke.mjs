import assert from "node:assert/strict";
import { randomUUID as uuid } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const url = process.env.API || "http://localhost:5173/api";
const tokens = {};

// #region Call API with user token, optional body, expected status, and optional idempotency key
async function call(user, path, body, status = 200, key) {
  const res = await fetch(url + "/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      authorization: "Bearer " + tokens[user],
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const raw = await res.text();
  if (status !== res.status)
    throw Error(
      user + " " + path + " => " + res.status + " expected " + status + " " + raw.slice(0, 250),
    );
  return raw && JSON.parse(raw);
}
// #endregion

// #region 1. Login 6 users and store their tokens
for (const u of ["customer", "sales", "dispatcher", "mover", "customer2", "admin"]) {
  tokens[u] = (await call(u, "auth/login", { username: u, password: "Demo@123" })).token;
}
console.log("01 OK • Đăng nhập 6 tài khoản");
// #endregion

// #region 2. Check permissions, cancel order, and block wrong status
const customer = (path, body, status, key) => call("customer", path, body, status, key);
async function wait(id, state) {
  for (let i = 0; i < 60; i++) {
    const o = await customer("orders/" + id);
    if (o.status === state) return o;
    await sleep(300);
  }
  throw Error("Không thấy " + state + " trên đơn " + id);
}

const scheduled = new Date(Date.now() + (10 + Math.random() * 350) * 86400000).toISOString();
const info = {
  origin: "12 Láng Hạ",
  destination: "45 Kim Mã",
  items: "1 tủ, 5 thùng sách",
  contact: "An • 0900000000",
  scheduled,
};
const cancelled = await customer("orders", info);

await call("customer2", "orders/" + cancelled.id, undefined, 403);
await customer("orders/" + cancelled.id + "/cancel", {});
await call("sales", "orders/" + cancelled.id + "/survey", {}, 409);

console.log("02 OK • Phân quyền, hủy và chặn sai trạng thái");
// #endregion

// region 3. Create order, survey, quote, revise, accept, and pay deposit
const rates = await call("sales", "rates");
const total = rates.truck + 15 * rates.km + 3 * rates.staff + rates.stairs + rates.packing;
async function prepare(revise) {
  const { id } = await customer("orders", info);
  await call("sales", "orders/" + id + "/survey", {});
  const offer = {
    orderId: id,
    method: "DISTANCE",
    units: 15,
    workers: 3,
    stairs: true,
    packing: true,
    note: "Đã khảo sát",
  };
  if (revise) {
    const old = await call("sales", "quotations", { ...offer, workers: 2 });
    await wait(id, "QUOTED");
    await customer("orders/" + id + "/revise", { quote: old.id });
  }
  const q = await call("sales", "quotations", offer);
  assert.equal(q.cost.total, total);
  await wait(id, "QUOTED");
  await customer("orders/" + id + "/accept", { quote: q.id });
  return id;
}

const id = await prepare(true);
console.log("03 OK • Báo giá lại, tổng", total);
// #endregion

// region 4. Pay deposit, check idempotency, and handle failures
const pay = (scenario, key, status = 200, orderId = id, kind = "DEPOSIT") =>
  customer("payments", { orderId, kind, scenario }, status, key);
assert.equal((await pay("FAIL", uuid())).status, "FAILED");
const key = uuid(),
  results = await Promise.all(Array.from({ length: 5 }, () => pay("OK", key)));
assert.equal(new Set(results.map((x) => x.id)).size, 1);
assert.equal(results[0].amount, Math.round(total * 0.3));

await pay("FAIL", key, 409);
await pay("OK", uuid(), 409);
await wait(id, "DEPOSIT_PAID");

console.log("04 OK • 5 request cùng key, chỉ 1 giao dịch thành công", results[0].id);
// #endregion

// #region 5. Simulate timeout, retrieve result, and assign vehicle and mover
const other = await prepare(false);
const k = uuid();

await pay("TIMEOUT", k, 504, other);
assert.equal((await pay("TIMEOUT", k, 200, other)).status, "SUCCESS");

await wait(other, "DEPOSIT_PAID");
console.log("05 OK • Mất phản hồi, truy xuất lại kết quả");
// #endregion

// #region 6. Assign vehicle and mover, handle conflict, complete assignment, and deliver order
const dispatch = (p, b, s) => call("dispatcher", p, b, s);
const vehicle = (await dispatch("vehicles")).find((x) => x.active).id;
const people = await dispatch("users");
const mover = people.find((x) => x.username === "mover").id;
const assignment = await dispatch("assignments", { orderId: id, mover, vehicle, hours: 2 }, 201);
await dispatch(
  "assignments",
  { orderId: other, mover: people.find((x) => x.username === "mover2").id, vehicle, hours: 2 },
  409,
);
await wait(id, "ASSIGNED");

console.log("06 OK • Xung đột lịch xe trả 409");
// #endregion

// #region 7. Check notifications and order history
let status = "ASSIGNED";

for (let i = 0; i < 6; i++) {
  status = (await call("mover", "assignments/" + assignment.id + "/next", { status }, 201)).status;
}
assert.equal(status, "COMPLETED");

await wait(id, "DELIVERED");
const last = await pay("OK", uuid(), 200, id, "FINAL");
assert.equal(last.amount + results[0].amount, total);

const o = await wait(id, "COMPLETED");

console.log("07 OK • Giao hàng và tất toán", o.code);
// #endregion

// #region 8. Check notifications and order history
for (let i = 0; i < 30; i++) {
  if ((await customer("notifications")).some((n) => n.order_id === id && n.state === "COMPLETED"))
    break;
  await sleep(400);
}
assert.ok((await customer("notifications")).some((n) => n.order_id === id && n.state === "COMPLETED"));

console.log(
  "08 OK • Thông báo và lịch sử",
  (await customer("orders/" + id + "/history")).map((x) => x.state).join(" → "),
);
// #endregion

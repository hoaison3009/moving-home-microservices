import assert from "node:assert/strict";
import { setTimeout as sleep } from "node:timers/promises";
import { randomUUID } from "node:crypto";

const base = process.env.API || "http://localhost:5173/api";
const jaeger = process.env.JAEGER_URL || "http://localhost:16686";
const tokens = {};

// #region Call API with user token, optional body, expected status, and optional idempotency key
async function call(user, path, body, expected = 200, key) {
  const res = await fetch(base + "/" + path, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      authorization: "Bearer " + tokens[user],
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  assert.equal(res.status, expected, path + " " + text.slice(0, 170));
  const trace = res.headers.get("x-trace-id");
  assert.match(trace || "", /^[a-f0-9]{32}$/);

  return { data: text ? JSON.parse(text) : null, trace };
}
// #endregion

// #region Login 4 users and store their tokens
for (const user of ["customer", "customer2", "sales", "dispatcher"]) {
  tokens[user] = (await call(user, "auth/login", { username: user, password: "Demo@123" })).data.token;
}
// #endregion

// #region utilities to wait for a condition and verify Jaeger traces
async function until(get, ok, info) {
  for (let i = 0; i < 80; i++) {
    const result = await get();
    if (ok(result)) return result;
    await sleep(500);
  }
  throw new Error("Timeout: " + info);
}

async function verifyTrace(trace, compensated) {
  const required = [
    "api-gateway",
    "identity-service",
    "dispatch-service",
    "moving-order-service",
    "notification-service",
  ];
  if (compensated) required.push("payment-service");
  const found = await until(
    async () => {
      const response = await fetch(jaeger + "/api/v3/traces/" + trace, {
        signal: AbortSignal.timeout(5000),
      });

      if (response.status === 404) return new Set();

      assert.ok(response.ok, "Jaeger returned " + response.status);

      const lines = (await response.text()).trim().split("\n");
      const services = new Set();

      for (const l of lines) {
        for (const entry of JSON.parse(l).result?.resourceSpans || []) {
          for (const scope of entry.scopeSpans)
            for (const span of scope.spans)
              for (const a of span.attributes || [])
                assert.equal(Object.keys(a.value).length, 1, "Invalid Jaeger attribute " + a.key);
          services.add(
            entry.resource.attributes.find((a) => a.key === "service.name")?.value.stringValue,
          );
        }
      }
      return services;
    },
    (set) => required.every((x) => set.has(x)),
    "Jaeger " + trace,
  );
  console.log(
    "Jaeger OK",
    Array.from(found).sort().join(", "),
    "http://localhost:16686/trace/" + trace,
  );
}
// #endregion

// #region Run 3 saga scenarios with different compensation modes
const scheduled = new Date(Date.now() + (40 + Math.random() * 365) * 86400000).toISOString();
const vehicle = (await call("dispatcher", "vehicles")).data.find((v) => v.active).id;
const mover = (await call("dispatcher", "users")).data.find((u) => u.username === "mover").id;
const modes = ["EXHAUST", "REJECT", "RETRY"];

for (const mode of modes) {
  const { data: order } = await call("customer", "orders", {
    origin: "12 Láng Hạ",
    destination: "45 Kim Mã",
    contact: "Demo Saga",
    items: "Một tủ, năm thùng sách",
    scheduled,
  });
  const id = order.id,
    path = "orders/" + id;
  const waitState = (state) =>
    until(
      async () => (await call("customer", path)).data,
      (o) => o.status === state,
      state,
    );

  await call("sales", path + "/survey", {});

  const { data: q } = await call("sales", "quotations", {
    orderId: id,
    method: "DISTANCE",
    units: 15,
    workers: 3,
    stairs: true,
    packing: true,
  });

  await waitState("QUOTED");
  await call("customer", path + "/accept", { quote: q.id });
  await call("customer2", path + "/saga", undefined, 403);

  const { trace: depositTrace, data: deposit } = await call(
    "customer",
    "payments",
    { orderId: id, kind: "DEPOSIT", scenario: "OK" },
    200,
    randomUUID(),
  );
  const paid = await waitState("DEPOSIT_PAID");
  const { trace } = await call(
    "dispatcher",
    "assignments",
    { mode, orderId: id, mover, vehicle, hours: 2 },
    201,
  );

  console.log(mode, order.code, "sagaId", paid.sagaId, "traceId", trace);

  const compensated = mode !== "RETRY";
  await waitState(compensated ? "CANCELLED" : "ASSIGNED");
  const { data: steps } = await call("customer", path + "/saga");
  assert.equal(steps[1].trace_id, depositTrace);
  assert.ok(steps.slice(2).every((s) => s.trace_id === trace));
  assert.deepEqual(
    steps.filter((s) => s.step === "CONFIRMING").map((s) => s.attempt),
    mode === "REJECT" ? [1] : [1, 2, 3],
  );
  assert.deepEqual(
    steps.filter((s) => s.step !== "CONFIRMING").map((s) => s.step),
    [
      "WAIT_DEPOSIT",
      "WAIT_DISPATCH",
      ...(compensated ? ["RELEASING", "REFUNDING", "COMPENSATED"] : ["SUCCEEDED"]),
    ],
  );

  const payments = (await call("customer", "payments/" + id)).data;
  assert.equal(payments.length, 1);
  assert.equal(payments[0].id, deposit.id);
  assert.equal(payments[0].refund_amount, compensated ? deposit.amount : null);

  const a = (await call("dispatcher", "assignments")).data.filter((x) => x.order_id === id);
  assert.equal(a.length, compensated ? 0 : 1);

  await call(
    "customer",
    "payments",
    { orderId: id, kind: "DEPOSIT", scenario: "OK" },
    409,
    randomUUID(),
  );
  console.log(mode, "OK", steps.map((s) => s.step).join(" → "));
  await verifyTrace(trace, compensated);
}
console.log("PASS: 3 Saga scenarios, 3 distributed traces, no double charge.");
// #endregion

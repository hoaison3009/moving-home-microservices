import { DataSource, EntityManager } from "typeorm";
import { randomUUID } from "node:crypto";
import { broker } from "../shared";
import { audit, carrier, scoped, SpanKind } from "../tracing";

export const upgrade = `
alter table assignments add column saga_id uuid unique;
alter table assignments add column scenario text not null default 'OK';
create table dispatch_inbox(event_id uuid primary key);
-- A released reservation must not block another order, or be reacquired by an old HTTP request.
create table released(saga_id uuid primary key,order_id uuid unique not null,created timestamptz default now());
`;

export function outcome(mode: string, attempt: number) {
  if (mode === "REJECT") return "rejected";
  if (mode === "EXHAUST" || (mode === "RETRY" && attempt < 3))
    return "temporary";
  return "reserved";
}

export async function emit(tx: EntityManager, event: Record<string, unknown>) {
  audit("enqueue", event);
  await tx.query("insert into outbox(body) values($1)", [
    { ...event, eventId: randomUUID(), trace: carrier() },
  ]);
}

export async function commands(db: DataSource) {
  const ch = await broker("moving.dispatch");
  await ch.prefetch(1);
  await ch.consume("moving.dispatch", async (msg) => {
    if (!msg) return;
    try {
      await scoped(
        "consume moving.dispatch",
        SpanKind.CONSUMER,
        msg.properties.headers || {},
        async () => {
          const e = JSON.parse(msg.content.toString());
          const { sagaId, orderId, attempt } = e;
          audit("consume", e);
          await db.transaction(async (tx) => {
            if (
              !(
                await tx.query(
                  "insert into dispatch_inbox values($1) on conflict do nothing returning event_id",
                  [e.eventId],
                )
              ).length
            )
              return;
            const [a] = await tx.query(
              "select * from assignments where order_id=$1 and saga_id=$2 for update",
              [orderId, sagaId],
            );
            let action = "review";
            if (e.action === "confirm" && a?.status === "HELD") {
              action = outcome(a.scenario, attempt);
              if (action === "reserved")
                await tx.query(
                  "update assignments set status='ASSIGNED' where id=$1",
                  [a.id],
                );
            } else if (e.action === "release" && a?.status === "HELD") {
              await tx.query(
                "insert into released(saga_id,order_id) values($1,$2)",
                [sagaId, orderId],
              );
              await tx.query("delete from assignments where id=$1", [a.id]);
              action = "released";
            } else if (
              e.action === "release" &&
              (
                await tx.query("select 1 from released where saga_id=$1", [
                  sagaId,
                ])
              ).length
            ) {
              action = "released";
            }
            await emit(tx, {
              orderId,
              sagaId,
              attempt,
              action,
              reason:
                action === "review" ? "Kiểm tra bản ghi giữ lịch" : undefined,
            });
          });
        },
      );
      ch.ack(msg);
    } catch (e) {
      console.error(e);
      setTimeout(() => ch.nack(msg, false, true), 1000);
    }
  });
}

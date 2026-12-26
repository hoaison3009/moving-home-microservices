import { setup, audit, carrier, scoped, SpanKind, request } from "../tracing";
import { Controller, Get, Post, Headers, Module, Sse } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { Subject, filter, map, interval, merge } from "rxjs";
import { broker, database, Headers as Auth } from "../shared";

const schema = `create table notes(event_id uuid primary key, customer uuid, mover text, audience text, code text, state text, order_id uuid, created timestamptz default now());
create table seen(event_id uuid references notes, viewer uuid, primary key(event_id,viewer));`;
let db: Awaited<ReturnType<typeof database>>;
const events = new Subject<any>();
const visible =
  "(n.customer=$1::uuid or n.mover=($1::uuid)::text or n.audience=$2 or $2='ADMIN')";

@Controller()
class Notifications {
  @Get("health") health() {
    return { status: "UP" };
  }

  @Get("notifications") list(@Headers() h: Auth) {
    return db.query(
      "select n.*,s.viewer is not null as seen from notes n left join seen s on s.event_id=n.event_id and s.viewer=$1 where " +
        visible +
        " order by created desc limit 80",
      [h["x-user"], h["x-role"]],
    );
  }

  @Post("notifications/read") async mark(@Headers() h: Auth) {
    await db.query(
      "insert into seen select n.event_id,$1::uuid from notes n where " +
        visible +
        " on conflict do nothing",
      [h["x-user"], h["x-role"]],
    );
    return { ok: true };
  }

  @Sse("notifications/stream") stream(@Headers() h: Auth) {
    return merge(
      interval(15000).pipe(map(() => ({ data: "ping" }))),
      events.pipe(
        filter(
          (e) =>
            h["x-role"] === "ADMIN" ||
            e.customer === h["x-user"] ||
            e.mover === h["x-user"] ||
            e.audience === h["x-role"],
        ),
        map((e) => ({ data: { code: e.code, state: e.state } })),
      ),
    );
  }
}

@Module({ controllers: [Notifications] })
class App {}
async function main() {
  db = await database("notification", schema);
  const ch = await broker("moving.notes");
  await ch.prefetch(1);
  await ch.consume("moving.notes", async (msg) => {
    if (!msg) return;
    try {
      await scoped(
        "consume moving.notes",
        SpanKind.CONSUMER,
        msg.properties.headers || {},
        async () => {
          const e = JSON.parse(msg.content.toString());
          audit("notify", e);
          const rows = await db.query(
            "insert into notes(event_id,customer,mover,audience,code,state,order_id) values($1,$2,$3,$4,$5,$6,$7) on conflict do nothing returning event_id",
            [
              e.eventId,
              e.customer,
              e.mover,
              e.audience,
              e.code,
              e.state,
              e.orderId,
            ],
          );
          if (rows.length) events.next(e);
        },
      );
      ch.ack(msg);
    } catch (e) {
      console.error(e);
      setTimeout(() => ch.nack(msg, false, true), 1000);
    }
  });
  const app = await NestFactory.create(App);
  setup(app);
  await app.listen(3002, "0.0.0.0");
}

main();

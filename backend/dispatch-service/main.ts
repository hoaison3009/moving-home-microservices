import { setup, audit, carrier, scoped, SpanKind, request } from "../tracing";
import {
  Module,
  Controller,
  Get,
  Post,
  Body,
  Headers,
  Param,
  ParseUUIDPipe,
  ConflictException,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { randomUUID } from "node:crypto";
import { EntityManager } from "typeorm";
import {
  allow,
  broker,
  database,
  read,
  check,
  Headers as Auth,
} from "../shared";
import { schema, next } from "./schema";
let db: Awaited<ReturnType<typeof database>>;
import { emit, commands, upgrade } from "./saga";

@Controller()
class Dispatch {
  @Get("health") health() {
    return { status: "UP" };
  }

  @Get("vehicles") vehicles(@Headers() h: Auth) {
    allow(h, "ADMIN", "DISPATCHER");
    return db.query("select * from vehicles order by plate");
  }

  @Post("vehicles") add(
    @Headers() h: Auth,
    @Body() b: { plate: string; kind: string },
  ) {
    allow(h, "ADMIN", "DISPATCHER");
    check(b.plate?.trim() && b.kind?.trim(), "Thiếu thông tin xe");
    return db
      .query(
        "insert into vehicles(plate,kind) values($1,$2) on conflict do nothing returning *",
        [b.plate.trim().toUpperCase(), b.kind.trim()],
      )
      .then((rows) => {
        check(rows.length, "Biển số đã tồn tại");
        return rows[0];
      });
  }

  @Post("vehicles/:id/toggle") toggle(
    @Headers() h: Auth,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    allow(h, "ADMIN", "DISPATCHER");
    return db.transaction(async (tx) => {
      await tx.query("select * from vehicles where id=$1 for update", [id]);
      check(
        !(
          await tx.query(
            "select 1 from assignments where vehicle=$1 and status!='COMPLETED'",
            [id],
          )
        ).length,
        "Xe đang có nhiệm vụ",
      );
      await tx.query("update vehicles set active=not active where id=$1", [id]);
      return { ok: true };
    });
  }

  @Get("assignments") list(@Headers() h: Auth) {
    const user = allow(h, "ADMIN", "DISPATCHER", "MOVER"),
      mine = h["x-role"] === "MOVER";
    return db.query(
      "select a.*,v.plate from assignments a join vehicles v on a.vehicle=v.id " +
        (mine ? "where a.mover=$1 and a.status!='HELD' " : "") +
        "order by starts desc",
      mine ? [user] : [],
    );
  }

  @Post("assignments") async create(
    @Headers() h: Auth,
    @Body()
    b: {
      orderId: string;
      mover: string;
      vehicle: string;
      hours: number;
      mode?: string;
    },
  ) {
    allow(h, "ADMIN", "DISPATCHER");
    check(
      [b.orderId, b.vehicle, b.mover].every((x) => /^[a-f0-9-]{36}$/.test(x)),
      "Thiếu thông tin phân công",
    );
    check(
      Number.isInteger(b.hours) && b.hours > 0 && b.hours <= 24,
      "Thời lượng 1 đến 24 giờ",
    );
    const [o, users] = await Promise.all([
      read("order", "/orders/" + b.orderId, h),
      read("identity", "/users", h),
    ]);
    const mode = b.mode || "OK";
    check(
      ["OK", "RETRY", "EXHAUST", "REJECT"].includes(mode),
      "Kịch bản không hợp lệ",
    );
    check(o.sagaId && o.status === "DEPOSIT_PAID", "Đơn chưa sẵn sàng");
    const mover = users.find(
      (u: any) => u.id === b.mover && u.role === "MOVER" && u.active,
    );
    check(mover, "Nhân viên không khả dụng");
    try {
      return await db.transaction(async (tx) => {
        check(
          (
            await tx.query(
              "select * from vehicles where id=$1 and active for update",
              [b.vehicle],
            )
          ).length,
          "Xe không khả dụng",
        );
        await tx.query("select pg_advisory_xact_lock(hashtextextended($1,2))", [
          o.id,
        ]);
        check(
          !(await tx.query("select 1 from released where order_id=$1", [o.id]))
            .length,
          "Lịch đã giải phóng",
        );
        const [a] = await tx.query(
          "insert into assignments(order_id,code,vehicle,mover,mover_name,starts,ends,saga_id,scenario,status) values($1,$2,$3,$4,$5,$6,$7,$8,$9,'HELD') returning *",
          [
            o.id,
            o.code,
            b.vehicle,
            mover.id,
            mover.name,
            o.scheduled,
            new Date(Date.parse(o.scheduled) + b.hours * 3600000),
            o.sagaId,
            mode,
          ],
        );
        await emit(tx, {
          orderId: o.id,
          action: "held",
          mover: mover.id,
          sagaId: o.sagaId,
          mode,
        });
        return a;
      });
    } catch (e: any) {
      if (["23P01", "23505"].includes(e.code))
        throw new ConflictException(
          "Trùng lịch xe, nhân viên hoặc đơn đã được phân công",
        );
      throw e;
    }
  }

  @Post("assignments/:id/next") async advance(
    @Headers() h: Auth,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() b: { status: string },
  ) {
    const user = allow(h, "MOVER");
    return db.transaction(async (tx) => {
      const [a] = await tx.query(
        "select * from assignments where id=$1 and mover=$2 for update",
        [id, user],
      );
      check(
        a && a.status === b.status,
        "Nhiệm vụ không hợp lệ hoặc đã thay đổi",
      );
      const status = next(a.status);
      check(status, "Đã hoàn thành");
      await tx.query("update assignments set status=$2 where id=$1", [
        id,
        status,
      ]);
      if (status === "ARRIVED" || status === "COMPLETED")
        await emit(tx, {
          orderId: a.order_id,
          action: status === "ARRIVED" ? "start" : "deliver",
          mover: user,
          sagaId: a.saga_id,
        });
      return { status };
    });
  }
}

@Module({ controllers: [Dispatch] })
class App {}
async function main() {
  db = await database("dispatch", schema, upgrade);
  const channel = await broker("moving.orders");
  await commands(db);
  const send = async () => {
    try {
      for (const row of await db.query(
        "select * from outbox order by seq limit 20",
      )) {
        await scoped(
          "publish moving.orders",
          SpanKind.PRODUCER,
          row.body.trace || {},
          async () => {
            audit("publish", row.body);
            channel.sendToQueue(
              "moving.orders",
              Buffer.from(JSON.stringify(row.body)),
              {
                persistent: true,
                headers: carrier(),
                contentType: "application/json",
              },
            );
            await channel.waitForConfirms();
          },
        );
        await db.query("delete from outbox where seq=$1", [row.seq]);
      }
    } catch (e) {
      console.error(e);
    } finally {
      setTimeout(send, 400);
    }
  };
  void send();
  const app = await NestFactory.create(App);
  setup(app);
  await app.listen(3001, "0.0.0.0");
}

main();

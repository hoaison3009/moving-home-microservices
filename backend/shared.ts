import { request } from "./tracing";
import "reflect-metadata";
import { ForbiddenException, ConflictException, BadRequestException } from "@nestjs/common";
import { DataSource, MigrationInterface, QueryRunner } from "typeorm";
import { connect } from "amqplib";

export type Headers = Record<string, string>;
export function allow(h: Headers, ...roles: string[]) {
  if (!roles.includes(h["x-role"])) throw new ForbiddenException("Không có quyền thực hiện");
  return h["x-user"];
}
export function check(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new ConflictException(msg);
}
export async function read(service: "identity" | "order", path: string, h: Headers) {
  const url =
    service === "order"
      ? process.env.ORDER_URL || "http://localhost:8082"
      : process.env.IDENTITY_URL || "http://localhost:8081";
  const res = await request(url + path, { "x-user": h["x-user"], "x-role": h["x-role"] });
  if (!res.ok) throw new BadRequestException("Không lấy được dữ liệu liên quan");
  return res.json() as Promise<any>;
}
export async function database(name: string, sql: string, upgrade?: string) {
  class Init1710000000000 implements MigrationInterface {
    async up(q: QueryRunner) {
      await q.query(sql);
    }
    async down() {
      throw new Error("Keep local data");
    }
  }
  class Saga1720000000000 implements MigrationInterface {
    async up(q: QueryRunner) {
      await q.query(upgrade!);
    }
    async down() {
      throw new Error("Keep Saga history");
    }
  }
  return new DataSource({
    type: "postgres",
    host: process.env.PG_HOST || "localhost",
    database: name + "_db",
    username: name + "_app",
    password: "local_" + name,
    migrations: upgrade ? [Init1710000000000, Saga1720000000000] : [Init1710000000000],
    migrationsRun: true,
  }).initialize();
}
export async function broker(queue: string) {
  const connection = await connect(process.env.AMQP_URL || "amqp://localhost");
  // Compose restarts this process. Durable queues and the database retain work.
  connection.on("error", console.error);
  connection.on("close", () => process.exit(1));
  const channel = await connection.createConfirmChannel();
  await channel.assertQueue(queue, { durable: true });
  return channel;
}

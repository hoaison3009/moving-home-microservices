import { setup, audit, carrier, scoped, SpanKind, request } from "../tracing";
import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { createProxyMiddleware } from "http-proxy-middleware";
import type { Request, Response, NextFunction } from "express";

@Module({})
class Gateway {}
async function main() {
  const app = await NestFactory.create(Gateway, { bodyParser: false });

  setup(app);

  const identity = process.env.IDENTITY_URL || "http://localhost:8081";
  const routes: Record<string, string> = {
    auth: identity,
    users: identity,
    orders: process.env.ORDER_URL || "http://localhost:8082",
    quotations: process.env.PRICING_URL || "http://localhost:8083",
    payments: process.env.PAYMENT_URL || "http://localhost:8084",
    assignments: process.env.DISPATCH_URL || "http://localhost:3001",
    notifications: process.env.NOTE_URL || "http://localhost:3002",
  };
  routes.vehicles = routes.assignments;
  routes.rates = routes.quotations;

  const proxies = new Map(
    Object.entries(routes).map(([key, target]) => [
      key,
      createProxyMiddleware({
        target,
        changeOrigin: true,
        pathRewrite: { "^/api/": "/" },
        on: {
          error(_e, _req, res) {
            if ("writeHead" in res && !res.headersSent)
              res.writeHead(503, { "content-type": "application/json" });
            res.end(JSON.stringify({ message: "Dịch vụ chưa sẵn sàng" }));
          },
        },
      }),
    ]),
  );

  app.use(async (req: Request, res: Response, next: NextFunction) => {
    if (req.path === "/health") return res.json({ status: "UP" });
    const match = /^\/api\/([a-z]+)(?:\/[a-zA-Z0-9-]+)*$/.exec(req.path);
    const proxy = match && proxies.get(match[1]);
    if (!proxy) return res.sendStatus(404);
    delete req.headers["x-user"];
    delete req.headers["x-role"];
    try {
      if (
        ![
          "/api/auth/login",
          "/api/auth/register",
          "/api/auth/refresh",
        ].includes(req.path)
      ) {
        const response = await request(identity + "/auth/me", {
          authorization: req.headers.authorization || "",
        });
        if (!response.ok)
          return res
            .status(401)
            .json({ message: "Phiên đăng nhập không hợp lệ" });
        const user: any = await response.json();
        req.headers["x-user"] = user.id;
        req.headers["x-role"] = user.role;
      }
      Object.assign(req.headers, carrier());
      await proxy(req, res, next);
    } catch {
      if (!res.headersSent)
        res.status(503).json({ message: "Hệ thống đang khởi động" });
    }
  });

  await app.listen(3000, "0.0.0.0");
}

main();

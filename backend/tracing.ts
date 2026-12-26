// Load before Nest, http and pg (see the first import of each entry point).
import { NodeSDK } from "@opentelemetry/sdk-node";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { HttpInstrumentation } from "@opentelemetry/instrumentation-http";
import { PgInstrumentation } from "@opentelemetry/instrumentation-pg";
import {
  context,
  propagation,
  trace,
  SpanKind,
  SpanStatusCode,
  ROOT_CONTEXT,
} from "@opentelemetry/api";
import type { Request, Response, NextFunction } from "express";
import type { INestApplication } from "@nestjs/common";

const service =
  process.env.OTEL_SERVICE_NAME || process.argv[1]?.split("/").at(-2) || "node";

const sdk = new NodeSDK({
  serviceName: service,
  traceExporter: new OTLPTraceExporter(),
  instrumentations: [
    new HttpInstrumentation({
      ignoreIncomingRequestHook: (req) => req.url === "/health",
    }),
    new PgInstrumentation({ requireParentSpan: true }),
  ],
});

sdk.start();

process.once(
  "SIGTERM",
  () => void sdk.shutdown().finally(() => process.exit(0)),
);

const tracer = trace.getTracer("moving-home");

export function carrier() {
  const headers: Record<string, string> = {};
  propagation.inject(context.active(), headers);
  return headers;
}

export function audit(event: string, e: any = {}) {
  const span = trace.getActiveSpan();
  if (e.orderId) span?.setAttribute("order.id", e.orderId);
  if (e.sagaId) span?.setAttribute("saga.id", e.sagaId);
  console.log(
    JSON.stringify({
      service,
      event,
      traceId: span?.spanContext().traceId,
      spanId: span?.spanContext().spanId,
      orderId: e.orderId,
      sagaId: e.sagaId,
      attempt: e.attempt,
      action: e.action,
    }),
  );
}

export function setup(app: INestApplication) {
  app.use((req: Request, res: Response, next: NextFunction) => {
    const span = trace.getActiveSpan();
    const sc = span?.spanContext();
    if (sc) {
      span?.updateName(
        req.method + " " + req.path.replace(/[0-9a-f-]{36}/g, ":id"),
      );
      res.setHeader("X-Trace-Id", sc.traceId);
      res.once("finish", () =>
        console.log(
          JSON.stringify({
            service,
            event: req.method + " " + req.path,
            status: res.statusCode,
            traceId: sc.traceId,
            spanId: sc.spanId,
          }),
        ),
      );
    }
    next();
  });
}

export async function scoped<T>(
  name: string,
  kind: SpanKind,
  parent: Record<string, any> | undefined,
  work: () => Promise<T>,
): Promise<T> {
  const ctx = parent
    ? propagation.extract(ROOT_CONTEXT, parent)
    : context.active();
  return tracer.startActiveSpan(name, { kind }, ctx, async (span) => {
    try {
      return await work();
    } catch (e) {
      span.recordException(e as Error);
      span.setStatus({ code: SpanStatusCode.ERROR });
      throw e;
    } finally {
      span.end();
    }
  });
}

export async function request(url: string, headers: Record<string, string>) {
  return scoped(
    "GET " + new URL(url).pathname.replace(/[a-f0-9-]{36}/g, ":id"),
    SpanKind.CLIENT,
    undefined,
    async () => {
      const res = await fetch(url, {
        headers: { ...headers, ...carrier() },
        signal: AbortSignal.timeout(5000),
      });
      trace
        .getActiveSpan()
        ?.setAttribute("http.response.status_code", res.status);
      if (!res.ok)
        trace.getActiveSpan()?.setStatus({ code: SpanStatusCode.ERROR });
      return res;
    },
  );
}

export { SpanKind };

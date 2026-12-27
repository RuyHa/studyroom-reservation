import "reflect-metadata";
import {
  Module,
  Controller,
  Req,
  Res,
  RequestMapping,
  RequestMethod,
  type INestApplication,
  ConsoleLogger,
} from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { SwaggerModule } from "@nestjs/swagger";
import type { Request, Response, NextFunction } from "express";
import express from "express";
import multer from "multer";
import { resolve } from "node:path";
import { ops, specification, type Operation } from "./contract.js";
import { Maintenance, LocalDelivery } from "./mail.js";
import { Engine } from "./engine.js";
import { Clock, Database } from "./database.js";
import { Problem, id, time, fail, invalid, hash } from "./common.js";
export function cookie(r: Request) {
  return r.headers.cookie?.match(/(?:^|;\s*)sid=([A-Za-z0-9_-]+)/)?.[1] ?? "";
}
function error(res: Response, e: any) {
  const rid = res.locals.rid;
  const problem =
    e instanceof Problem
      ? e
      : new Problem(
          ["ECONNREFUSED", "57P01", "ETIMEDOUT"].includes(e?.code) ? 503 : 500,
          e?.code && ["ECONNREFUSED", "57P01", "ETIMEDOUT"].includes(e.code)
            ? "UNAVAILABLE"
            : "INTERNAL_ERROR",
        );
  if (problem.status >= 500)
    console.error(
      JSON.stringify({
        rid,
        event: "request_failed",
        type: e?.constructor?.name,
        code: e?.code,
      }),
    );
  if (problem.info.retryAfterSec)
    res.set("Retry-After", String(problem.info.retryAfterSec));
  res.status(problem.status).json(problem.body(rid));
}
function json(buf: Buffer) {
  let s: string;
  try {
    s = new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    invalid("body");
  }
  let obj;
  try {
    obj = JSON.parse(s);
  } catch {
    invalid("body");
  }
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) invalid("body");
  const stack: Set<string>[] = [];
  for (const m of s.matchAll(/"(?:[^"\\]|\\.)*"|[{}]/g)) {
    if (
      m[0].startsWith('"') &&
      /\u0000|[\uD800-\uDFFF]/u.test(JSON.parse(m[0]))
    )
      invalid("body");
    if (m[0] === "{") stack.push(new Set());
    else if (m[0] === "}") stack.pop();
    else if (/^\s*:/.test(s.slice(m.index! + m[0].length))) {
      const k = JSON.parse(m[0]),
        keys = stack.at(-1)!;
      if (keys.has(k)) invalid("body." + k);
      keys.add(k);
    }
  }
  return obj;
}
async function parse(op: Operation, r: Request, res: Response) {
  if (op.body === "—") {
    if (Number(r.headers["content-length"]) || r.headers["transfer-encoding"])
      invalid("body");
    return {};
  }
  if (op.id === "G03") {
    if (!r.is("multipart/form-data")) fail(415, "UNSUPPORTED_MEDIA");
    const upload = multer({
      limits: { files: 1, fields: 0, fileSize: 5000001 },
    }).single("file");
    await new Promise<void>((ok, no) =>
      upload(r, res, (e) =>
        e
          ? no(
              e.code === "LIMIT_FILE_SIZE"
                ? new Problem(413, "FILE_TOO_LARGE")
                : new Problem(400, "INVALID_INPUT", {
                    fields: [
                      {
                        field: "body.file",
                        reason: "파일 한 개가 필요합니다.",
                      },
                    ],
                  }),
            )
          : ok(),
      ),
    );
    if (!r.file) invalid("body.file");
    if (r.file.size > 5000000) fail(413, "FILE_TOO_LARGE");
    return {};
  }
  if (!r.headers["transfer-encoding"] && !Number(r.headers["content-length"]))
    invalid("body");
  if (!r.is("application/json")) fail(415, "UNSUPPORTED_MEDIA");
  await new Promise<void>((ok, no) =>
    express.raw({ limit: "2mb", type: "application/json", inflate: false })(
      r,
      res,
      (e) =>
        e
          ? no(
              new Problem(400, "INVALID_INPUT", {
                fields: [{ field: "body", reason: "요청 본문을 확인하세요." }],
              }),
            )
          : ok(),
    ),
  );
  return json(r.body);
}
@Controller()
class ApiController {
  constructor(readonly engine: Engine) {}
  async handle(op: Operation, r: Request, res: Response) {
    try {
      await this.engine.authorize(op, cookie(r));
      const body = await parse(op, r, res);
      const response = await this.engine.run(
        op,
        res.locals.rid,
        r.params,
        { ...r.query },
        body,
        cookie(r),
        r.get("Idempotency-Key"),
        r.file,
      );
      res
        .set("X-Request-Id", response.rid)
        .set("X-Server-Time", time(this.engine.clock.now()));
      if (response.sid || response.clear)
        res.cookie("sid", response.sid ?? "", {
          path: "/",
          httpOnly: true,
          secure: !res.locals.local,
          sameSite: "lax",
          ...(response.clear ? { maxAge: 0 } : {}),
        });
      if (response.value?.retryAfterSec)
        res.set("Retry-After", String(response.value.retryAfterSec));
      if (response.status === 204) res.status(204).end();
      else res.status(response.status).json(response.value);
    } catch (e) {
      error(res, e);
    }
  }
}
// The same contract drives Nest's route table, HTTP validation and Swagger.
for (const op of ops) {
  const target = ApiController.prototype;
  const fn = async function (this: ApiController, r: Request, res: Response) {
    await this.handle(op, r, res);
  };
  Object.defineProperty(target, op.id, { value: fn, configurable: true });
  Req()(target, op.id, 0);
  Res()(target, op.id, 1);
  RequestMapping({
    path: op.path.replace(/\{(\w+)\}/g, ":$1"),
    method: RequestMethod[op.method as keyof typeof RequestMethod],
  })(target, op.id, Object.getOwnPropertyDescriptor(target, op.id)!);
}
@Module({
  controllers: [ApiController],
  providers: [Engine, Clock, Database, Maintenance, LocalDelivery],
})
export class AppModule {}
export function configure(app: INestApplication) {
  const origins = [
    process.env.PUBLIC_ORIGIN!,
    ...(process.env.FRONT_ORIGINS ?? "").split(","),
  ].filter(Boolean);
  const loop = (s: string) => /^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(s);
  const local = process.env.LOCAL_HTTP === "1";
  if (
    !origins.length ||
    !process.env.DATABASE_URL ||
    !process.env.PUBLIC_ORIGIN ||
    (process.env.APP_SECRET?.length ?? 0) < 32 ||
    origins.some((o) => new URL(o).origin !== o)
  )
    throw Error("Check configuration");
  if (
    local
      ? !["test", "development"].includes(process.env.NODE_ENV!) ||
        !origins.every(loop)
      : origins.some((o) => !o.startsWith("https://"))
  )
    throw Error("HTTPS required");
  const http = app.getHttpAdapter().getInstance() as express.Express;
  const clock = app.get(Clock),
    db = app.get(Database);
  http.disable("x-powered-by");
  http.disable("etag");
  http.use((r: Request, res: Response, next: NextFunction) => {
    res.locals.rid = id();
    res.set({
      "X-Request-Id": res.locals.rid,
      "X-Server-Time": time(clock.now()),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    res.locals.local =
      local &&
      ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        r.socket.remoteAddress ?? "",
      ) &&
      ["localhost", "127.0.0.1"].some(
        (h) => r.headers.host === h + ":" + r.socket.localPort,
      );
    if (
      (local && !res.locals.local) ||
      (!["GET", "HEAD", "OPTIONS"].includes(r.method) &&
        !origins.includes(r.get("origin") ?? ""))
    )
      return error(res, new Problem(403, "FORBIDDEN"));
    next();
  });
  app.enableCors({
    origin: origins,
    credentials: true,
    allowedHeaders: ["Content-Type", "Idempotency-Key"],
    exposedHeaders: ["X-Server-Time", "X-Request-Id", "Retry-After"],
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  });
  http.get("/health", (_r, res) => {
    res.json({ ok: true });
  });
  http.get("/ready", async (_r, res) => {
    try {
      await db.pool.query("select 1 from accounts limit 1");
      res.json({ ok: true });
    } catch {
      res.status(503).json({ ok: false });
    }
  });
  http.get("/media/:id", async (r, res) => {
    try {
      const row = (
        await db.pool.query(
          "select p.file from photos p join branches b on b.id=p.branch where p.id=$1 and ((linked and (data->>'published')::boolean) or ((linked or p.created>$2) and exists(select 1 from sessions s join accounts a on a.id=s.uid where s.hash=$3 and a.role='ADMIN' and s.issued>$2 and s.touched>$4)))",
          [
            r.params.id,
            new Date(clock.now() - 86400000),
            hash(cookie(r)),
            new Date(clock.now() - 1800000),
          ],
        )
      ).rows[0];
      if (!row) fail(404, "NOT_FOUND");
      res.sendFile(resolve(row.file), { dotfiles: "allow" }, (err) => {
        if (err && !res.headersSent) error(res, new Problem(404, "NOT_FOUND"));
      });
    } catch (e) {
      error(res, e);
    }
  });
  SwaggerModule.setup("docs", app, specification() as any, {
    jsonDocumentUrl: "openapi.json",
    raw: ["json"],
    swaggerOptions: { withCredentials: true, validatorUrl: null },
  });
  return app;
}
export async function create() {
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    forceCloseConnections: true,
    logger: new ConsoleLogger({ json: true, logLevels: ["error", "warn"] }),
  });
  return configure(app);
}

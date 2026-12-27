import { randomUUID, createHash, createHmac, randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
export type Data = Record<string, any>;
export const id = (): string => randomUUID();
export const token = () => randomBytes(32).toString("base64url");
export const hash = (s: string | Buffer) =>
  createHash("sha256").update(s).digest("hex");
export const sign = (s: string) =>
  createHmac("sha256", process.env.APP_SECRET!).update(s).digest("base64url");
export const day = 86400000,
  hour = 3600000;
export const time = (t: number) =>
  new Date(t + 9 * hour).toISOString().slice(0, 19) + "+09:00";
export const date = (t: number) => time(t).slice(0, 10);
export const midnight = (d: string) => Date.parse(d + "T00:00:00+09:00");
export const epoch = (s: string) => Date.parse(s);
export function nextMonth(t: number) {
  const d = new Date(t + 9 * hour),
    m = d.getUTCMonth(),
    n = d.getUTCDate();
  d.setUTCMonth(m + 2, 0);
  d.setUTCDate(Math.min(n, d.getUTCDate()));
  return +d - 9 * hour;
}
export const stable = (v: any): string =>
  JSON.stringify(v, (_, x) =>
    x && typeof x === "object" && !Array.isArray(x)
      ? Object.fromEntries(
          Object.keys(x)
            .sort()
            .map((k) => [k, x[k]]),
        )
      : x,
  );
export class Problem extends Error {
  constructor(
    public status: number,
    public code: string,
    public info: Data = {},
  ) {
    super(code);
  }
  body(requestId: string) {
    return {
      code: this.code,
      message:
        (
          {
            INVALID_INPUT: "입력값을 확인해 주세요.",
            REVIEW_NOT_ELIGIBLE: "이용을 완료한 예약만 후기를 남길 수 있어요.",
            REVIEW_ALREADY_EXISTS: "이미 후기를 남긴 예약입니다.",
            INVALID_REVIEW: "별점과 키워드, 후기 내용을 확인해 주세요.",
            BAD_CREDENTIALS: "이메일 또는 비밀번호를 확인해 주세요.",
            SESSION_REQUIRED: "로그인이 필요합니다.",
            STALE: "정보가 변경되었거나 만료되었습니다. 다시 확인해 주세요.",
            FORBIDDEN: "접근 권한이 없습니다.",
            RATE_LIMITED: "잠시 후 다시 시도해 주세요.",
            INSUFFICIENT_POINTS: "포인트가 부족합니다.",
            NOT_FOUND: "대상을 찾을 수 없습니다.",
          } as Data
        )[this.code] ?? "요청을 처리할 수 없습니다. 조건을 확인해 주세요.",
      requestId,
      ...this.info,
    };
  }
}
export function fail(status: number, code: string, info: Data = {}): never {
  throw new Problem(status, code, info);
}
export function invalid(field: string, code = "INVALID_INPUT"): never {
  return fail(code === "INVALID_INPUT" ? 400 : 422, code, {
    fields: [
      {
        field,
        reason:
          code === "INVALID_INPUT"
            ? "형식 또는 필수 값을 확인해 주세요."
            : "입력 조건을 확인해 주세요.",
      },
    ],
  });
}
export function conflict(code = "STALE", info: Data = {}): never {
  return fail(409, code, info);
}
export function found<T>(v: T | undefined | null): T {
  if (v == null) fail(404, "NOT_FOUND");
  return v;
}
export type Account = {
  id: string;
  email: string;
  role: string;
  verified: boolean;
};
export class Context {
  sid?: string;
  clear = false;
  constructor(
    public db: PoolClient,
    public now: number,
    public task: string,
    public rid: string,
    public user: Account,
    public path: Data = {},
    public q: Data = {},
    public body: Data = {},
    public cookie = "",
    public file?: Express.Multer.File,
  ) {}
  get uid() {
    return this.user?.id;
  }
  get at() {
    return time(this.now);
  }
  async rows(sql: string, args: any[] = []): Promise<Data[]> {
    return (await this.db.query(sql, args)).rows;
  }
  async one(sql: string, args: any[] = []): Promise<Data> {
    return (await this.rows(sql, args))[0];
  }
  async save(task: string, target: string, payload: Data) {
    const key = id(),
      expiresAt = time(this.now + 900000);
    await this.rows("insert into snapshots values($1,$2,$3,$4,$5,$6)", [
      key,
      this.uid,
      task,
      target,
      payload,
      expiresAt,
    ]);
    return { key, expiresAt };
  }
  async consume(task: string, target: string, key: string) {
    const row = await this.one(
      "delete from snapshots where id=$1 and uid=$2 and task=$3 and target=$4 and expires>$5 returning payload",
      [key, this.uid, task, target, new Date(this.now)],
    );
    if (!row) conflict();
    return row.payload;
  }
  page<T extends Data>(all: T[]) {
    const { limit = 20, cursor, ...filters } = this.q;
    const scope = stable([this.task, this.uid, this.path, filters]);
    const key = (x: T) => sign(scope + "|" + (x.id ?? x.memberId));
    const start = cursor ? all.findIndex((x) => key(x) === cursor) + 1 : 0;
    if (cursor && !start) invalid("query.cursor");
    const items = all.slice(start, start + limit);
    return {
      items,
      nextCursor: start + items.length < all.length ? key(items.at(-1)!) : null,
    };
  }
}

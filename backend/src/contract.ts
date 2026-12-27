import { Ajv } from "ajv";
import { default as addFormats } from "ajv-formats";
import { invalid, midnight, date, type Data } from "./common.js";
import { regions } from "./office.js";
import catalog from "./contract.json" with { type: "json" };
export const ops = catalog.ops;
export type Operation = (typeof ops)[number];
const types: Data = catalog.types;
const ajv = new Ajv({ strict: false, allErrors: true, ownProperties: true });
(addFormats as any).default?.(ajv) ?? (addFormats as any)(ajv);
const int = {
    type: "integer",
    minimum: Number.MIN_SAFE_INTEGER,
    maximum: Number.MAX_SAFE_INTEGER,
  },
  str = { type: "string", minLength: 1, pattern: "\\S" };
const base: Data = {
  Rating: { type: "integer", minimum: 1, maximum: 5 },
  ReviewText: { ...str, maxLength: 1000 },
  Picks: { type: "array", items: str, uniqueItems: true, maxItems: 3 },
  ReviewLimit: { type: "integer", minimum: 1, maximum: 30, default: 10 },
  ID: { type: "string", pattern: "^\\S+$" },
  Rev: { type: "string", pattern: "^\\S+$" },
  Str: str,
  Email: { type: "string", format: "email", pattern: "@[^@]+\\." },
  URL: { type: "string", format: "uri", pattern: "^https?://" },
  Bool: { type: "boolean" },
  Positive: { ...int, minimum: 1 },
  Int: int,
  Num: { type: "number" },
  P: { ...int, minimum: 0 },
  Time: {
    type: "string",
    format: "date-time",
    pattern:
      "^\\d{4}-\\d\\d-\\d\\dT(?:[01]\\d|2[0-3]):[0-5]\\d:[0-5]\\d\\+09:00$",
  },
  Date: { type: "string", format: "date" },
  Clock: { type: "string", pattern: "^(?:[01]\\d|2[0-3]):[0-5]\\d$" },
  Binary: { type: "string", format: "binary" },
};
export function schema(expr: string): Data {
  if (base[expr]) return base[expr];
  if (expr === "—") expr = "{}";
  if (expr.endsWith("?"))
    return { anyOf: [schema(expr.slice(0, -1)), { type: "null" }] };
  if (expr.endsWith("[]"))
    return { type: "array", items: schema(expr.slice(0, -2)) };
  if (expr.includes(" + ")) {
    const parts = expr.split(" + ").map(schema);
    return {
      type: "object",
      additionalProperties: false,
      properties: Object.assign({}, ...parts.map((x) => x.properties)),
      required: parts.flatMap((x) => x.required),
    };
  }
  if (expr.startsWith("Page<"))
    return schema(types["Page<T>"].replace("T[]", expr.slice(5, -1) + "[]"));
  if (types[expr]) return schema(types[expr]);
  if (expr.includes(" | ")) return { type: "string", enum: expr.split(" | ") };
  if (!expr.startsWith("{")) throw Error(expr);
  const properties: Data = {},
    required: string[] = [];
  for (const part of expr.slice(1, -1).split(", ").filter(Boolean)) {
    const [name, t] = part.split(":"),
      k = name.replace("?", "");
    properties[k] = schema(t);
    if (!name.endsWith("?")) required.push(k);
    if (k === "recentReviews") properties[k].maxItems = 3;
    if (k === "limit" && t !== "ReviewLimit")
      properties[k] = { ...properties[k], maximum: 100, default: 20 };
    if (k === "reason" && t === "Str") properties[k] = { type: "string" };
    if (k === "password")
      properties[k] = { type: "string", minLength: 1, writeOnly: true };
  }
  return { type: "object", additionalProperties: false, properties, required };
}
const checks = new Map<string, ReturnType<typeof ajv.compile>>();
function validate(expr: string, data: any, prefix: string) {
  let check = checks.get(expr);
  if (!check) {
    check = ajv.compile(schema(expr));
    checks.set(expr, check);
  }
  if (!check(data)) {
    const e = check.errors![0],
      sub = e.params.additionalProperty ?? e.params.missingProperty;
    const field = [prefix, ...e.instancePath.split("/").filter(Boolean), sub]
      .filter(Boolean)
      .join(".");
    if (prefix === "response") throw Error("Invalid response " + field);
    invalid(field, expr === "ReviewInput" ? "INVALID_REVIEW" : "INVALID_INPUT");
  }
}
export function validateResult(op: Operation, value: any) {
  if (op.output) validate(op.output, value, "response");
}
export function inputs(op: Operation, q: Data, body: Data, path: Data) {
  const s = schema(op.query);
  for (const k of Object.keys(q)) {
    if (typeof q[k] !== "string") invalid("query." + k);
    if (["integer", "number"].includes(s.properties[k]?.type)) {
      if (!/^-?\d+(\.\d+)?$/.test(q[k]) || !Number.isFinite(+q[k]))
        invalid("query." + k);
      q[k] = Number(q[k]);
    }
  }
  for (const [k, v] of Object.entries(path))
    if (!/^\S+$/.test(v)) invalid("path." + k);
  validate(op.query, q, "query");
  if (op.id !== "G03")
    validate(
      op.body,
      op.id === "R07" && typeof body.body === "string"
        ? { ...body, body: body.body.trim() }
        : body,
      "body",
    );
  if ((q.lat === undefined) !== (q.lng === undefined)) invalid("query.lat");
  if (Math.abs(q.lat) > 90 || Math.abs(q.lng) > 180) invalid("query.lat");
  if (!!q.from !== !!q.to) invalid("query.from");
  if (q.from) {
    const d = new Date(midnight(q.from) + 9 * 3600000);
    d.setUTCFullYear(d.getUTCFullYear() + 1);
    if (q.from > q.to || q.to >= date(+d - 9 * 3600000)) invalid("query.to");
  }
}
const extra: Data = {
  H05: "쿠키 sid. 유휴 30분 또는 발급 후 24시간이면 만료.",
  G04: "공개 시 대표 사진, 활성 좌석, 영업일 각각 1개 이상 필수. 제거·만료 ID는 INVALID_PHOTO.",
  G07: "격자 0.01. 공개 지점에 유효한 좌석을 하나 이상 유지한다. 0석은 INVALID_LAYOUT. 유효 중지·예약 침해는 EXISTING_BOOKINGS.",
  G03: "파일 한 개 최대 5,000,000바이트. 미연결 24시간 후 폐기. 삭제 후에도 종결 24시간 미만 동일 키와 바이트로 재요청 시 최초 201 응답만 재생한다. 파일·권한은 복원되지 않으며 24시간부터 KEY_EXPIRED.",
  P06: "직접·간접 대상 재검사. 간접 대상이 없어도 confirmedIndirectIds: [] 필수.",
  S01: "usedMinutes는 초 합산 후 소수 둘째 자리까지 반올림한다.",
};
export function specification() {
  const paths: Data = {};
  for (const op of ops) {
    const q = schema(op.query),
      parameters: Data[] = Object.keys(q.properties).map((name) => ({
        name,
        in: "query",
        required: q.required.includes(name),
        schema: q.properties[name],
      }));
    for (const m of op.path.matchAll(/\{(\w+)\}/g))
      parameters.push({
        name: m[1],
        in: "path",
        required: true,
        schema: base.ID,
      });
    if (op.key)
      parameters.push({
        name: "Idempotency-Key",
        in: "header",
        required: true,
        schema: base.ID,
        description: "작업별 난수. 종결 후 24시간 미만 동일 요청 재생",
      });
    const mime = op.id === "G03" ? "multipart/form-data" : "application/json";
    const requestBody =
      op.body === "—"
        ? undefined
        : {
            required: true,
            content: { [mime]: { schema: schema(op.body), example: op.input } },
          };
    if (requestBody && ["H01", "H09"].includes(op.id))
      Object.assign(requestBody.content[mime].schema.properties.password, {
        minLength: 8,
        maxLength: 64,
      });
    if (requestBody && ["G02", "G04"].includes(op.id))
      requestBody.content[mime].schema.properties.region = {
        type: "string",
        enum: regions,
      };
    const headers = {
      "X-Request-Id": { required: true, schema: base.ID },
      "X-Server-Time": { required: true, schema: base.Time },
    };
    const responses: Data = {
      [op.status]: {
        description: op.title,
        headers,
        content: op.output
          ? {
              "application/json": {
                schema: schema(op.output),
                example: op.example,
              },
            }
          : undefined,
      },
    };
    if (["M04", "M05", "M07"].includes(op.id)) {
      const output = responses[op.status].content["application/json"].schema;
      const booking = op.id === "M05" ? output.properties.booking : output;
      Object.assign(booking.properties.history, { minItems: 1, maxItems: 1 });
    }
    const errors: Data = {};
    let status = "";
    for (const item of [
      "400 INVALID_INPUT",
      "429 RATE_LIMITED",
      "500 INTERNAL_ERROR",
      "503 UNAVAILABLE",
      ...(op.role !== "공개" ? ["401 SESSION_REQUIRED"] : []),
      ...(op.method !== "GET" || op.role !== "공개" ? ["403 FORBIDDEN"] : []),
      ...(requestBody ? ["415 UNSUPPORTED_MEDIA"] : []),
      ...(op.key
        ? ["409 KEY_REUSED", "409 KEY_EXPIRED", "409 IN_PROGRESS"]
        : []),
      ...op.errors.split(", "),
    ]) {
      const m = item.match(/^(?:(\d+) )?([A-Z_]+)$/);
      if (!m) continue;
      status = m[1] || status;
      (errors[status] ??= new Set()).add(m[2]);
    }
    for (const [s, codes] of Object.entries(errors) as [
      string,
      Set<string>,
    ][]) {
      const err = schema("Error");
      err.properties.code = { type: "string", enum: [...codes] };
      if (["400", "422"].includes(s)) err.required.push("fields");
      if (s === "429") err.required.push("retryAfterSec");
      if (err.properties.fields) err.properties.fields.minItems = 1;
      if (err.properties.affectedIds) err.properties.affectedIds.minItems = 1;
      if (s === "409") {
        err.allOf = [];
        const needs = (code: string, field: string) => {
          if (codes.has(code))
            err.allOf.push({
              if: { properties: { code: { const: code } } },
              then: { required: [field] },
            });
        };
        needs("IN_PROGRESS", "retryAfterSec");
        needs("INSUFFICIENT_POINTS", "shortage");
        if (op.id.startsWith("R")) needs("PASS_CONFLICT", "affectedIds");
        if (!err.allOf.length) delete err.allOf;
      }
      responses[s] = {
        description: [...codes].join(", "),
        headers,
        content: { "application/json": { schema: err } },
      };
    }
    (paths[op.path] ??= {})[op.method.toLowerCase()] = {
      operationId: op.id,
      tags: [op.role],
      summary: op.id + " " + op.title,
      description:
        op.description +
        " " +
        (extra[op.id] ?? "") +
        (["R02", "X01", "X03", "P05"].includes(op.id) ? " 유효기간 15분." : ""),
      parameters,
      requestBody,
      responses,
      security: op.role === "공개" ? [] : [{ sid: [] }],
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "스터디룸 예약 API",
      version: "1.0.0",
      description:
        "§10 우선 · 서울 시각 · 변경 요청은 허용된 Origin 필수 · 모의 포인트와 로컬 메일만 사용. 로컬에서 로그인 후 같은 브라우저 프로필과 호스트로 Swagger를 여세요. 127.0.0.1:5173에서 로그인했다면 http://127.0.0.1:3000/docs 를 사용하세요. localhost와 127.0.0.1은 세션 쿠키를 공유하지 않습니다.",
    },
    components: {
      securitySchemes: { sid: { type: "apiKey", in: "cookie", name: "sid" } },
    },
    paths,
  };
}

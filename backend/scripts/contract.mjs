// Read the owner's on-disk tables, retaining original operation IDs for traceability.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import assert from "node:assert/strict";
const dir = "../../API명세/";
const source = readFileSync(
  dir + readdirSync(dir).find((x) => x.includes("통합") && x.endsWith(".md")),
  "utf8",
);
assert.match(source, /## 10\./);
const types = Object.fromEntries(
  [
    ...source
      .split("## 4. 요청")[1]
      .split("## 5.")[0]
      .matchAll(/^(\w+(?:<T>)?) = (.+)$/gm),
  ].map((m) => [m[1], m[2]]),
);
const ops = source
  .split("## 5. 작업")[1]
  .split("## 6.")[0]
  .split(/^#### /m)
  .slice(1)
  .map((s) => {
    const [id, title] = s.split("\n")[0].split(" · ");
    const [, role, key, method, path] = s.match(
      /\*\*(\S+?)( K)?\*\* · .(\w+) (\/api\/v1\/[^\x60]+)/,
    );
    const [, query, body, status, output = "", errors, description] = s.match(
      /- 쿼리 .([^\x60]+). · 본문 .([^\x60]+).\n- 성공 .(\d+)(?: ([^\x60]+))?. · 추가 오류 (.+)\n- (.+)/,
    );
    const [request, response] = s
      .split("\x60\x60\x60text\n")[1]
      .split("\x60\x60\x60")[0]
      .trim()
      .split("\n\n");
    const example = (s) =>
      s.split("\n")[1]?.startsWith("{")
        ? JSON.parse(s.split("\n")[1])
        : undefined;
    return {
      id,
      title,
      role,
      key: !!key,
      method,
      path,
      query,
      body,
      status: +status,
      output,
      errors: errors.replaceAll("\x60", ""),
      description,
      input: example(request),
      example: example(response),
    };
  });
assert.equal(ops.length, 53);
assert.equal(ops.filter((o) => o.key).length, 17);
assert.equal(Object.keys(types).length, 80);
// §10 overrides the old response types and the illustrative TTL.
types.Stats = types.Stats.replace("usedMinutes:Int", "usedMinutes:Num");
types.RefundResult = types.RefundResult.replace(
  "booking:AdminBookingRow",
  "booking:AdminBooking",
);
for (const op of ops) {
  if (["R02", "X01", "X03", "P05"].includes(op.id))
    op.example.expiresAt = "2026-12-27T10:15:00+09:00";
  if (op.id === "G04")
    op.description = op.description.replace(
      "공개 시 최소 1장을 제안하며",
      "공개 시 최소 1장이 필요하며",
    );
  if (op.id === "G03")
    op.description = op.description.replace(
      "5,000,000바이트로 제안한다",
      "5,000,000바이트로 제한한다",
    );
  if (op.id === "X03")
    op.description = op.description.replace("제안한다", "지정한다");
  if (op.id === "X01")
    op.description = op.description.replace("검사하는 안이다", "검사한다");
  if (["M04", "M05", "M07"].includes(op.id)) {
    const booking = op.id === "M05" ? op.example.booking : op.example;
    if (op.id !== "M05") op.output = "AdminBooking";
    booking.history = [
      {
        id: "a1",
        at: booking.changedAt,
        type: { M04: "MOVE", M05: "REFUND", M07: "END" }[op.id],
        actorId: "admin",
        fromSeatId: op.id === "M04" ? "s1" : null,
        toSeatId: op.id === "M04" ? booking.seatId : null,
        reason: op.input.reason,
      },
    ];
    op.description += " 이번 변경 이력 한 건만 반환한다.";
  }
}
mkdirSync("src", { recursive: true });
const file = "src/contract.json",
  result = JSON.stringify({ types, ops }, null, 2) + "\n";
if (process.argv.includes("--check"))
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), JSON.parse(result));
else writeFileSync(file, result);
console.log(
  Object.keys(types).length,
  ops.length,
  ops.filter((o) => o.key).length,
);

import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { specification, ops } from "../dist/contract.js";
execFileSync(process.execPath, ["scripts/contract.mjs", "--check"]);
const origin = process.env.PUBLIC_ORIGIN;
const live = await (await fetch(origin + "/openapi.json")).json();
assert.deepEqual(live, JSON.parse(JSON.stringify(specification())));
const paths = Object.values(live.paths).flatMap(Object.values);
assert.equal(paths.length, 53);
const log = (msg) => console.log(msg);
const ui = await (await fetch(origin + "/docs")).text();
assert(ui.includes("swagger-ui"));
assert.equal((await fetch(origin + "/docs/swagger-ui-bundle.js")).status, 200);
for (const path of ["/ready", "/health"])
  assert.equal((await fetch(origin + path)).status, 200);
const frontend = "../frontend/src/contract.ts";
const text = readFileSync(frontend, "utf8");
let count = 0;
for (const op of ops) {
  const match = text.match(
    new RegExp(
      '["\u0027]?' +
        op.id +
        '["\u0027]?\\s*:\\s*\\[\\s*["\u0027](GET|POST|PUT|DELETE)["\u0027]\\s*,\\s*["\u0027]([^"\u0027]+)["\u0027]\\s*,\\s*(true|false)\\s*,\\s*(\\d+)',
    ),
  );
  if (match) {
    assert.deepEqual(
      match.slice(1),
      [op.method, op.path.slice(7), String(op.key), String(op.status)],
      op.id,
    );
    count++;
  }
}
assert.equal(count, 53);
log({
  operations: paths.length,
  keys: ops.filter((o) => o.key).length,
  frontendMatched: count,
});

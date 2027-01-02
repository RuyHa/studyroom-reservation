import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { generate, outputUrl, render } from "./generate.mjs";

const require = createRequire(
  new URL("../../backend/package.json", import.meta.url),
);
const ajv = new (require("ajv/dist/2020").default)({
  strict: false,
  allErrors: true,
});
require("ajv-formats")(ajv);

const spec = generate();
const operations = Object.values(spec.paths).flatMap((item) =>
  Object.values(item),
);
const byId = Object.fromEntries(operations.map((op) => [op.operationId, op]));
const json = "application/json";
const input = (id) => byId[id].requestBody.content[json].example;
const output = (id) =>
  Object.values(byId[id].responses)[0].content[json].example;

test("the checked-in document is a deterministic build", () => {
  const source = readFileSync(outputUrl, "utf8");
  assert(
    source === render(),
    "Run node docs/api/generate.mjs to refresh openapi.json",
  );
  assert.deepEqual(JSON.parse(source), spec);
});

test("only published operations and their referenced schemas are present", () => {
  const expected = {
    B01: "get branches",
    B02: "get branches/{branchId}",
    B03: "get branches/{branchId}/reviews",
    H01: "post accounts",
    H05: "post sessions",
    H06: "get session",
    H07: "delete session",
    R01: "get branches/{branchId}/availability",
    R02: "post reservation-quotes",
    R03: "post reservations",
    R04: "get me/reservations",
    R05: "get me/reservations/{bookingId}",
    R06: "post me/reservations/{bookingId}/cancel",
    R07: "post me/reservations/{bookingId}/review",
    W01: "get me/wallet",
    W02: "post me/topups",
    P01: "get pass-products",
    P02: "get pass-products/{productId}",
    P03: "post me/passes",
    P04: "get me/passes",
    P05: "post me/passes/{passId}/cancel-preview",
    P06: "post me/passes/{passId}/cancel",
  };
  const guest = new Set(["B01", "B02", "B03", "H01", "H05"]);
  assert.equal(spec.openapi, "3.1.0");
  assert.equal(operations.length, 22);
  for (const [id, entry] of Object.entries(expected)) {
    const [verb, path] = entry.split(" ");
    const op = spec.paths["/api/v1/" + path][verb];
    assert.equal(op.operationId, id);
    assert.deepEqual(op.security, guest.has(id) ? [] : [{ sid: [] }]);
  }
  const refs = new Set();
  function visit(node) {
    if (!node || typeof node !== "object") return;
    if (node.$ref) {
      assert.match(node.$ref, /^#\/components\/schemas\/\w+$/);
      refs.add(node.$ref.split("/").at(-1));
    }
    for (const child of Object.values(node)) visit(child);
  }
  visit(spec);
  assert.deepEqual(refs, new Set(Object.keys(spec.components.schemas)));
  assert.equal(input("H01").password, "********");
  assert.equal(input("H01").passwordConfirm, "********");
  assert.equal(input("H05").password, "********");
  assert.equal(output("H06").email, null);
});

function validate(schema, value, label) {
  if (schema.$ref)
    schema = spec.components.schemas[schema.$ref.split("/").at(-1)];
  const valid = ajv.compile(schema);
  assert(valid(value), label + " " + ajv.errorsText(valid.errors));
}

test("validate every parameter, header and JSON example, including errors", () => {
  const count = {
    required: 0,
    optional: 0,
    requests: 0,
    successes: 0,
    errors: 0,
    noContent: 0,
    headers: 0,
  };
  for (const op of operations) {
    const id = op.operationId;
    for (const p of op.parameters) {
      if (!p.required) {
        assert(
          !Object.hasOwn(p, "example"),
          id + " " + p.name + " must not prefill the filter",
        );
        assert(!Object.hasOwn(p.schema, "example"));
        count.optional++;
        continue;
      }
      validate(p.schema, p.example, id + " " + p.name);
      count.required++;
    }
    if (op.requestBody) {
      const m = op.requestBody.content[json];
      validate(m.schema, m.example, id + " request");
      count.requests++;
    }
    for (const [status, r] of Object.entries(op.responses)) {
      const label = id + " " + status;
      for (const h of Object.values(r.headers)) {
        validate(h.schema, h.example, label + " header");
        count.headers++;
      }
      if (status === "204") {
        assert.equal(id, "H07");
        assert(!r.content);
        count.noContent++;
        continue;
      }
      const m = r.content[json];
      validate(m.schema, m.example, label);
      if (+status >= 400) {
        assert.equal(m.example.requestId, r.headers["X-Request-Id"].example);
        count.errors++;
      } else count.successes++;
    }
  }
  assert.deepEqual(count, {
    required: 17,
    optional: 22,
    requests: 9,
    successes: 21,
    errors: 164,
    noContent: 1,
    headers: 372,
  });
});

test("nested time formats and the two reported dates are fixed, valid KST values", () => {
  function walk(node) {
    if (!node || typeof node !== "object") return;
    if (
      ["date-time", "date"].includes(node.format) ||
      node.pattern?.endsWith("[0-5]\\d$")
    ) {
      validate(node, node.example, "time schema");
    }
    for (const child of Object.values(node)) walk(child);
  }
  walk(spec);
  assert.equal(
    output("B02").recentReviews[0].createdAt,
    "2027-01-01T11:30:00+09:00",
  );
  assert.deepEqual(output("B02").recentReviews, output("B03").items);
  assert.deepEqual(output("B03").items[0], output("R07").review);
  const credit = output("W02");
  assert.equal(credit.entry.at, "2027-01-02T10:00:00+09:00");
  assert.deepEqual(credit.entry, output("W01").items[0]);
  assert.equal(credit.entry.delta, input("W02").amount);
  assert.equal(credit.entry.balance, credit.balance);
  assert.equal(credit.entry.kind, "TOPUP");
});

test("reservation times, quote and preview expiry and refunds agree", () => {
  for (const id of ["R02", "P05"]) {
    const h = byId[id].responses[200].headers;
    assert.equal(
      Date.parse(output(id).expiresAt) - Date.parse(h["X-Server-Time"].example),
      15 * 60 * 1000,
    );
  }
  for (const key of ["start", "end"]) {
    const p = byId.R01.parameters.find((p) => p.name === key);
    assert.equal(p.example, input("R02")[key]);
    for (const id of ["R01", "R02", "R03", "R05", "R06"])
      assert.equal(output(id)[key], p.example);
  }
  assert.equal(
    Date.parse(input("R02").end) - Date.parse(input("R02").start),
    90 * 60 * 1000,
  );
  assert.equal(output("R06").refunded, output("R03").charged);
  assert.equal(output("P06").entry.delta, output("P05").refund);
  assert.equal(output("P06").pass.cancelledAt, output("P06").entry.at);
});

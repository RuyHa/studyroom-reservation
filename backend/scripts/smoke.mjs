import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { time, hour } from "../dist/common.js";
const account = JSON.parse(readFileSync(".local/accounts.json"))[0];
let cookie = "";
async function call(path, body, key, expected = 200) {
  const res = await fetch("http://localhost:3000/api/v1" + path, {
    method: body ? "POST" : "GET",
    headers: {
      Origin: "http://localhost:5173",
      "Content-Type": "application/json",
      cookie,
      ...(key ? { "Idempotency-Key": key } : {}),
    },
    body: JSON.stringify(body),
  });
  const result = await res.json();
  console.log(
    path,
    res.status,
    result.code ?? result.status ?? "ok",
    result.charged ?? "",
    result.refunded ?? "",
  );
  assert.equal(res.status, expected);
  if (res.headers.has("set-cookie"))
    cookie = res.headers.get("set-cookie").split(";")[0];
  return result;
}
await call("/sessions", account);
await call("/session");
const bal = (await call("/me/wallet")).balance;
const b = (await call("/branches")).items.find((b) => b.id === "b1");
await call("/branches/" + b.id);
const t = (Math.ceil((Date.now() + 6 * hour) / (hour / 2)) * hour) / 2;
const slot = { start: time(t), end: time(t + hour * 1.5) };
const m = await call(
  "/branches/" + b.id + "/availability?" + new URLSearchParams(slot),
);
const quote = await call("/reservation-quotes", {
  ...slot,
  branchId: b.id,
  seatId: m.seats.find((s) => s.availability === "FREE").id,
});
const key = crypto.randomUUID();
const booking = await call(
  "/reservations",
  { quoteId: quote.quoteId },
  key,
  201,
);
assert.equal(booking.charged, 8000);
assert.deepEqual(
  await call("/reservations", { quoteId: quote.quoteId }, key, 201),
  booking,
);
assert.equal((await call("/me/wallet")).balance, bal - 8000);
await call("/me/reservations?tab=OPEN");
const detail = await call("/me/reservations/" + booking.id);
const cancel = await call(
  "/me/reservations/" + booking.id + "/cancel",
  { rev: detail.rev },
  crypto.randomUUID(),
);
assert.equal(cancel.refunded, 8000);
assert.equal((await call("/me/wallet")).balance, bal);

// Pure memory tests. No environment, sockets or SQL server.
import assert from "node:assert/strict";
import test from "node:test";
import { generate, validate } from "../scripts/demo137-plan.mjs";
import { day, epoch, midnight, time } from "../dist/common.js";

const base = midnight("2026-12-27");
const now = epoch("2026-12-27T19:45:00+09:00");
const locations = new Map(
  Array.from({ length: 20 }, (_, i) => {
    const id = "b" + (i + 1);
    const config = {
      id,
      name: "지점 " + id,
      published: true,
      closedDates: [],
      stops: [],
      week: Array.from({ length: 7 }, (_, i) => ({
        weekday: i + 1,
        mode: "ALL_DAY",
        open: "00:00",
        close: "00:00",
        nextDay: true,
      })),
      seats: Array.from({ length: 12 }, (_, i) => ({
        id: id + "s" + i,
        label: "A" + i,
        features: [],
      })),
    };
    return [
      id,
      {
        created: new Date(base),
        versions: [{ since: new Date(base), config }],
      },
    ];
  }),
);
const plan = await generate(now, locations, []);
test("valid batch and dynamic time boundary", () => {
  validate(plan, now, locations, []);
  assert.throws(() => validate(plan, now + day, locations, []));
});
for (const [name, mutate] of Object.entries({
  "wrong balance": (p) => p.ledger[2].balance++,
  "wrong final balance": (p) => p.accounts.at(-1).balance++,
  "missing consent version": (p) => delete p.accounts[0].consent.terms.version,
  "cancellation after start": (p) => {
    const b = p.bookings.find((r) => r.cancelled).data;
    b.history[0].at = b.end;
  },
  "tampered refund": (p) =>
    p.bookings.find((r) => r.cancelled).data.returns[0].amount++,
  "pass expiry": (p) =>
    (p.passes.find((p) => p.data.startsAt).data.expiresAt = time(base)),
  "pass attached to wrong user": (p) => (p.passes[0].uid = p.accounts[0].id),
  "expired booking window": (p) => {
    const b = p.bookings.find((r) => !r.cancelled).data;
    b.changedAt = b.history[0].at = time(epoch(b.start) - 8 * day);
  },
  "branch created after confirmation": (_, l) =>
    (l.get("b1").created = new Date(now)),
  "mid-visit seat removed": (p, l) => {
    const r = p.bookings.find((r) => !r.cancelled);
    const { versions } = l.get(r.branch);
    versions.push({
      since: new Date(+r.starts + 60000),
      config: { ...versions[0].config, seats: [] },
    });
  },
  "closed date": (_, l) =>
    l.get("b1").versions[0].config.closedDates.push("2026-12-27"),
  "seat pause": (p, l) => {
    const r = p.bookings[0];
    l.get(r.branch).versions[0].config.stops.push({
      seatId: r.seat,
      start: r.data.start,
      end: r.data.end,
    });
  },
  "existing booking overlap": (p, l, existing) =>
    existing.push({ ...p.bookings[0], uid: "other" }),
})) {
  test("rejects " + name, () => {
    const [p, l, existing] = structuredClone([plan, locations, []]);
    mutate(p, l, existing);
    assert.throws(() => validate(p, now, l, existing));
  });
}

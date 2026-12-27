import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { Test } from "@nestjs/testing";
import { Ajv } from "ajv";
import formats from "ajv-formats";
import sharp from "sharp";
import pg from "pg";
import { AppModule, configure } from "../dist/http.js";
import { Clock, Database, assertLocal } from "../dist/database.js";
import { LocalDelivery, Maintenance } from "../dist/mail.js";
import {
  day,
  hour,
  time,
  date,
  sign,
  id,
  nextMonth,
  hash,
  stable,
} from "../dist/common.js";
import { ops, validateResult } from "../dist/contract.js";
import { open, checkSlot } from "../dist/branches.js";
assertLocal();
assert.match(
  process.cwd(),
  /\.photo-test-[\w-]+\/app\/backend$/,
  "Use npm test",
);
assert.equal(process.env.NODE_ENV, "test");
assert.notEqual(new URL(process.env.DATABASE_URL).port, "55432");
const parent = new pg.Client({ connectionString: process.env.DATABASE_URL });
const name = "studyroom_test_" + id().replaceAll("-", "");
const accounts = JSON.parse(readFileSync(".local/accounts.json"));
const [member, second, admin] = accounts;
let now = Date.parse("2027-01-31T09:00:00+09:00"),
  delivery = true;
let app,
  pool,
  url,
  spec,
  tick,
  created = false;
const success = new Set(),
  checkers = new Map();
const ajv = new Ajv({ strict: false });
formats(ajv);
const origin = "http://127.0.0.1:5173";
const cookies = new Map();
function verify(schema, result, tag) {
  let check = checkers.get(tag);
  if (!check) {
    check = ajv.compile(schema);
    checkers.set(tag, check);
  }
  assert(check(result), tag + ": " + JSON.stringify(check.errors));
}
async function call(
  opId,
  user = null,
  input,
  resource = "",
  expected,
  opts = {},
) {
  const op = ops.find((o) => o.id === opId);
  const path = op.path.replace(/\{\w+\}/, resource);
  const headers = {
    Origin: origin,
    Cookie: cookies.get(user) ?? "",
    ...opts.headers,
  };
  if (op.key && opts.key !== null)
    headers["Idempotency-Key"] = opts.key ?? id();
  let body,
    query = "";
  if (op.method === "GET" && input) query = "?" + new URLSearchParams(input);
  else if (op.id === "G03") {
    body = new FormData();
    body.append(
      "file",
      new Blob([input], { type: opts.type ?? "image/png" }),
      "test.png",
    );
    if (opts.extra) body.append("other", "field");
  } else if (input !== undefined) {
    headers["Content-Type"] = opts.type ?? "application/json";
    body = opts.raw ?? JSON.stringify(input);
  }
  const res = await fetch(url + path + query, {
    method: op.method,
    headers,
    body,
  });
  if (opts.status) assert.equal(res.status, opts.status);
  const rid = res.headers.get("x-request-id"),
    at = res.headers.get("x-server-time");
  assert(rid && at?.endsWith("+09:00"));
  const result = res.status === 204 ? undefined : await res.json();
  const response =
    spec.paths[op.path][op.method.toLowerCase()].responses[res.status];
  const tag = opId + " " + res.status + " " + (result?.code ?? "");
  assert(response, tag);
  if (result !== undefined)
    verify(response.content["application/json"].schema, result, tag);
  if (res.ok) {
    success.add(opId);
    assert.equal(res.status, op.status, tag);
    if (opId === "H05") {
      const cookie = res.headers.get("set-cookie");
      assert(
        cookie.includes("HttpOnly") &&
          cookie.includes("SameSite=Lax") &&
          !cookie.includes("Secure"),
      );
      cookies.set(user, cookie.split(";")[0]);
    }
    if (opId === "H07")
      assert(res.headers.get("set-cookie").includes("Max-Age=0"));
  } else {
    assert.equal(result.requestId, rid);
    if ([400, 422].includes(res.status)) assert(result.fields.length);
    if (res.status === 429 || result.code === "IN_PROGRESS")
      assert(result.retryAfterSec >= 1);
  }
  if (expected !== "any") assert.equal(result?.code, expected, tag);
  return result;
}
const login = (u) => call("H05", u, u);
async function logins() {
  for (const u of accounts) await login(u);
}
const one = async (sql, args = []) => (await pool.query(sql, args)).rows[0];
before(async () => {
  await parent.connect();
  await parent.query("create database " + name);
  created = true;
  const dbUrl = new URL(process.env.DATABASE_URL);
  dbUrl.pathname = "/" + name;
  process.env.DATABASE_URL = dbUrl.toString();
  process.env.NODE_ENV = "test";
  execFileSync(process.execPath, ["dist/setup.js", "--seed-v2"], {
    stdio: "pipe",
  });
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(Clock)
    .useValue({ now: () => now })
    .overrideProvider(LocalDelivery)
    .useValue({ accept: () => delivery })
    .compile();
  app = configure(module.createNestApplication({ bodyParser: false }));
  await app.listen(0, "127.0.0.1");
  pool = app.get(Database).pool;
  tick = () => app.get(Maintenance).tick();
  url = await app.getUrl();
  spec = await (await fetch(url + "/openapi.json")).json();
  await logins();
});
after(async () => {
  if (app) await app.close();
  if (created) {
    await parent.query("drop database " + name);
    rmSync(".local/" + name, { recursive: true, force: true });
  }
  await parent.end();
});
const slot = (start = now + hour, duration = hour) => ({
  start: time(start),
  end: time(start + duration),
});
const select = (
  start = now + hour,
  branchId = "b1",
  seat = 1,
  duration = hour,
) => ({ ...slot(start, duration), branchId, seatId: branchId + "s" + seat });
const book = async (u, selection) =>
  call("R03", u, { quoteId: (await call("R02", u, selection)).quoteId });
const buy = (u, productId = "all") =>
  call("P03", u, {
    productId,
    expectedPrice: productId === "all" ? 200000 : 150000,
  });
const info = {
  name: "검증점",
  region: "서울",
  address: "가상로 1",
  lat: 37.5,
  lng: 127,
  facilities: [],
  guide: "안내",
  policy: "규정",
};
const single = { label: "A", features: [], x: 0.1, y: 0.2 };
const week = Array.from({ length: 7 }, (_, i) => ({
  weekday: i + 1,
  mode: "ALL_DAY",
  nextDay: true,
  open: "00:00",
  close: "00:00",
}));
const png = await sharp({
  create: { width: 16, height: 16, channels: 3, background: "green" },
})
  .png()
  .toBuffer();
test("OpenAPI, docs, contract and all protected role boundaries", async () => {
  execFileSync(process.execPath, ["scripts/contract.mjs", "--check"]);
  assert.equal((await fetch(url + "/docs")).status, 200);
  assert.equal((await fetch(url + "/docs/swagger-ui-bundle.js")).status, 200);
  assert.equal(Object.values(spec.paths).flatMap(Object.keys).length, 53);
  for (const o of ops) {
    const doc = spec.paths[o.path][o.method.toLowerCase()];
    assert.equal(doc.operationId, o.id);
    assert.equal(
      doc.parameters.some((x) => x.name === "Idempotency-Key"),
      o.key,
    );
    assert.equal(doc.tags[0], o.role);
    validateResult(o, o.example);
    if (o.role === "공개") continue;
    const payload =
      o.id === "G03" ? png : o.method === "GET" ? undefined : o.input;
    await call(o.id, null, payload, "unknown", "SESSION_REQUIRED");
    if (o.role !== "세션")
      await call(
        o.id,
        o.role === "회원" ? admin : member,
        payload,
        "unknown",
        "FORBIDDEN",
      );
  }
});
test("Session, CSRF, JSON ambiguity, hidden account, limits, consent, links and revocation", async () => {
  await call("H05", null, member, "", "FORBIDDEN", {
    headers: { Origin: "http://localhost:9876" },
  });
  await call("H05", null, member, "", "INVALID_INPUT", {
    raw: '{"email":1,"email":2}',
  });
  await call("H05", null, member, "", "UNSUPPORTED_MEDIA", {
    type: "text/plain",
  });
  await call("H05", null, { ...member, target: "ADMIN" }, "", "FORBIDDEN");
  assert.equal((await call("H06", admin)).role, "ADMIN");
  const person = {
    email: "new@studyroom.test",
    password: id(),
    target: "MEMBER",
  };
  const signup = {
    email: person.email,
    password: person.password,
    privacy: true,
    terms: true,
  };
  await call("H01", null, { ...signup, terms: false }, "", "CONSENT_REQUIRED");
  await call(
    "H01",
    null,
    { ...signup, password: "short" },
    "",
    "WEAK_PASSWORD",
  );
  await call("H01", null, signup);
  await call("H05", person, person, "", "EMAIL_UNVERIFIED");
  const link = async (kind) =>
    sign(
      "link:" +
        (
          await one(
            "select event from mail where kind=$1 order by due desc limit 1",
            [kind],
          )
        ).event,
    );
  const old = await link("VERIFY");
  now += 6000;
  await call("H03", null, { email: person.email });
  await call("H02", null, { token: old }, "", "LINK_INVALID");
  const token = await link("VERIFY");
  await call("H04", null, { token, purpose: "VERIFY" });
  await call("H02", null, { token });
  await call("H02", null, { token }, "", "LINK_INVALID");
  await login(person);
  const mail = { email: person.email };
  await call("H08", null, mail);
  const reset = await link("RESET");
  await call("H09", null, { token: reset, password: id() });
  await call("H06", person, undefined, "", "SESSION_REQUIRED");
  await call("H09", null, { token: reset, password: id() }, "", "LINK_INVALID");
  for (let n = 0; n < 5; n++)
    await call("H05", person, person, "", "BAD_CREDENTIALS");
  await call("H05", person, person, "", "RATE_LIMITED");
  for (let n = 0; n < 2; n++) await call("H08", null, mail);
  await call("H08", null, mail, "", "RATE_LIMITED");
  await call("H07", second);
  await call("H06", second, undefined, "", "SESSION_REQUIRED");
  await login(second);
  now -= 6000;
});
test("Branch search and time, invalid input and amount boundaries", async () => {
  const all = await call("B01", null, { limit: 1 });
  assert.equal(all.regions.length, 17);
  const [gangneung] = (await call("B01", null, { q: "강릉" })).items;
  assert.equal(gangneung.todayOpen, "08:00");
  assert.equal(gangneung.openNow, true);
  assert((await call("B01", null, { cursor: all.nextCursor })).items.length);
  await call(
    "B01",
    null,
    { cursor: all.nextCursor, region: "서울" },
    "",
    "INVALID_INPUT",
  );
  await call("B01", null, { lat: 40 }, "", "INVALID_INPUT");
  await call("B01", null, { limit: 101 }, "", "INVALID_INPUT");
  assert.equal(
    (await call("B01", null, { lat: 37.5, lng: 127.03 })).items[0].id,
    "b1",
  );
  const detail = await call("B02", null, undefined, "b1");
  assert.equal(detail.photos.length, 4);
  assert.equal(
    (await fetch(url + new URL(detail.photos[0].url).pathname)).status,
    200,
  );
  await call("R01", member, slot(now + hour, hour / 2), "b1", "INVALID_TIME");
  await call(
    "R01",
    member,
    slot(now + 7 * day + hour / 2),
    "b1",
    "OUTSIDE_WINDOW",
  );
  await call("R01", member, slot(now + 7 * day, 12 * hour), "b1");
  await call("R01", member, slot(now + hour, 13 * hour), "b1", "TOO_LONG");
  await call("R01", member, slot(now + hour, 15 * hour), "b2", "CLOSED");
  await call("R01", member, slot(now + 14 * hour, 3 * hour), "b3");
  await call(
    "R01",
    member,
    { start: "2027-02-29T00:00:00+09:00", end: time(now) },
    "b1",
    "INVALID_INPUT",
  );
  await call("W02", member, { amount: 20000 }, "", "INVALID_AMOUNT");
  await call("W02", member, { amount: 10000 }, "", "INVALID_INPUT", {
    key: null,
  });
  assert.equal(time(nextMonth(now)), "2027-02-28T09:00:00+09:00");
});
test("B01/B02/B03 zero counts, local-only additive seed, ranking, filters and cursor", async () => {
  const b = await call("B02", null, undefined, "b1");
  assert.deepEqual(b.reviewSummary, {
    averageRating: null,
    reviewCount: 0,
    ratingCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    highlights: [],
  });
  assert.deepEqual(b.recentReviews, []);
  assert.deepEqual(await call("B03", null, {}, "b1"), {
    items: [],
    nextCursor: null,
  });
  const seed = () =>
    JSON.parse(
      execFileSync(
        process.execPath,
        ["scripts/seed-reviews.mjs", "--apply-local"],
        { encoding: "utf8" },
      ),
    );
  assert.equal(seed().inserted, 240);
  assert.equal(seed().inserted, 0);
  const cards = (await call("B01", null, { limit: 30 })).items;
  assert.equal(cards.length, 20);
  for (const card of cards) {
    const detail = await call("B02", null, undefined, card.id);
    assert.equal(card.address, detail.address);
    assert(
      !/가상|예시|데모|모의/.test(
        [card.address, detail.guide, ...detail.facilities].join(""),
      ),
    );
    const first = await call("B03", null, {}, card.id);
    assert.equal(
      first.items.length,
      Math.min(card.reviewSummary.reviewCount, 10),
    );
    assert.deepEqual(detail.recentReviews, first.items.slice(0, 3));
    const all = (await call("B03", null, { limit: 30 }, card.id)).items;
    assert(all.length >= 8 && all.length <= 20);
    const votes = detail.reviewKeywords
      .map((keyword) => ({
        keyword,
        count: all.filter((x) => x.keywords.includes(keyword)).length,
      }))
      .filter((v) => v.count)
      .sort((a, b) => b.count - a.count);
    const counts = Object.fromEntries(
      [1, 2, 3, 4, 5].map((n) => [n, all.filter((x) => x.rating === n).length]),
    );
    const average =
      Math.round((all.reduce((n, x) => n + x.rating, 0) * 10) / all.length) /
      10;
    assert.deepEqual(card.reviewSummary, {
      reviewCount: all.length,
      ratingCounts: counts,
      averageRating: average,
      highlights: votes,
    });
    assert.deepEqual(detail.reviewSummary, card.reviewSummary);
    const paged = [];
    let cursor;
    do {
      const page = await call(
        "B03",
        null,
        cursor ? { cursor, limit: 3 } : { limit: 3 },
        card.id,
      );
      paged.push(...page.items);
      cursor = page.nextCursor;
      assert(paged.length <= all.length);
    } while (cursor);
    assert.deepEqual(paged, all);
  }
  const { nextCursor } = await call("B03", null, { limit: 1 }, "b1");
  await call("B03", null, { cursor: nextCursor }, "b2", "INVALID_INPUT");
  for (const q of [
    { limit: 0 },
    { limit: 31 },
    { limit: 1.5 },
    { cursor: nextCursor + "x" },
  ])
    await call("B03", null, q, "b1", "INVALID_INPUT");
  await call("B03", null, {}, "unknown", "NOT_FOUND");
});
test("Race on seat/member, idempotent debit, stale quote and cancellation", async () => {
  const draft = select(now + 2 * hour, "b1", 1, 1.5 * hour);
  const quotes = await Promise.all(
    [member, second].map((u) => call("R02", u, draft)),
  );
  const race = await Promise.all(
    [member, second].map((u, i) =>
      call("R03", u, { quoteId: quotes[i].quoteId }, "", "any"),
    ),
  );
  assert.equal(race.filter((x) => x.code === "SEAT_CONFLICT").length, 1);
  const winner = race.findIndex((x) => x.id),
    u = accounts[winner],
    b = race[winner];
  assert.equal(b.charged, 8000);
  const occupied = await call("R01", u, slot(now + 2 * hour), "b1");
  assert.deepEqual(occupied.memberBookingIds, [b.id]);
  assert(occupied.memberConflict);
  assert.deepEqual(
    (await call("R01", accounts[1 - winner], slot(now + 2 * hour), "b1"))
      .memberBookingIds,
    [],
  );
  const debit = (await call("W01", u, { kind: "BOOK" })).items.find(
    (e) => e.bookingId === b.id,
  );
  assert.deepEqual(debit.booking, {
    branchName: b.branchName,
    seatLabel: b.seatLabel,
    start: b.start,
    end: b.end,
  });
  await call("R05", accounts[1 - winner], undefined, b.id, "NOT_FOUND");
  assert.equal((await call("R05", u, undefined, b.id)).cancelRefund, 8000);
  const key = id();
  const cancelled = await call("R06", u, { rev: b.rev }, b.id, undefined, {
    key,
  });
  assert.deepEqual(
    await call("R06", u, { rev: b.rev }, b.id, undefined, { key }),
    cancelled,
  );
  await call("R06", u, { rev: "wrong" }, b.id, "KEY_REUSED", { key });
  const q = await Promise.all(
    ["b1", "b2"].map((x) => call("R02", member, select(now + hour, x))),
  );
  const result = await Promise.all(
    q.map((x) => call("R03", member, { quoteId: x.quoteId }, "", "any")),
  );
  assert.equal(result.filter((x) => x.code === "MEMBER_CONFLICT").length, 1);
  const open = (await call("R04", member, { tab: "OPEN" })).items[0];
  await call("R06", member, { rev: open.rev }, open.id);
  const quote = await call("R02", member, select());
  now += 900000;
  await call("R03", member, { quoteId: quote.quoteId }, "", "STALE");
  now -= 900000;
  assert.equal((await call("W01", member)).balance, 300000);
});

test("15-minute quote cannot confirm even 1ms after start and cannot debit", async () => {
  const saved = now;
  const before = await call("W01", member);
  try {
    now = saved + 20 * 60000;
    const start = saved + hour / 2;
    const quote = await call("R02", member, select(start));
    assert.equal(quote.expiresAt, time(now + 900000));
    now = start + 1;
    await login(member);
    await call("R03", member, { quoteId: quote.quoteId }, "", "OUTSIDE_WINDOW");
    assert.deepEqual(await call("W01", member), before);
    assert(!(await call("R04", member, { tab: "OPEN" })).items.length);
  } finally {
    now = saved;
    await logins();
  }
});

const getOffice = (k) => call("G05", admin, undefined, k);
const media = async (p, u) =>
  (
    await fetch(url + new URL(p.url).pathname, {
      headers: { Cookie: cookies.get(u) ?? "" },
    })
  ).status;
const publish = (o, ids, published = true) => ({
  ...info,
  photoIds: ids,
  rev: o.rev,
  published,
});
let target;
test("Admin layouts, G03 replay, private files, G04 rollback, deletion and race", async () => {
  assert((await call("G01", admin)).items.length);
  let o = await call("G02", admin, info);
  const k = o.id;
  target = k;
  assert.equal(o.published, false);
  await call("B02", null, undefined, k, "NOT_FOUND");
  await call("G04", admin, publish(o, []), k, "INVALID_BRANCH");
  await call(
    "G07",
    admin,
    { rev: o.rev, seats: [single, single] },
    k,
    "DUPLICATE_LABEL",
  );
  await call(
    "G07",
    admin,
    { rev: o.rev, seats: [{ ...single, x: 0.125 }] },
    k,
    "INVALID_LAYOUT",
  );
  await call(
    "G06",
    admin,
    { rev: o.rev, week: week.slice(1) },
    k,
    "INVALID_HOURS",
  );
  o = await call("G06", admin, { rev: o.rev, week }, k);
  o = await call("G07", admin, { rev: o.rev, seats: [single] }, k);
  const key = id();
  await call("G03", admin, Buffer.from("bad"), k, "INVALID_PHOTO");
  await call("G03", admin, png, k, "INVALID_INPUT", { extra: true });
  await call("G03", admin, Buffer.alloc(5000001), k, "FILE_TOO_LARGE");
  const photo = await call("G03", admin, png, k, undefined, { key });
  assert.equal(await media(photo), 404);
  assert.equal(await media(photo, member), 404);
  assert.equal(await media(photo, admin), 200);
  assert.deepEqual(await call("G03", admin, png, k, undefined, { key }), photo);
  await call("G03", admin, Buffer.from("different"), k, "KEY_REUSED", { key });
  assert.equal((await getOffice(k)).photos.length, 0);
  const race = await Promise.all([
    call("G04", admin, publish(o, [photo.id]), k, "any"),
    call("G07", admin, { rev: o.rev, seats: [] }, k, "any"),
  ]);
  assert.equal(race.filter((x) => x.code === "STALE").length, 1);
  o = await getOffice(k);
  assert(!o.published || o.seats.length > 0);
  if (!o.published) {
    o = await call("G07", admin, { rev: o.rev, seats: [single] }, k);
    o = await call("G04", admin, publish(o, [photo.id]), k);
  }
  assert.equal(await media(photo), 200);
  await call("G07", admin, { rev: o.rev, seats: [] }, k, "INVALID_LAYOUT");
  await call("G04", admin, publish(o, []), k, "INVALID_BRANCH");
  assert.equal(await media(photo), 200);
  const [removed, replay] = await Promise.all([
    call("G04", admin, publish(o, [], false), k),
    call("G03", admin, png, k, undefined, { key }),
  ]);
  assert.deepEqual(replay, photo);
  assert.deepEqual(await call("G03", admin, png, k, undefined, { key }), photo);
  assert.equal(await media(photo), 404);
  assert.equal(await media(photo, admin), 404);
  await call("G04", admin, publish(removed, [photo.id]), k, "INVALID_PHOTO");
  assert.deepEqual(await getOffice(k), removed);
  const photo2 = await call(
    "G03",
    admin,
    Buffer.concat([png, Buffer.alloc(5000000 - png.length)]),
    k,
  );
  const linked = await call("G04", admin, publish(removed, [photo2.id]), k);
  assert.equal(linked.photos.length, 1);
  assert.equal(
    (await one("select count(*)::int n from photos where branch=$1", [k])).n,
    1,
  );
  await tick();
  assert.equal(
    (await one("select cleanup from photo_log where photo=$1", [photo.id]))
      .cleanup,
    "REMOVED",
  );
});
test("G03 expiry against cleanup and G04 link at exact boundary", async () => {
  const k = target,
    key = id(),
    start = now;
  const photo = await call("G03", admin, png, k, undefined, { key });
  const k2 = id(),
    linked = await call("G03", admin, png, k, undefined, { key: k2 });
  now += day - 1;
  await login(admin);
  assert.deepEqual(await call("G03", admin, png, k, undefined, { key }), photo);
  const o = await getOffice(k);
  const [saved] = await Promise.all([
    call("G04", admin, publish(o, [o.photos[0].id, linked.id]), k),
    tick(),
  ]);
  now++;
  await Promise.all([
    call("G03", admin, png, k, "KEY_EXPIRED", { key }),
    call(
      "G04",
      admin,
      publish(saved, [linked.id, photo.id]),
      k,
      "INVALID_PHOTO",
    ),
    tick(),
  ]);
  assert.equal(await media(photo, admin), 404);
  assert.equal(await media(linked), 200);
  assert.equal((await getOffice(k)).photos.length, 2);
  now++;
  await call("G03", admin, png, k, "KEY_EXPIRED", { key });
  await call("G03", admin, png, k, "KEY_EXPIRED", { key: k2 });
  now = start;
  await logins();
});
test("M01–M06 move, refund races, private reasons, exact time statistics and member filters", async () => {
  const b = await book(member, select(now, "b1"));
  const list = await call("M01", admin, { status: "IN_USE" });
  const row = list.items.find((x) => x.id === b.id);
  assert(row && !("history" in row));
  const candidates = await call("M03", admin, undefined, b.id);
  const target = candidates.items.find((x) => x.availability === "FREE");
  const move = {
    seatId: target.seatId,
    rev: b.rev,
    reason: "관리용 비공개",
    consulted: true,
  };
  await call(
    "M04",
    admin,
    { ...move, consulted: false },
    b.id,
    "CONSULT_REQUIRED",
  );
  const moved = await call("M04", admin, move, b.id);
  assert.equal(moved.history.length, 1);
  now += 61500;
  const payment = { rev: moved.rev, amount: 2000, reason: "관리용 비공개" };
  await call("M05", admin, { ...payment, amount: 6000 }, b.id, "REFUND_LIMIT");
  await call(
    "M05",
    admin,
    { ...payment, reason: " " },
    b.id,
    "REASON_REQUIRED",
  );
  const refunds = await Promise.all(
    [0, 1].map(() => call("M05", admin, payment, b.id, "any")),
  );
  assert.equal(refunds.filter((x) => x.code === "STALE").length, 1);
  const refund = refunds.find((x) => x.booking);
  assert.equal(refund.booking.history.length, 1);
  assert.equal(refund.remaining, 3000);
  assert.equal(refund.booking.status, "ENDED");
  await call(
    "M05",
    admin,
    { ...payment, rev: refund.booking.rev },
    b.id,
    "NOT_ACTIVE",
  );
  assert.equal((await call("M06", admin, undefined, b.id)).items.length, 1);
  assert.equal((await call("M02", admin, undefined, b.id)).history.length, 3);
  assert(
    !JSON.stringify(await call("R05", member, undefined, b.id)).includes(
      "관리용",
    ),
  );
  const period = { from: date(now), to: date(now) };
  const stats = await call("S01", admin, {
    ...period,
    unit: "DAY",
    branchId: "b1",
  });
  assert.equal(stats.items[0].usedMinutes, 1.02);
  const report = await call("S02", admin, { ...period, group: "BRANCH" });
  assert.equal(report.total.net, 3000);
  assert.equal(report.total.returned, report.total.booked - 3000);
  const tx = await call("S03", admin, { ...period, kind: "BOOK_RETURN" });
  assert(tx.items.some((x) => x.bookingId === b.id));
  const people = await call("S04", admin, { email: member.email });
  assert.equal(people.items.length, 1);
  assert.equal((await call("S05", admin, {}, row.memberId)).balance, 297000);
  assert.equal((await call("S06", admin, {}, row.memberId)).items.length, 0);
  await call("S01", admin, { unit: "DAY" }, "", "INVALID_INPUT");
  await call(
    "S02",
    admin,
    { group: "MEMBER", from: "2026-01-01", to: "2027-01-01" },
    "",
    "INVALID_INPUT",
  );
  await call("S03", admin, { from: "2027-01-01" }, "", "INVALID_INPUT");
  now += hour - 61500;
  await logins();
});
test("X01–X04 recompute affected sets, stop constraints, mail failures and manual retry", async () => {
  const s = select(now + 2 * hour, "b1", 3);
  const reservation = await book(member, s);
  const stop = { ...slot(now + 2 * hour), seatId: s.seatId, reason: "점검" };
  const preview = await call("X01", admin, stop, "b1");
  assert.deepEqual(preview.pointIds, [reservation.id]);
  const result = await call(
    "X02",
    admin,
    { previewId: preview.previewId },
    "b1",
  );
  assert.equal(result.refunded, 5000);
  assert.equal(result.mailCount, 1);
  const stopped = await call("R05", member, undefined, reservation.id);
  assert.equal(stopped.cause, "STOP");
  assert.equal(stopped.refunded, reservation.charged);
  assert.equal(stopped.cancellable, false);
  const notice = await one(
    "select payload from mail where kind='BOOKING' and payload->>'bookingId'=$1",
    [reservation.id],
  );
  assert.equal(notice.payload.cause, "STOP");
  assert.equal(notice.payload.refunded, 5000);
  await call("R02", member, s, "", "SEAT_STOPPED");
  const o = await getOffice("b1");
  await call(
    "G07",
    admin,
    { rev: o.rev, seats: [] },
    "b1",
    "EXISTING_BOOKINGS",
  );
  await call("X01", admin, stop, "b1", "ALREADY_BLOCKED");
  const dateInput = { date: date(now + day) };
  const x = await call("X03", admin, dateInput, "b1");
  const future = await book(member, select(now + day));
  await call("X04", admin, { previewId: x.previewId }, "b1", "STALE");
  const y = await call("X03", admin, dateInput, "b1");
  const applied = await call("X04", admin, { previewId: y.previewId }, "b1");
  assert.deepEqual(applied.cancelledIds, [future.id]);
  await call("R02", member, select(now + day), "", "CLOSED");
  const zero = await call("S01", admin, {
    from: dateInput.date,
    to: dateInput.date,
    unit: "WEEK",
    branchId: "b1",
  });
  assert.equal(zero.items[0].utilization, null);
  delivery = false;
  await call("H08", null, { email: member.email });
  await tick();
  for (const minutes of [1, 5, 30]) {
    now += minutes * 60000;
    await tick();
  }
  await logins();
  const failures = await call("N01", admin);
  const failed = failures.items.find((x) => x.kind === "BOOKING");
  assert.equal(failed.attempts, 4);
  assert(!failures.items.some((x) => x.kind === "RESET"));
  const resends = await Promise.all(
    [1, 2].map(() => call("N02", admin, { rev: failed.rev }, failed.id, "any")),
  );
  assert.equal(resends.filter((x) => x.accepted).length, 1);
  delivery = true;
  await tick();
  assert(
    (
      await one(
        "select count(*)::int n from mail where state='SENT' and kind='BOOKING'",
      )
    ).n > 0,
  );
  now += 24 * 60000;
  await logins();
});
test("P01–P06 pricing, pass cancellation consent, full refund, first-use activation, M07 fault and no alternative", async () => {
  const products = await call("P01", second, { branchId: "b1" });
  assert.equal(products.items.length, 2);
  const product = await call("P02", second, undefined, "monthly-b1");
  assert.equal(product.price, 150000);
  const { pass } = await buy(second, product.id);
  const linked = await book(second, select(now + hour, "b1", 4));
  assert.equal(linked.charged, 0);
  assert.equal(linked.passId, pass.id);
  const preview = await call("P05", second, undefined, pass.id);
  const payload = { previewId: preview.previewId };
  await call("P06", second, payload, pass.id, "INVALID_INPUT");
  await call(
    "P06",
    second,
    { ...payload, confirmedIndirectIds: ["foreign"] },
    pass.id,
    "STALE",
  );
  const cancelled = await call(
    "P06",
    second,
    { ...payload, confirmedIndirectIds: [] },
    pass.id,
  );
  assert.deepEqual(cancelled.cancelledIds, [linked.id]);
  assert.equal(cancelled.balance, 300000);
  assert.equal(
    (await call("R05", second, undefined, linked.id)).cause,
    "PASS_CANCEL",
  );
  const entries = (await call("W01", second)).items.filter(
    (e) => e.passId === pass.id,
  );
  assert.equal(entries.length, 2);
  for (const e of entries) assert.deepEqual(e.product, product);
  const active = (await buy(second)).pass;
  const office = await getOffice(target);
  const b = await book(second, {
    ...slot(now),
    branchId: target,
    seatId: office.seats[0].id,
  });
  const list = await call("P04", second, { status: "ACTIVE" });
  assert.equal(list.items[0].id, active.id);
  await call("P05", second, undefined, active.id, "NOT_CANCELLABLE");
  const closure = await call("X03", admin, { date: date(now) }, target);
  assert.equal(closure.allowed, false);
  await call(
    "X04",
    admin,
    { previewId: closure.previewId },
    target,
    "ACTIVE_EXISTS",
  );
  const input = { rev: b.rev, reason: "좌석 고장", faultConfirmed: false };
  await call("M07", admin, input, b.id, "FAULT_REQUIRED");
  const end = await call(
    "M07",
    admin,
    { ...input, faultConfirmed: true },
    b.id,
  );
  assert.equal(end.history.length, 1);
  assert.equal(end.status, "ENDED");
  assert.equal(end.refunded, 0);
  assert.equal(
    (await call("P04", second, { status: "ACTIVE" })).items.length,
    1,
  );
  const short = await call(
    "P03",
    second,
    { productId: "all", expectedPrice: 200000 },
    "",
    "INSUFFICIENT_POINTS",
  );
  assert.equal(short.shortage.missing, 100000);
  assert.equal((await call("W02", second, { amount: 100000 })).balance, 200000);
});
test("All 51 operations have schema-checked real successes", () => {
  assert.deepEqual(
    ops
      .filter((o) => !["B03", "R07"].includes(o.id) && !success.has(o.id))
      .map((o) => o.id),
    [],
  );
});

test("Concurrent keys, transaction rollback, refusal replay, expiry and insufficient funds", async () => {
  const user = (await call("H06", member)).id;
  const key = id(),
    amount = { amount: 10000 };
  const digest = hash(stable([user, "W02", {}, key]));
  const lock = await pool.connect();
  try {
    await lock.query("begin");
    await lock.query("select pg_advisory_xact_lock(hashtextextended($1,0))", [
      digest,
    ]);
    await call("W02", member, amount, "", "IN_PROGRESS", { key });
  } finally {
    await lock.query("rollback");
    lock.release();
  }
  const before = (await call("W01", member)).balance;
  await pool.query(
    "create function reject_credit() returns trigger language plpgsql as $$ begin raise exception 'test rollback';end $$;create trigger reject_credit before insert on ledger for each row execute function reject_credit()",
  );
  try {
    await call("W02", member, amount, "", "INTERNAL_ERROR", { key });
  } finally {
    await pool.query(
      "drop trigger reject_credit on ledger; drop function reject_credit()",
    );
  }
  assert.equal((await call("W01", member)).balance, before);
  const both = await Promise.all(
    [1, 2].map(() => call("W02", member, amount, "", "any", { key })),
  );
  const credit = both.find((x) => x.entry);
  assert(credit);
  assert.deepEqual(
    await call("W02", member, amount, "", undefined, { key }),
    credit,
  );
  assert.equal((await call("W01", member)).balance, before + 10000);
  const badKey = id();
  const bad = await call("W02", member, { amount: 123 }, "", "INVALID_AMOUNT", {
    key: badKey,
  });
  assert.deepEqual(
    await call("W02", member, { amount: 123 }, "", "INVALID_AMOUNT", {
      key: badKey,
    }),
    bad,
  );
  const s = select(now + hour, "b4");
  const previous = (await call("W01", member)).balance;
  await pool.query("update accounts set balance=0 where id=$1", [user]);
  const quote = await call("R02", member, s);
  const insufficient = await call(
    "R03",
    member,
    { quoteId: quote.quoteId },
    "",
    "INSUFFICIENT_POINTS",
  );
  assert.equal(insufficient.shortage.missing, 5000);
  await pool.query("update accounts set balance=$2 where id=$1", [
    user,
    previous,
  ]);
  await call("R03", member, { quoteId: quote.quoteId }, "", "STALE");
});
test("Cascades and purchase cancellation: isolated future fixtures, indirect consent and recomputation", async () => {
  // Deliberately import distant, historically connected future reservations.
  // They cannot be created through the current rolling seven-day window.
  const u = (await call("H06", member)).id;
  await call("W02", member, { amount: 100000 });
  await call("W02", member, { amount: 100000 });
  const first = (await buy(member, "monthly-b1")).pass;
  const other = (await buy(member, "monthly-b4")).pass;
  const third = (await buy(member, "monthly-b7")).pass;
  const direct = await book(member, select(now + 2 * hour, "b1", 5));
  const far = async (pass, branch, offset) => {
    const input = select(now + offset * day, branch);
    const data = {
      ...direct,
      ...input,
      id: id(),
      memberId: u,
      branchName: "가상",
      seatLabel: "A1",
      passId: pass.id,
      occupiedFrom: input.start,
      history: [],
      returns: [],
    };
    await pool.query(
      "insert into bookings values($1,$2,$3,$4,$5,$6,$5,false,null,$7,0,0,$8)",
      [data.id, u, branch, input.seatId, input.start, input.end, pass.id, data],
    );
    return data;
  };
  const indirect = await far(other, "b4", 30);
  const farthest = await far(third, "b7", 65);
  const hook = await call(
    "R06",
    member,
    { rev: direct.rev },
    direct.id,
    "PASS_CONFLICT",
  );
  assert(hook.affectedIds.includes(indirect.id));
  assert.equal(
    (await call("R05", member, undefined, direct.id)).status,
    "SCHEDULED",
  );
  const stop = await call(
    "X01",
    admin,
    { ...slot(now + 2 * hour), seatId: direct.seatId, reason: "점검" },
    "b1",
  );
  assert(!stop.allowed && stop.blockedIds.includes(indirect.id));
  await call(
    "X02",
    admin,
    { previewId: stop.previewId },
    "b1",
    "PASS_CONFLICT",
  );
  assert.equal(
    (await call("R05", member, undefined, direct.id)).status,
    "SCHEDULED",
  );
  // A preexisting incompatible assignment must be shown, never silently debited.
  await pool.query(
    "update passes set data=jsonb_set(data,'{product,branchId}','\"b10\"') where id=$1",
    [other.id],
  );
  const preview = await call("P05", member, undefined, first.id);
  assert.deepEqual(preview.cancelIds, [direct.id]);
  assert.deepEqual(preview.indirectCancelIds, [indirect.id, farthest.id]);
  await call(
    "P06",
    member,
    { previewId: preview.previewId, confirmedIndirectIds: [] },
    first.id,
    "STALE",
  );
  await pool.query(
    "update bookings set data=data||jsonb_build_object('rev',$1::text) where id=$2",
    [id(), indirect.id],
  );
  await call(
    "P06",
    member,
    {
      previewId: preview.previewId,
      confirmedIndirectIds: preview.indirectCancelIds,
    },
    first.id,
    "STALE",
  );
  const next = await call("P05", member, undefined, first.id);
  const result = await call(
    "P06",
    member,
    { previewId: next.previewId, confirmedIndirectIds: next.indirectCancelIds },
    first.id,
  );
  assert.equal(result.entry.delta, 150000);
  assert.equal(result.cancelledIds.length, 3);
  assert.deepEqual(result.remainingOrder, [other.id, third.id]);
  for (const k of result.cancelledIds)
    assert.equal(
      (await call("R05", member, undefined, k)).cause,
      "PASS_CANCEL",
    );
});
test("Credential limits, expiry at idle and absolute boundaries; delivery failure for VERIFY cannot be resent", async () => {
  await logins();
  const t = now;
  now += 1800000;
  await call("H06", member, undefined, "", "SESSION_REQUIRED");
  await login(member);
  const source = await call("H06", member);
  now += day - 1;
  await pool.query("update sessions set touched=$1 where uid=$2", [
    new Date(now),
    source.id,
  ]);
  await call("H06", member);
  now++;
  await call("H06", member, undefined, "", "SESSION_REQUIRED");
  await login(admin);
  delivery = false;
  const person = {
    email: "pending@studyroom.test",
    password: id(),
    terms: true,
    privacy: true,
  };
  await call("H01", null, person);
  const event = await one(
    "select event from mail where kind='VERIFY' order by due desc limit 1",
  );
  const token = sign("link:" + event.event);
  const created = now;
  await tick();
  for (const m of [1, 5, 30]) {
    now += m * 60000;
    await tick();
  }
  await login(admin);
  const failure = (await call("N01", admin)).items.find(
    (x) => x.kind === "VERIFY",
  );
  assert.equal(failure.resendable, false);
  await call("N02", admin, { rev: failure.rev }, failure.id, "NOT_RESENDABLE");
  now = created + day - 1;
  await call("H04", null, { token, purpose: "VERIFY" });
  now++;
  await call("H02", null, { token }, "", "LINK_INVALID");
  await tick();
  assert.equal(
    (
      await one(
        "select count(*)::int n from outcomes where result is not null and finished<=$1",
        [new Date(now - day)],
      )
    ).n,
    0,
  );
  assert.equal(
    (
      await one(
        "select count(*)::int n from outcomes where result is not null and finished>$1",
        [new Date(now - day)],
      )
    ).n,
    1,
  );
  now += 31 * day;
  await tick();
  assert.equal((await one("select count(*)::int n from outcomes")).n, 0);
  delivery = true;
});

test("Concurrent closure/booking and stop/cancellation, expiry, publication guard and end boundaries", async () => {
  now = Math.ceil(now / hour) * hour;
  await logins();
  const initial = (await call("W01", second)).balance;
  const location = "b10";
  const s = select(now + day, location);
  const quote = await call("R02", second, s);
  const impact = await call("X03", admin, { date: date(now + day) }, location);
  const [a, b] = await Promise.all([
    call("X04", admin, { previewId: impact.previewId }, location, "any"),
    call("R03", second, { quoteId: quote.quoteId }, "", "any"),
  ]);
  assert((a.id && b.code === "CLOSED") || (a.code === "STALE" && b.id));
  if (b.id) await call("R06", second, { rev: b.rev }, b.id);
  const r = await book(second, select(now + hour, location));
  const stop = await call(
    "X01",
    admin,
    { ...slot(now + hour), seatId: r.seatId, reason: "점검" },
    location,
  );
  const [x, y] = await Promise.all([
    call("R06", second, { rev: r.rev }, r.id, "any"),
    call("X02", admin, { previewId: stop.previewId }, location, "any"),
  ]);
  assert((x.id && y.code === "STALE") || (x.code === "STALE" && y.id));
  assert.equal((await call("M06", admin, undefined, r.id)).items.length, 1);
  assert.equal((await call("W01", second)).balance, initial);
  const r2 = await book(second, select(now, location, 2));
  await call("R06", second, { rev: r2.rev }, r2.id, "NOT_CANCELLABLE");
  const empty = await call(
    "X03",
    admin,
    { date: date(now + 2 * day) },
    location,
  );
  const o = await getOffice(location);
  await call(
    "G04",
    admin,
    publish(o, [], false),
    location,
    "EXISTING_BOOKINGS",
  );
  now += 900000;
  await call("X04", admin, { previewId: empty.previewId }, location, "STALE");
  now += 2700000;
  await logins();
  assert.equal(
    (await call("R05", second, undefined, r2.id)).status,
    "COMPLETED",
  );
  const full = await book(second, select(now, location, 2));
  const back = await call(
    "M05",
    admin,
    { rev: full.rev, amount: 5000, reason: "고장" },
    full.id,
  );
  assert.equal(back.remaining, 0);
  assert.equal(back.booking.status, "ENDED");
  assert.equal((await call("W01", second)).balance, initial - 5000);
});
test("Time boundary for sequential passes, scheduled first-use expiry, active pass alternatives and member access", async () => {
  const u = second;
  for (let i = 0; i < 2; i++) await call("W02", u, { amount: 100000 });
  const first = (await buy(u, "monthly-b1")).pass;
  const next = (await buy(u, "monthly-b4")).pass;
  const off = await call("R02", u, select(now + hour, "b4"));
  assert.equal(off.price.passId, null);
  const initial = await book(u, select(now, "b1"));
  assert.equal(initial.passId, first.id);
  await call(
    "M07",
    admin,
    { rev: initial.rev, reason: "좌석 고장", faultConfirmed: true },
    initial.id,
    "ALTERNATIVE_EXISTS",
  );
  const expires = nextMonth(now);
  now = expires - hour * 2;
  await logins();
  const inside = await call("R02", u, select(expires - hour / 2, "b1"));
  assert.equal(inside.price.passId, first.id);
  const at = await call("R02", u, select(expires, "b4"));
  assert.equal(at.price.passId, next.id);
  const booked = await call("R03", u, { quoteId: at.quoteId });
  assert.equal(booked.passId, next.id);
  now = expires - 60000;
  await logins();
  const preview = await call("P05", u, undefined, next.id);
  now = expires;
  await call(
    "P06",
    u,
    { previewId: preview.previewId, confirmedIndirectIds: [] },
    next.id,
    "NOT_CANCELLABLE",
  );
  assert.equal(
    (await call("P04", u, { status: "ACTIVE" })).items[0].id,
    next.id,
  );
});
test("Image encodings, exact file cap and session isolation", async () => {
  const other = { ...admin };
  await login(other);
  await call("H06", admin);
  await call("H07", other);
  await call("H06", admin);
  const privateBranch = await call("G02", admin, info);
  const images = [];
  for (const codec of ["jpeg", "webp"]) {
    const data = await sharp(png).toFormat(codec).toBuffer();
    const photo = await call("G03", admin, data, privateBranch.id, undefined, {
      type: "image/" + codec,
    });
    assert.equal(await media(photo, admin), 200);
    images.push(photo.id);
  }
  const linked = await call(
    "G04",
    admin,
    publish(privateBranch, images, false),
    privateBranch.id,
  );
  assert.equal(await media(linked.photos[0]), 404);
  assert.equal(await media(linked.photos[1], member), 404);
  assert.equal(await media(linked.photos[1], admin), 200);
  await call(
    "G04",
    admin,
    publish(linked, [...images, ...images, ...images], false),
    privateBranch.id,
    "INVALID_PHOTO",
  );
  await call("G03", admin, png, privateBranch.id, "INVALID_PHOTO", {
    type: "image/jpeg",
  });
  await call(
    "G04",
    admin,
    publish(linked, [images[0], images[0]], false),
    privateBranch.id,
    "INVALID_PHOTO",
  );
  const pending = await call("G03", admin, png, privateBranch.id);
  const who = (await call("H06", admin)).id;
  const rid = (
    await one("select request_id from photo_log where photo=$1", [pending.id])
  ).request_id;
  const file = (await one("select file from photos where id=$1", [pending.id]))
    .file;
  const report = execFileSync(
    process.execPath,
    ["scripts/photo-check.mjs", who, privateBranch.id, rid, file],
    { encoding: "utf8" },
  );
  assert.match(report, /처리 확인 중/);
  const original = ".local/" + name + "/original.png";
  writeFileSync(original, png);
  const ok = execFileSync(
    process.execPath,
    ["scripts/photo-check.mjs", who, privateBranch.id, rid, original],
    { encoding: "utf8" },
  );
  assert.match(ok, /same_bytes: true/);
  assert(!ok.includes(hash(png)));
});

test("Overnight spill, regular day off and exceptional closure boundaries", () => {
  const hours = {
    weekday: 6,
    mode: "HOURS",
    open: "10:00",
    close: "02:00",
    nextDay: true,
  };
  const week = Array.from({ length: 7 }, (_, i) =>
    i === 5
      ? hours
      : {
          weekday: i + 1,
          mode: "CLOSED",
          open: null,
          close: null,
          nextDay: false,
        },
  );
  const t = Date.parse("2027-01-31T00:00:00+09:00");
  const b = { week, closedDates: [] };
  assert(open(b, t, t + 2 * hour));
  assert(!open(b, t, t + 2 * hour + 1));
  checkSlot(b, t, t + hour, t, "query.start");
  assert.throws(() => checkSlot(b, t, t + hour, t + 1, "query.start"), {
    code: "OUTSIDE_WINDOW",
  });
  b.closedDates = [date(t)];
  assert(open(b, t - hour, t));
  assert(!open(b, t - hour, t + 1));
});
test("Production configuration rejects local HTTP exception, enforces Secure and CORS, closes on SIGTERM", async () => {
  const { spawn } = await import("node:child_process");
  const { once } = await import("node:events");
  const { createServer } = await import("node:net");
  const srv = createServer();
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  const port = srv.address().port;
  await new Promise((resolve) => srv.close(resolve));
  const env = { ...process.env, NODE_ENV: "production", PORT: String(port) };
  assert.throws(
    () =>
      execFileSync(process.execPath, ["dist/main.js"], { env, stdio: "pipe" }),
    (e) => e.stderr.toString().includes("HTTPS required"),
  );
  const trusted = "https://studyroom.test";
  const proc = spawn(process.execPath, ["dist/main.js"], {
    env: {
      ...env,
      PUBLIC_ORIGIN: trusted,
      FRONT_ORIGINS: trusted,
      LOCAL_HTTP: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = once(proc, "exit");
  try {
    const [line] = await Promise.race([once(proc.stdout, "data"), closed]);
    assert.equal(JSON.parse(line.toString()).event, "ready");
    const base = "http://127.0.0.1:" + port;
    for (const route of ["/health", "/ready", "/openapi.json"])
      assert.equal((await fetch(base + route)).status, 200);
    assert.equal(
      (await (await fetch(base + "/api/v1/branches/b1")).json()).reviewSummary
        .reviewCount,
      0,
    );
    const result = await fetch(base + "/api/v1/sessions", {
      method: "POST",
      headers: { Origin: trusted, "Content-Type": "application/json" },
      body: JSON.stringify(admin),
    });
    assert.equal(result.status, 200);
    assert(result.headers.get("set-cookie").includes("Secure"));
    assert.equal(result.headers.get("access-control-allow-origin"), trusted);
    const blocked = await fetch(base + "/api/v1/sessions", {
      method: "POST",
      headers: { Origin: origin },
    });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.headers.get("access-control-allow-origin"), null);
  } finally {
    proc.kill("SIGTERM");
    const [code, signal] = await closed;
    assert(code === 0 || signal === "SIGTERM");
  }
});

test("R07 owner, eligibility boundary, validation, races, replay, privacy and allocation isolation", async () => {
  now = Math.ceil((now + 365 * day) / hour) * hour;
  await logins();
  await call("W02", member, { amount: 100000 });
  const start = now + hour;
  const booked = await book(member, select(start, "b19"));
  const bookingId = booked.id;
  const b = await call("B02", null, undefined, "b19");
  const input = {
    rating: 5,
    keywords: b.reviewKeywords.slice(0, 3),
    body: "  읽던 책을 다 읽었어요! 🙂  ",
  };
  const status = async (expected) => {
    assert.equal(
      (await call("R05", member, undefined, bookingId)).reviewStatus,
      expected,
    );
    assert.equal(
      (await call("R04", member, { limit: 100 })).items.find(
        (x) => x.id === bookingId,
      ).reviewStatus,
      expected,
    );
  };
  await status("UNAVAILABLE");
  await call("R07", member, input, bookingId, "REVIEW_NOT_ELIGIBLE");
  now = start + hour - 1;
  await logins();
  await status("UNAVAILABLE");
  await call("R07", member, input, bookingId, "REVIEW_NOT_ELIGIBLE");
  now++;
  await status("AVAILABLE");
  await call("R07", member, input, "unknown", "NOT_FOUND");
  await call("R07", second, input, bookingId, "NOT_FOUND");
  await call("R07", member, input, bookingId, "FORBIDDEN", {
    headers: { Origin: "https://invalid.test" },
  });
  await call("R07", member, input, bookingId, "INVALID_INPUT", { key: null });
  for (const bad of [
    { rating: 0 },
    { rating: 6 },
    { rating: 1.7 },
    { rating: "5" },
    { keywords: null },
    { keywords: ["없는 항목"] },
    { keywords: [b.reviewKeywords[0], b.reviewKeywords[0]] },
    { keywords: b.reviewKeywords.slice(0, 4) },
    { keywords: undefined },
    { body: "  " },
    { body: "가".repeat(1001) },
    { body: null },
    { nickname: "사칭" },
    { createdAt: time(now) },
  ])
    await call(
      "R07",
      member,
      { ...input, ...bad },
      bookingId,
      "INVALID_REVIEW",
      { status: 422 },
    );
  // The reservation is valid but the result write fails. Neither row may survive.
  const faultKey = id();
  await pool.query(`create function reject_review_result() returns trigger language plpgsql as $$
  begin if new.result ? 'review' then raise exception 'test review rollback'; end if; return new; end $$;
  create trigger reject_review before insert on outcomes for each row execute function reject_review_result()`);
  try {
    await call("R07", member, input, bookingId, "INTERNAL_ERROR", {
      key: faultKey,
      status: 500,
    });
    await status("AVAILABLE");
    assert.deepEqual(
      (await call("B02", null, undefined, "b19")).reviewSummary,
      b.reviewSummary,
    );
  } finally {
    await pool.query(
      "drop trigger reject_review on outcomes; drop function reject_review_result()",
    );
  }
  const before = await call("B03", null, { limit: 3 }, "b19");
  const ledger = await call("W01", member);
  const keys = [faultKey, id()];
  const race = await Promise.all(
    keys.map((key) => call("R07", member, input, bookingId, "any", { key })),
  );
  assert.equal(
    race.filter((x) => x.code === "REVIEW_ALREADY_EXISTS").length,
    1,
  );
  const winner = race.findIndex((x) => x.review);
  const saved = race[winner],
    key = keys[winner];
  assert.deepEqual(Object.keys(saved.review).sort(), [
    "body",
    "createdAt",
    "id",
    "keywords",
    "nickname",
    "rating",
  ]);
  assert.equal(saved.review.body, input.body.trim());
  assert.equal(saved.review.createdAt, time(now));
  assert.equal(
    saved.reviewSummary.reviewCount,
    b.reviewSummary.reviewCount + 1,
  );
  assert.equal(
    saved.reviewSummary.ratingCounts["5"],
    b.reviewSummary.ratingCounts["5"] + 1,
  );
  assert.deepEqual(
    await call("R07", member, input, bookingId, undefined, { key }),
    saved,
  );
  await call("R07", member, { ...input, rating: 1 }, bookingId, "KEY_REUSED", {
    key,
  });
  await call("R07", member, input, bookingId, "REVIEW_ALREADY_EXISTS");
  await status("WRITTEN");
  assert.deepEqual(await call("W01", member), ledger);
  assert.equal(
    (
      await one("select count(*)::int n from reviews where booking=$1", [
        bookingId,
      ])
    ).n,
    1,
  );
  const after = await call("B02", null, undefined, "b19");
  assert.deepEqual(after.reviewSummary, saved.reviewSummary);
  assert.deepEqual(after.recentReviews[0], saved.review);
  assert.deepEqual(
    (await call("B01", null, { q: "수원" })).items[0].reviewSummary,
    saved.reviewSummary,
  );
  assert.deepEqual(
    (await call("B03", null, { cursor: before.nextCursor }, "b19")).items,
    (await call("B03", null, { limit: 30 }, "b19")).items.slice(4),
  );
  await pool.query(
    `update branches set data=jsonb_set(data,'{published}','false') where id='b19'`,
  );
  await status("UNAVAILABLE");
  await call("B02", null, undefined, "b19", "NOT_FOUND");
  await call("B03", null, {}, "b19", "NOT_FOUND");
  await call("R07", member, input, bookingId, "NOT_FOUND", { key });
  await call("R07", member, input, bookingId, "NOT_FOUND");
  assert.equal((await call("B01", null, { q: "수원" })).items.length, 0);
  assert.equal(success.size, 53);
  for (const state of ["CANCELLED", "ENDED"]) {
    const prior = await one(
      "select id from bookings where " +
        (state === "ENDED" ? "ended is not null" : "cancelled") +
        " and uid=$1 limit 1",
      [(await call("H06", second)).id],
    );
    assert(prior);
    const item = await call("R05", second, undefined, prior.id);
    assert.equal(item.status, state);
    assert.equal(item.reviewStatus, "UNAVAILABLE");
    await call(
      "R07",
      second,
      { ...input, keywords: [] },
      prior.id,
      "REVIEW_NOT_ELIGIBLE",
    );
  }
  const next = await book(member, select(now + hour, "b16"));
  now += 2 * hour;
  await login(member);
  const sameKey = id(),
    max = { rating: 1, keywords: [], body: "  " + "🙂".repeat(1000) + " " };
  const attempts = await Promise.all(
    [1, 2].map(() =>
      call("R07", member, max, next.id, "any", { key: sameKey }),
    ),
  );
  const result = await call("R07", member, max, next.id, undefined, {
    key: sameKey,
  });
  assert(attempts.some((x) => x.review));
  for (const x of attempts)
    if (x.code) assert.equal(x.code, "IN_PROGRESS");
    else assert.deepEqual(x, result);
  assert.equal([...result.review.body].length, 1000);
  now += day;
  await login(member);
  await call("R07", member, max, next.id, "KEY_EXPIRED", { key: sameKey });
  await call("R07", member, max, next.id, "REVIEW_ALREADY_EXISTS");
});

async function accountLink(email, kind) {
  const row = await one(
    "select event from mail m join accounts a on a.id=m.uid where a.email=$1 and m.kind=$2 order by due desc limit 1",
    [email, kind],
  );
  return sign("link:" + row.event);
}

test("QA A04 H01 and H09 count Unicode code points, preserving invalid reset links", async () => {
  for (const unit of ["a", "한", "🙂", "e\u0301"]) {
    for (const n of [7, 8, 64, 65]) {
      const email = id() + "@studyroom.test";
      const password =
        unit.repeat(Math.floor(n / [...unit].length)) +
        "x".repeat(n % [...unit].length);
      const valid = n === 8 || n === 64;
      const expected = valid ? undefined : "WEAK_PASSWORD";
      const body = { email, password, terms: true, privacy: true };
      const signup = await call("H01", null, body, "", expected, {
        status: valid ? 202 : 422,
      });
      const state = () =>
        one(
          `select password, verified, (select count(*)::int from links where uid=a.id) as links,
         (select count(*)::int from sessions where uid=a.id) as sessions
         from accounts a where email=$1`,
          [email],
        );
      if (!valid) {
        assert.equal(signup.fields[0].field, "body.password");
        assert.equal(await state(), undefined);
        await call("H01", null, { ...body, password: id() });
      }
      assert.equal((await state()).verified, false);
      await call("H02", null, { token: await accountLink(email, "VERIFY") });
      const user = { email, password, target: "MEMBER" };
      if (valid) await login(user);
      await call("H08", null, { email });
      const token = await accountLink(email, "RESET");
      const before = await state();
      assert.equal(before.links, 1);
      const reset = await call("H09", null, { token, password }, "", expected, {
        status: valid ? 204 : 422,
      });
      const after = await state();
      if (valid) {
        assert(after.password !== before.password);
        assert.equal(after.links, 0);
        assert.equal(before.sessions, 1);
        assert.equal(after.sessions, 0);
        await login(user);
      } else {
        assert.equal(reset.fields[0].field, "body.password");
        assert.deepEqual(after, before);
        await call("H04", null, { token, purpose: "RESET" });
      }
    }
  }
});

// Follow-up QA uses fresh identities and future dates, independent of prior bookings.
// Only the isolated seed's credential is reused. All session and point writes use HTTP.
const qaStart = Date.parse("2031-01-31T09:00:00+09:00");
async function qaMember(funds = 0) {
  const user = { ...member, email: id() + "@studyroom.test" };
  await pool.query(
    "insert into accounts(id,email,password,role,verified) select $1,$2,password,role,true from accounts where email=$3",
    [id(), user.email, member.email],
  );
  await login(user);
  user.uid = (await call("H06", user)).id;
  for (let left = funds; left > 0; left -= 100000)
    await call("W02", user, { amount: Math.min(100000, left) });
  return user;
}
const renew = (u) =>
  call("H05", u, { email: u.email, password: u.password, target: u.target });
const financialState = (u) =>
  one(
    `select balance::int, (select count(*)::int from ledger where uid=a.id) entries,
  (select count(*)::int from bookings where uid=a.id) reservations,
  (select count(*)::int from passes where uid=a.id) purchases,
  (select coalesce(sum(delta),0)::int from ledger where uid=a.id) net
  from accounts a where id=$1`,
    [u.uid],
  );
async function amounts(u, balance, entries, reservations = 0, purchases = 0) {
  assert.deepEqual(await financialState(u), {
    balance,
    entries,
    reservations,
    purchases,
    net: balance,
  });
  const wallet = await call("W01", u);
  assert.equal(wallet.balance, balance);
  assert.equal(wallet.items.length, entries);
  return wallet.items;
}
const availability = async (u, s) =>
  (await call("R01", u, { start: s.start, end: s.end }, s.branchId)).seats.find(
    (x) => x.id === s.seatId,
  ).availability;
async function outcome(u, op, path, key, status) {
  const row = await one("select status from outcomes where hash=$1", [
    hash(stable([u.uid, op, path, key])),
  ]);
  assert.equal(row?.status, status);
}

// Hold the domain lock until both requests are queued or a same-key retry is rejected.
// The lock is confined to the disposable test DB. Always release it before asserting.
async function overlapping(requests, sameKey = false) {
  const lock = await pool.connect();
  let pending;
  try {
    await lock.query("begin");
    await lock.query("select pg_advisory_xact_lock(85011)");
    let rejected = false;
    pending = Promise.all(
      requests.map(async (fn) => {
        const result = await fn();
        if (result.code === "IN_PROGRESS") rejected = true;
        return result;
      }),
    );
    let requestError;
    pending.catch((error) => {
      requestError = error;
    });
    const until = Date.now() + 5000;
    while (true) {
      const { n } = await one(
        "select count(*)::int n from pg_locks where database=(select oid from pg_database where datname=current_database()) and locktype='advisory' and objid=85011 and not granted",
      );
      if (requestError) throw requestError;
      if (sameKey ? n === 1 && rejected : n === 2) break;
      assert(Date.now() < until, "concurrent admission timed out");
    }
  } finally {
    await lock.query("rollback");
    lock.release();
  }
  return pending;
}

test("QA C10 C15 C07 independent members contend for one seat; stale quote after occupation or stop", async () => {
  now = qaStart + day;
  await login(admin);
  const users = [await qaMember(10000), await qaMember(10000)];
  assert(
    users[0].uid !== users[1].uid &&
      cookies.get(users[0]) !== cookies.get(users[1]),
  );
  const s = select();
  const quotes = await Promise.all(users.map((u) => call("R02", u, s)));
  const keys = [id(), id()];
  const results = await overlapping(
    users.map(
      (u, i) => () =>
        call("R03", u, { quoteId: quotes[i].quoteId }, "", "any", {
          key: keys[i],
        }),
    ),
  );
  const i = results.findIndex((r) => r.id);
  assert(i >= 0);
  const a = users[i],
    b = users[1 - i];
  assert.equal(results[1 - i].code, "SEAT_CONFLICT");
  for (const j of [0, 1])
    await outcome(users[j], "R03", {}, keys[j], j === i ? 201 : 409);
  const entries = await amounts(a, 5000, 2, 1);
  assert.equal(
    entries.filter(
      (e) =>
        e.kind === "BOOK" && e.bookingId === results[i].id && e.delta === -5000,
    ).length,
    1,
  );
  await amounts(b, 10000, 1);
  assert.equal(await availability(b, s), "TAKEN");
  assert.equal(await availability(b, select(now + 2 * hour)), "FREE");
  const later = select(now + 3 * hour);
  const held = await call("R02", b, later);
  await book(a, later);
  await call("R03", b, { quoteId: held.quoteId }, "", "SEAT_CONFLICT", {
    status: 409,
  });
  await amounts(a, 0, 3, 2);
  await amounts(b, 10000, 1);
  const stopped = select(now + 5 * hour);
  const q = await call("R02", b, stopped);
  const stop = await call(
    "X01",
    admin,
    { ...slot(now + 5 * hour), seatId: stopped.seatId, reason: "점검" },
    "b1",
  );
  assert.deepEqual(stop.cancelIds, []);
  await call("X02", admin, { previewId: stop.previewId }, "b1");
  await call("R03", b, { quoteId: q.quoteId }, "", "SEAT_STOPPED", {
    status: 409,
  });
  await amounts(b, 10000, 1);
  assert.equal(await availability(b, stopped), "STOPPED");
  assert.equal(await availability(b, stopped), "STOPPED");
  assert.equal(await availability(b, select(now + 6 * hour)), "FREE");
});

test("QA C14 separate quote expiry and start at -1ms, exact and +1ms", async () => {
  for (const expiry of [true, false])
    for (const offset of [-1, 0, 1]) {
      const start = qaStart + (expiry ? 4 : 7) * day + offset * day;
      now = start - (expiry ? hour : 600000);
      const u = await qaMember(10000);
      const q = await call("R02", u, select(start));
      assert.equal(q.expiresAt, time(now + 900000));
      now = (expiry ? Date.parse(q.expiresAt) : start) + offset;
      const error = expiry
        ? offset >= 0
          ? "STALE"
          : undefined
        : offset > 0
          ? "OUTSIDE_WINDOW"
          : undefined;
      const status = error === "STALE" ? 409 : error ? 422 : 201;
      const key = id();
      const result = await call("R03", u, { quoteId: q.quoteId }, "", error, {
        status,
        key,
      });
      await outcome(u, "R03", {}, key, status);
      assert.equal(
        !!(await one("select 1 from snapshots where id=$1", [q.quoteId])),
        !!error,
      );
      if (error) {
        await amounts(u, 10000, 1);
        assert.equal((await call("R04", u)).items.length, 0);
      } else {
        assert.equal(result.status, now === start ? "IN_USE" : "SCHEDULED");
        await amounts(u, 5000, 2, 1);
      }
    }
});

async function concurrentReplay(u, op, body, resource = "", key = id()) {
  const send = () => call(op, u, body, resource, "any", { key });
  const both = await overlapping([send, send], true);
  assert.equal(both.filter((x) => x.code === "IN_PROGRESS").length, 1);
  const saved = both.find((x) => !x.code);
  assert(saved);
  assert.deepEqual(await send(), saved);
  await outcome(
    u,
    op,
    resource ? { bookingId: resource } : {},
    key,
    op === "R06" ? 200 : 201,
  );
  return saved;
}

test("QA E02 E03 E06 E07 W02 P03 single posting, rollback, replay, changed body and fresh intent", async () => {
  now = qaStart + 9 * day;
  const u = await qaMember();
  const top = { amount: 10000 },
    purchase = { productId: "monthly-b1", expectedPrice: 150000 };
  assert.deepEqual(
    (await call("W01", u)).options,
    [10000, 30000, 50000, 100000],
  );
  const badKey = id();
  const invalid = () =>
    call("W02", u, { amount: 20000 }, "", "INVALID_AMOUNT", {
      key: badKey,
      status: 422,
    });
  assert.deepEqual(await invalid(), await invalid());
  const poorKey = id();
  const poor = () =>
    call("P03", u, purchase, "", "INSUFFICIENT_POINTS", {
      key: poorKey,
      status: 409,
    });
  const denied = await poor();
  assert.deepEqual(denied.shortage, {
    balance: 0,
    required: 150000,
    missing: 150000,
  });
  await amounts(u, 0, 0);
  const k = id();
  const first = await concurrentReplay(u, "W02", top, "", k);
  assert.equal(first.entry.delta, 10000);
  await call("W02", u, { amount: 30000 }, "", "KEY_REUSED", {
    key: k,
    status: 409,
  });
  assert.equal((await amounts(u, 10000, 1))[0].id, first.entry.id);
  const other = await call("W02", u, top);
  assert(other.entry.id !== first.entry.id);
  await amounts(u, 20000, 2);
  for (const amount of [30000, 50000, 100000, 100000])
    await call("W02", u, { amount });
  assert.deepEqual(await poor(), denied);
  await amounts(u, 300000, 6);
  const key = id();
  // Force an internal error after the pass insert and balance update in this DB only.
  await pool.query(
    "alter table ledger add constraint qa_reject_buy check(kind<>'BUY_PASS') not valid",
  );
  try {
    await call("P03", u, purchase, "", "INTERNAL_ERROR", { key, status: 500 });
  } finally {
    await pool.query("alter table ledger drop constraint qa_reject_buy");
  }
  await outcome(u, "P03", {}, key, undefined);
  await amounts(u, 300000, 6);
  const bought = await concurrentReplay(u, "P03", purchase, "", key);
  await call(
    "P03",
    u,
    { ...purchase, productId: "monthly-b4" },
    "",
    "KEY_REUSED",
    { key, status: 409 },
  );
  const entries = await amounts(u, 150000, 7, 0, 1);
  assert.equal(
    entries.filter(
      (e) =>
        e.id === bought.entry.id &&
        e.kind === "BUY_PASS" &&
        e.passId === bought.pass.id &&
        e.delta === -150000,
    ).length,
    1,
  );
  assert.deepEqual((await call("P04", u)).items, [bought.pass]);
  const next = await call("P03", u, purchase);
  assert(next.pass.id !== bought.pass.id && next.entry.id !== bought.entry.id);
  await amounts(u, 0, 8, 0, 2);
  assert.deepEqual(
    (await call("P04", u)).items.map((x) => x.position),
    [1, 2],
  );
  now += day - 1;
  await renew(u);
  assert.deepEqual(
    await call("P03", u, purchase, "", undefined, { key }),
    bought,
  );
  assert.deepEqual(await call("W02", u, top, "", undefined, { key: k }), first);
  now++;
  await call("W02", u, top, "", "KEY_EXPIRED", { key: k, status: 409 });
  await call("P03", u, purchase, "", "KEY_EXPIRED", { key, status: 409 });
  await amounts(u, 0, 8, 0, 2);
});

test("QA C16 D06 A07 G02 single debit and refund, ownership and logout", async () => {
  now = qaStart + 11 * day;
  const u = await qaMember(10000),
    v = await qaMember();
  const s = select();
  const q = await call("R02", u, s);
  const body = { quoteId: q.quoteId };
  const b = await concurrentReplay(u, "R03", body);
  await call("R03", u, body, "", "STALE", { status: 409 });
  const detail = await call("R05", u, undefined, b.id);
  assert.deepEqual(detail, { ...b, reviewStatus: "UNAVAILABLE" });
  assert.deepEqual((await call("R04", u, { tab: "OPEN" })).items, [detail]);
  const debit = (await amounts(u, 5000, 2, 1)).find(
    (e) => e.bookingId === b.id,
  );
  assert.equal(debit.delta, -5000);
  await call("R05", null, undefined, b.id, "SESSION_REQUIRED", { status: 401 });
  await call("M02", v, undefined, b.id, "FORBIDDEN", { status: 403 });
  await call("S03", v, { memberId: u.uid }, "", "FORBIDDEN", { status: 403 });
  for (const resource of [b.id, id()]) {
    await call("R05", v, undefined, resource, "NOT_FOUND", { status: 404 });
    await call("R06", v, { rev: b.rev }, resource, "NOT_FOUND", {
      status: 404,
    });
  }
  await call("W01", v, { memberId: u.uid }, "", "INVALID_INPUT", {
    status: 400,
  });
  assert.deepEqual(await amounts(v, 0, 0), []);
  assert.equal((await call("R04", v)).items.length, 0);
  assert.equal(await availability(v, s), "TAKEN");
  const cancelled = await concurrentReplay(u, "R06", { rev: b.rev }, b.id);
  assert.equal(cancelled.refunded, 5000);
  await call("R06", u, { rev: b.rev }, b.id, "STALE", { status: 409 });
  assert.equal((await call("R05", u, undefined, b.id)).status, "CANCELLED");
  assert.equal((await call("R04", u, { tab: "HISTORY" })).items[0].id, b.id);
  const rows = await amounts(u, 10000, 3, 1);
  assert.equal(
    rows.filter(
      (e) =>
        e.kind === "BOOK_RETURN" && e.delta === 5000 && e.bookingId === b.id,
    ).length,
    1,
  );
  assert.equal(await availability(v, s), "FREE");
  await call("H07", u);
  assert.equal(
    (await one("select count(*)::int n from sessions where uid=$1", [u.uid])).n,
    0,
  );
  // Deliberately retain the old cookie in the test harness.
  for (const op of ["H06", "W01", "R04", "R05"])
    await call(op, u, undefined, b.id, "SESSION_REQUIRED", { status: 401 });
  assert.equal((await call("H06", v)).id, v.uid);
});

test("QA D05 R06 at -1ms, exact and +1ms", async () => {
  for (const offset of [-1, 0, 1]) {
    now = qaStart + (13 + offset) * day;
    const u = await qaMember(10000);
    const s = select(now + hour / 2);
    const b = await book(u, s);
    now = Date.parse(b.start) + offset;
    if (offset >= 0) await renew(u);
    const view = await call("R05", u, undefined, b.id);
    assert.equal(view.cancellable, offset < 0);
    assert.equal(view.status, offset < 0 ? "SCHEDULED" : "IN_USE");
    await call(
      "R06",
      u,
      { rev: b.rev },
      b.id,
      offset < 0 ? undefined : "NOT_CANCELLABLE",
      { status: offset < 0 ? 200 : 409 },
    );
    assert.deepEqual(
      await one("select cancelled,refunded::int from bookings where id=$1", [
        b.id,
      ]),
      { cancelled: offset < 0, refunded: offset < 0 ? 5000 : 0 },
    );
    await amounts(u, offset < 0 ? 10000 : 5000, offset < 0 ? 3 : 2, 1);
  }
});

test("QA A02 A04 unknown login, duplicate sign-up, consent fields and versions", async () => {
  now = qaStart + 15 * day;
  const email = id() + "@studyroom.test",
    password = id(),
    target = "MEMBER";
  const person = { email, password, target };
  for (const body of [
    { ...person, email: "bad" },
    { ...person, password: "" },
    { ...person, email: "" },
  ])
    await call("H05", null, body, "", "INVALID_INPUT", { status: 400 });
  const unknown = await call("H05", null, person, "", "BAD_CREDENTIALS", {
    status: 401,
  });
  const signup = { email, password, privacy: true, terms: true };
  await call("H01", null, { ...signup, email: "bad" }, "", "INVALID_INPUT", {
    status: 400,
  });
  for (const key of ["terms", "privacy"]) {
    await call(
      "H01",
      null,
      { ...signup, [key]: undefined },
      "",
      "INVALID_INPUT",
      { status: 400 },
    );
    const result = await call(
      "H01",
      null,
      { ...signup, [key]: false },
      "",
      "CONSENT_REQUIRED",
      { status: 422 },
    );
    assert.equal(result.fields[0].field, "body." + key);
  }
  const get = () =>
    one("select id,consent,verified,password from accounts where email=$1", [
      email,
    ]);
  assert.equal(await get(), undefined);
  const created = await call("H01", null, signup);
  await call("H02", null, { token: await accountLink(email, "VERIFY") });
  const account = await get();
  for (const field of ["terms", "privacy"])
    assert.deepEqual(account.consent[field], { version: "1", at: time(now) });
  assert.deepEqual(
    await call("H01", null, { ...signup, password: id() }),
    created,
  );
  assert.deepEqual(await get(), account);
  const wrong = await call(
    "H05",
    null,
    { ...person, password: id() },
    "",
    "BAD_CREDENTIALS",
    { status: 401 },
  );
  assert.equal(unknown.message, wrong.message);
  assert.equal((await login(person)).account.id, account.id);
});

test("QA C13 E08 E09 shortage and ordered branch passes at actual start and month-end", async () => {
  now = qaStart;
  const u = await qaMember();
  const start = now + hour,
    end = Date.parse("2031-02-28T10:00:00+09:00");
  const q = await call("R02", u, select(start));
  assert.deepEqual(q.price, {
    normal: 5000,
    due: 5000,
    passId: null,
    passProduct: null,
    balance: 0,
    missing: 5000,
  });
  const refusal = await call(
    "R03",
    u,
    { quoteId: q.quoteId },
    "",
    "INSUFFICIENT_POINTS",
    { status: 409 },
  );
  assert.deepEqual(refusal.shortage, {
    balance: 0,
    missing: 5000,
    required: 5000,
  });
  await amounts(u, 0, 0);
  for (let i = 0; i < 3; i++) await call("W02", u, { amount: 100000 });
  const first = (await buy(u, "monthly-b1")).pass,
    next = (await buy(u, "monthly-b4")).pass;
  const price = async (t, branchId, passId) => {
    const { price } = await call("R02", u, select(t, branchId));
    assert.equal(price.passId, passId);
    assert.equal(price.normal, 5000);
    assert.equal(price.due, passId ? 0 : 5000);
    assert.equal(price.missing, price.due);
  };
  await price(start, "b4", null);
  await price(start, "b1", first.id);
  const b = await book(u, select(start));
  assert.equal(b.charged, 0);
  assert.equal(b.passId, first.id);
  const read = async () =>
    (await call("P04", u)).items.find((p) => p.id === first.id);
  now = start - 1;
  await renew(u);
  const waiting = await read();
  assert.equal(waiting.status, "WAITING");
  assert.equal(waiting.expectedStart, time(start));
  assert.equal(waiting.startsAt, null);
  assert.equal(waiting.expiresAt, null);
  now = start;
  const active = await read();
  assert.equal(active.status, "ACTIVE");
  assert.equal(active.startsAt, time(start));
  assert.equal(active.expiresAt, time(end));
  await call("P05", u, undefined, first.id, "NOT_CANCELLABLE", { status: 409 });
  now = end - hour;
  await renew(u);
  await price(end - hour / 2, "b1", first.id);
  await price(end, "b1", null);
  await price(end, "b4", next.id);
  const linked = await book(u, select(end, "b4"));
  assert.equal(linked.passId, next.id);
  now = end - 1;
  await renew(u);
  assert.equal((await read()).status, "ACTIVE");
  const preview = await call("P05", u, undefined, next.id);
  now = end;
  await call(
    "P06",
    u,
    { previewId: preview.previewId, confirmedIndirectIds: [] },
    next.id,
    "NOT_CANCELLABLE",
    { status: 409 },
  );
  assert.equal((await read()).status, "EXPIRED");
  assert.equal((await read()).position, null);
  const [current] = (await call("P04", u, { status: "ACTIVE" })).items;
  assert.equal(current.id, next.id);
  assert.equal(current.position, 1);
  assert.equal(current.startsAt, time(end));
  await amounts(u, 0, 5, 2, 2);
});

test("QA E10 E11 P05 P06 expiration, changed impact, waiting purchases with and without bookings", async () => {
  now = qaStart + 16 * day;
  const u = await qaMember(300000);
  const first = (await buy(u, "monthly-b1")).pass,
    next = (await buy(u, "monthly-b4")).pass;
  const preview = (p) => call("P05", u, undefined, p.id);
  const confirm = (p, x, error) =>
    call(
      "P06",
      u,
      { previewId: x.previewId, confirmedIndirectIds: [] },
      p.id,
      error,
      { status: error ? 409 : 200 },
    );
  const initial = await preview(first);
  assert.equal(initial.expiresAt, time(now + 900000));
  assert.deepEqual(initial.cancelIds, []);
  assert.deepEqual(initial.remainingOrder, [next.id]);
  const s = select(),
    b = await book(u, s);
  await confirm(first, initial, "STALE");
  const expired = await preview(first);
  now += 900000;
  await confirm(first, expired, "STALE");
  await amounts(u, 0, 5, 1, 2);
  assert.equal(await availability(u, s), "TAKEN");
  const fresh = await preview(first);
  assert.equal(fresh.refund, 150000);
  assert.deepEqual(fresh.cancelIds, [b.id]);
  const done = await confirm(first, fresh);
  assert.deepEqual(done.cancelledIds, [b.id]);
  assert.deepEqual(done.remainingOrder, [next.id]);
  assert.equal((await call("R05", u, undefined, b.id)).cause, "PASS_CANCEL");
  assert.equal(await availability(u, s), "FREE");
  assert.equal((await call("P04", u)).items[0].position, 1);
  await amounts(u, 150000, 6, 1, 2);
  const empty = await preview(next);
  assert.deepEqual(empty.remainingOrder, []);
  assert.deepEqual((await confirm(next, empty)).cancelledIds, []);
  const entries = await amounts(u, 300000, 7, 1, 2);
  assert.equal(
    entries.filter((e) => e.kind === "PASS_RETURN" && e.delta === 150000)
      .length,
    2,
  );
  assert.equal((await call("P04", u, { status: "CANCELLED" })).items.length, 2);
});

test("QA F04 F05 stop and closure impacts, mixed payments, notices and reopening at end", async () => {
  for (const closure of [false, true]) {
    now = qaStart + (closure ? 21 : 18) * day;
    await login(admin);
    const payer = await qaMember(10000),
      holder = await qaMember(200000);
    const pass = (await buy(holder)).pass;
    const start = now + day;
    const s = select(start),
      t = select(start + hour);
    const a = await book(payer, s),
      b = await book(holder, t);
    const office = await getOffice("b1");
    const data = closure
      ? { date: date(start) }
      : { ...slot(start, 2 * hour), seatId: s.seatId, reason: "점검" };
    const impact = await call(closure ? "X03" : "X01", admin, data, "b1");
    assert(impact.allowed);
    assert.deepEqual(impact.pointIds, [a.id]);
    assert.deepEqual(impact.passIds, [b.id]);
    assert.equal(impact.refund, 5000);
    assert.equal((await getOffice("b1")).rev, office.rev);
    assert.equal(await availability(payer, s), "TAKEN");
    await amounts(payer, 5000, 2, 1);
    const result = await call(
      closure ? "X04" : "X02",
      admin,
      { previewId: impact.previewId },
      "b1",
    );
    assert.deepEqual(result.cancelledIds, [a.id, b.id]);
    assert.equal(result.refunded, 5000);
    assert.equal(result.mailCount, 2);
    const updated = await getOffice("b1");
    if (closure) assert(updated.closedDates.includes(data.date));
    else
      assert(
        updated.stops.some((x) => x.id === result.id && x.seatId === s.seatId),
      );
    for (const [u, item, refund] of [
      [payer, a, 5000],
      [holder, b, 0],
    ]) {
      const view = await call("R05", u, undefined, item.id);
      assert.equal(view.cause, closure ? "CLOSURE" : "STOP");
      assert.equal(view.status, "CANCELLED");
      assert.equal(view.refunded, refund);
      assert.equal(
        (
          await one(
            "select count(*)::int n from mail where kind='BOOKING' and state='PENDING' and uid=$1 and payload->>'bookingId'=$2",
            [u.uid, item.id],
          )
        ).n,
        1,
      );
    }
    assert.equal(
      (await amounts(payer, 10000, 3, 1)).filter(
        (e) => e.kind === "BOOK_RETURN" && e.delta === 5000,
      ).length,
      1,
    );
    await amounts(holder, 0, 3, 1, 1);
    const [waiting] = (await call("P04", holder)).items;
    assert.equal(waiting.id, pass.id);
    assert.equal(waiting.status, "WAITING");
    assert.equal(waiting.expectedStart, null);
    await call("R02", payer, s, "", closure ? "CLOSED" : "SEAT_STOPPED", {
      status: 409,
    });
    if (closure) {
      const midnight = Date.parse(data.date + "T00:00:00+09:00");
      assert.equal(await availability(payer, select(midnight - hour)), "FREE");
      await call("R01", payer, slot(midnight), "b1", "CLOSED", { status: 409 });
      await call("R01", payer, slot(midnight + day - hour), "b1", "CLOSED", {
        status: 409,
      });
      assert.equal(await availability(payer, select(midnight + day)), "FREE");
    } else {
      assert.equal(await availability(payer, s), "STOPPED");
      assert.equal(await availability(payer, select(start + 2 * hour)), "FREE");
    }
  }
});

test("QA C16 D06 E03 E07 discard committed HTTP bodies and recover by original key", async () => {
  now = qaStart + 24 * day;
  const u = await qaMember(100000);
  async function recover(opId, body, resource = "") {
    const op = ops.find((x) => x.id === opId);
    const key = id();
    const first = await fetch(url + op.path.replace("{bookingId}", resource), {
      method: op.method,
      headers: {
        Origin: origin,
        Cookie: cookies.get(u),
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: JSON.stringify(body),
    });
    assert.equal(first.status, op.status);
    await first.body.cancel();
    const stored = await one("select result from outcomes where rid=$1", [
      first.headers.get("x-request-id"),
    ]);
    const recovered = await call(opId, u, body, resource, undefined, { key });
    assert.deepEqual(recovered, stored.result);
    return recovered;
  }
  await recover("W02", { amount: 50000 });
  await amounts(u, 150000, 2);
  const { quoteId } = await call("R02", u, select());
  const b = await recover("R03", { quoteId });
  await amounts(u, 145000, 3, 1);
  await recover("R06", { rev: b.rev }, b.id);
  await amounts(u, 150000, 4, 1);
  await recover("P03", { productId: "monthly-b1", expectedPrice: 150000 });
  await amounts(u, 0, 5, 1, 1);
});

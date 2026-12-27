// Simulate the installed business functions on private arrays. No pg client,
// HTTP engine, session, mail queue, or shared database is reachable from here.
import assert from "node:assert/strict";
import {
  Context,
  date,
  day,
  epoch,
  hour,
  id,
  midnight,
  nextMonth,
  time,
} from "../dist/common.js";
import { checkSlot, overlaps, stopped } from "../dist/branches.js";
import { bookings, state } from "../dist/bookings.js";
import { purchases } from "../dist/purchases.js";
import { wallet, options } from "../dist/ledger.js";
import { passes } from "../dist/allocation.js";
import { inputs, ops, validateResult } from "../dist/contract.js";

const minute = 60000;
export const emails = Array.from(
  { length: 20 },
  (_, i) => `demo137-${String(i + 1).padStart(2, "0")}@studyroom.test`,
);
// Each member's first visit is to b<member number>. Times in Seoul.
// Additional visit: [day offset, local hour, duration, optional branch number].
const scenarios = [
  {
    funds: [30],
    visits: [
      [0, 9, 1.5],
      [1, 16, 2],
    ],
    cancel: [2, 13, 1.5],
  },
  { funds: [50], visits: [[0, 10.5, 1.5]], cancel: [1, 11, 3] },
  {
    funds: [30],
    visits: [
      [0, 11.5, 2],
      [2, 14.5, 2.5],
    ],
  },
  { funds: [100], visits: [[0, 14, 3]], cancel: [3, 8.5, 1] },
  {
    funds: [50],
    visits: [
      [0, 12.5, 1],
      [4, 18, 3.5],
    ],
  },
  {
    funds: [30],
    visits: [
      [0, 15, 2.5],
      [3, 20, 2],
    ],
    cancel: [2, 12, 2],
  },
  {
    funds: [50, 30],
    visits: [
      [0, 8.5, 3],
      [0, 13, 3],
      [0, 18.5, 4.5],
      [1, 9.5, 4],
    ],
  },
  {
    funds: [50, 50],
    visits: [
      [0, 9, 3],
      [0, 14, 4],
      [1, 14, 5],
    ],
    cancel: [4, 12.5, 3],
  },
  {
    funds: [100, 30],
    visits: [
      [0, 10, 3.5],
      [0, 15, 3],
      [2, 12, 5.5],
    ],
    cancel: [1, 17, 4],
  },
  {
    funds: [100, 50],
    visits: [
      [0, 8.5, 4.5],
      [0, 14, 4],
      [6, 9, 6],
    ],
    cancel: [2, 9, 5],
  },
  {
    funds: [100, 100],
    visits: [
      [0, 10, 2],
      [0, 15, 2],
    ],
  },
  {
    funds: [100, 100],
    visits: [
      [0, 12, 3],
      [3, 11.5, 3.5],
    ],
  },
  { funds: [100, 100], visits: [[0, 9, 2]] },
  {
    funds: [100, 100],
    visits: [
      [0, 10, 2],
      [2, 19, 2],
    ],
    latePass: true,
  },
  {
    funds: [100, 100, 10],
    visits: [
      [0, 10, 2.5],
      [0, 19, 4.5, 13],
    ],
  },
  {
    funds: [100, 100, 30],
    visits: [
      [0, 10, 2],
      [0, 15, 2.5, 17],
    ],
  },
  {
    funds: [100, 100, 50],
    visits: [
      [0, 11, 2],
      [5, 13, 4, 18],
    ],
    latePass: true,
  },
  {
    funds: [100, 100, 100],
    visits: [
      [0, 12, 2.5],
      [1, 15.5, 3, 1],
    ],
    latePass: true,
  },
  { funds: [10], visits: [[0, 10, 2]] },
  { funds: [10], visits: [[0, 11, 1.5]], cancel: [1, 10, 1] },
];

function configAt(branch, at) {
  const v = branch.versions.findLast((v) => +v.since <= at);
  assert(
    +branch.created < at && v?.config.published,
    "branch not yet available",
  );
  return v.config;
}

// The adapter implements only statements used by W02/P03/R02/R03/R06.
// Unexpected statements (including mail or pass reassignment) fail closed.
class Rehearsal extends Context {
  constructor(user, locations, existing, plan) {
    super(null, epoch(user.created), "", id(), user);
    Object.assign(this, { locations, existing, plan });
  }
  async run(task, at, body, path = {}) {
    assert(at > this.now, "nonchronological action");
    Object.assign(this, { task, now: at, body, path });
    const op = ops.find((o) => o.id === task);
    inputs(op, {}, body, path);
    const fn = {
      W02: wallet,
      P03: purchases,
      R02: bookings,
      R03: bookings,
      R06: bookings,
    }[task];
    const result = await fn(this);
    validateResult(op, result);
    return result;
  }
  async save(task, target, payload) {
    const key = id(),
      expiresAt = time(this.now + 15 * minute);
    this.quote = { task, target, key, expiresAt, payload };
    return { key, expiresAt };
  }
  async consume(task, target, key) {
    const q = this.quote;
    assert(
      q.task === task &&
        q.target === target &&
        q.key === key &&
        epoch(q.expiresAt) > this.now,
    );
    this.quote = null;
    return q.payload;
  }
  async rows(sql, args) {
    const { locations, existing, user, plan } = this;
    const [a, b, c] = args;
    const mine = (row) => row.uid === this.uid;
    const copy = (rows) => rows.map((r) => ({ data: structuredClone(r.data) }));
    if (sql.startsWith("select data from branches where id="))
      return [{ data: configAt(locations.get(a), this.now) }];
    if (sql.startsWith("select data from branches where (data->>'published')"))
      return [...locations.values()].map((l) => ({
        data: configAt(l, this.now),
      }));
    if (sql.startsWith("select id,seat,branch,uid from bookings")) {
      // Include even previously cancelled slots for conservative historical checks.
      return [...existing, ...plan.bookings].filter(
        (r) =>
          (r.branch === c || mine(r)) && overlaps(+a, +b, +r.starts, +r.ends),
      );
    }
    if (sql.startsWith("select data from passes where uid="))
      return copy(plan.passes.filter(mine));
    if (sql.startsWith("select data from bookings where uid=$1 and starts>"))
      return copy(
        plan.bookings.filter(
          (r) => mine(r) && r.pass && !r.cancelled && +r.starts > +b,
        ),
      );
    if (sql.startsWith("select data from bookings where uid=$1 and id="))
      return copy(plan.bookings.filter((r) => mine(r) && r.id === b));
    if (sql.startsWith("select balance from accounts"))
      return [{ balance: user.balance }];
    if (sql.startsWith("update accounts set balance=")) {
      assert(a === this.uid && user.balance + b >= 0);
      user.balance += b;
      return [{ balance: user.balance }];
    }
    if (sql.startsWith("insert into ledger ")) {
      const [id, uid, booking, pass, kind, delta, balance, at_time, branch] =
        args;
      plan.ledger.push({
        id,
        uid,
        booking,
        pass,
        kind,
        delta,
        balance,
        at_time,
        branch,
      });
    } else if (sql.startsWith("insert into passes(")) {
      plan.passes.push({ id: a, uid: b, data: c });
    } else if (sql.startsWith("update passes set data=")) {
      plan.passes.find((r) => mine(r) && r.id === b).data = a;
    } else if (sql.startsWith("insert into bookings ")) {
      const [id, uid, branch, seat, start, end, pass, charged, data] = args;
      plan.bookings.push({
        id,
        uid,
        branch,
        seat,
        starts: new Date(start),
        ends: new Date(end),
        occupied_from: new Date(start),
        cancelled: false,
        ended: null,
        pass,
        charged,
        refunded: 0,
        data,
      });
    } else if (sql.startsWith("update bookings set data=")) {
      const [data, seat, from, cancelled, ended, refunded, id] = args;
      Object.assign(
        plan.bookings.find((r) => mine(r) && r.id === id),
        {
          data,
          seat,
          occupied_from: new Date(from),
          cancelled,
          ended,
          refunded,
        },
      );
    } else throw Error("unexpected simulation statement");
    return [];
  }
}

export async function generate(now, locations, existing) {
  const plan = { accounts: [], passes: [], bookings: [], ledger: [] };
  const base = midnight(date(now));
  for (const [i, s] of scenarios.entries()) {
    const n = i + 1;
    const created = time(
      base + 7 * hour + (5 + ((i * 13) % 36)) * minute + ((i * 23) % 60) * 1000,
    );
    const consent = {
      terms: { version: "1", at: created },
      privacy: { version: "1", at: created },
    };
    const user = {
      id: id(),
      email: emails[i],
      role: "MEMBER",
      verified: true,
      balance: 0,
      consent,
      created: new Date(created),
    };
    plan.accounts.push(user);
    const c = new Rehearsal(user, locations, existing, plan);
    for (const amount of s.funds)
      await c.run("W02", c.now + (3 + (i % 5)) * minute, {
        amount: amount * 1000,
      });
    const buy = async (at) =>
      c.run("P03", at, {
        productId: n <= 14 ? "monthly-b" + n : "all",
        expectedPrice: n <= 14 ? 150000 : 200000,
      });
    if (n >= 11 && n <= 18 && !s.latePass) await buy(c.now + 5 * minute);
    async function reserve([offset, h, duration, number = n], at, k) {
      const branchId = "b" + number,
        start = base + offset * day + h * hour;
      const seats = configAt(locations.get(branchId), at).seats;
      const seatId = seats[(i * 5 + k * 3 + 2) % seats.length].id;
      const q = await c.run("R02", at - 45 * 1000, {
        branchId,
        seatId,
        start: time(start),
        end: time(start + duration * hour),
      });
      return c.run("R03", at, { quoteId: q.quoteId });
    }
    if (s.cancel) {
      const r = await reserve(s.cancel, c.now + 4 * minute, 5);
      await c.run(
        "R06",
        c.now + (9 + i * 2) * minute,
        { rev: r.rev },
        { bookingId: r.id },
      );
    }
    for (const [k, v] of s.visits.entries()) {
      if (k === 1 && s.latePass)
        await buy(base + (15 + (i % 3)) * hour + 7 * minute);
      const at = v[0]
        ? base + 18 * hour + (10 + i * 2) * minute
        : Math.max(
            c.now + 3 * minute,
            base + v[1] * hour - (16 + ((i * 17 + k * 7) % 68)) * minute,
          );
      await reserve(v, at, k);
    }
    // Materialize the same first-use boundary as the app's read model.
    c.now = now;
    for (const p of await passes(c))
      plan.passes.find((row) => row.id === p.id).data = p;
  }
  plan.passes.sort((a, b) =>
    a.data.purchasedAt.localeCompare(b.data.purchasedAt),
  );
  plan.ledger.sort((a, b) => a.at_time - b.at_time);
  return plan;
}

export function countBy(rows, key) {
  return Object.fromEntries(
    Object.entries(Object.groupBy(rows, key)).map(([k, v]) => [k, v.length]),
  );
}
export function validate(plan, now, locations, existing) {
  const { accounts, passes, bookings, ledger } = plan;
  assert.deepEqual(accounts.map((a) => a.email).sort(), emails);
  assert.deepEqual(
    [passes.length, bookings.length, ledger.length],
    [8, 48, 88],
  );
  assert.deepEqual(
    countBy(bookings, (r) => state(r.data, now)),
    { COMPLETED: 26, IN_USE: 2, SCHEDULED: 12, CANCELLED: 8 },
  );
  assert.deepEqual(
    countBy(ledger, (r) => r.kind),
    { TOPUP: 36, BOOK: 36, BOOK_RETURN: 8, BUY_PASS: 8 },
  );
  assert.deepEqual(
    countBy(passes, (p) => p.data.product.scope),
    { ALL: 4, BRANCH: 4 },
  );
  assert.deepEqual(
    countBy(passes, (p) => p.data.status),
    { ACTIVE: 5, WAITING: 3 },
  );
  assert.equal(
    new Set(bookings.filter((b) => !b.cancelled).map((b) => b.branch)).size,
    20,
  );
  assert.equal(bookings.filter((b) => b.pass).length, 12);
  assert.equal(accounts.filter((a) => a.balance < 5000).length, 2);
  const seen = [...existing];
  for (const u of accounts) {
    assert(
      u.consent.terms.version === "1" && u.consent.privacy.version === "1",
    );
    assert(
      u.verified &&
        u.role === "MEMBER" &&
        u.consent.terms.at === time(+u.created) &&
        u.consent.privacy.at === time(+u.created),
    );
    const mine = (r) => r.uid === u.id;
    const rows = bookings.filter(mine),
      ps = passes.filter(mine),
      entries = ledger.filter(mine).sort((a, b) => a.at_time - b.at_time);
    assert(
      rows.some((r) => state(r.data, now) === "COMPLETED") && ps.length <= 1,
    );
    let balance = 0,
      last = +u.created;
    for (const e of entries) {
      assert(+e.at_time > last && +e.at_time <= now);
      balance += e.delta;
      assert(
        Number.isSafeInteger(balance) && balance >= 0 && balance === e.balance,
      );
      last = +e.at_time;
      if (e.kind === "TOPUP")
        assert(options.includes(e.delta) && !e.pass && !e.booking && !e.branch);
    }
    assert.equal(balance, u.balance);
    const expected = entries.filter((e) => e.kind !== "TOPUP");
    function match(kind, at, delta, branch, booking = null, pass = null) {
      const index = expected.findIndex(
        (e) =>
          e.kind === kind &&
          +e.at_time === epoch(at) &&
          e.delta === delta &&
          e.branch === branch &&
          e.booking === booking &&
          e.pass === pass,
      );
      assert(index >= 0, "missing ledger link");
      expected.splice(index, 1);
    }
    for (const { id, data: p } of ps) {
      const linked = rows
        .filter((r) => r.pass === id)
        .sort((a, b) => a.starts - b.starts);
      assert(
        id === p.id && linked.length && p.position === 1 && !p.cancelledAt,
      );
      const { price, branchId, scope } = p.product;
      if (scope === "BRANCH")
        assert(
          configAt(locations.get(branchId), epoch(p.purchasedAt)).name ===
            p.product.branchName,
        );
      assert.equal(price, scope === "BRANCH" ? 150000 : 200000);
      match("BUY_PASS", p.purchasedAt, -price, branchId, null, id);
      const active = +linked[0].starts <= now;
      assert.equal(active ? p.startsAt : p.expectedStart, linked[0].data.start);
      assert.equal(p.status, active ? "ACTIVE" : "WAITING");
      assert.equal(p.cancellable, !active);
      assert.equal(
        p.expiresAt,
        active ? time(nextMonth(epoch(p.startsAt))) : null,
      );
      assert.equal(active ? p.expectedStart : p.startsAt, null);
    }
    for (const row of rows) {
      const { data: b, starts, ends, seat, branch } = row;
      const created = b.history.at(-1),
        at = epoch(created.at),
        start = +starts,
        end = +ends;
      assert(
        created.type === "CREATE" &&
          created.actorId === u.id &&
          at > +u.created &&
          at <= now &&
          at < start,
      );
      assert(
        b.id === row.id &&
          b.memberId === u.id &&
          b.branchId === branch &&
          b.seatId === seat &&
          b.passId === row.pass,
      );
      assert(
        start === epoch(b.start) &&
          end === epoch(b.end) &&
          start === +row.occupied_from &&
          b.occupiedFrom === b.start &&
          !row.ended &&
          !b.endedAt,
      );
      assert(
        b.changedAt === b.history[0].at &&
          row.charged === b.charged &&
          row.refunded === b.refunded,
      );
      const location = locations.get(branch);
      for (const t of [
        at - 45000,
        at,
        start,
        ...location.versions
          .map((v) => +v.since)
          .filter((t) => at < t && t < end),
      ]) {
        const config = configAt(location, t);
        assert(
          config.name === b.branchName &&
            config.seats.some((s) => s.id === seat && s.label === b.seatLabel),
        );
        checkSlot(config, start, end, t < at ? t : at, "start");
        assert(!stopped(config, seat, start, end));
      }
      assert(
        !seen.some(
          (r) =>
            (mine(r) || (r.branch === branch && r.seat === seat)) &&
            overlaps(start, end, +r.starts, +r.ends),
        ),
        "overlap",
      );
      seen.push(row);
      const p = ps[0]?.data;
      const eligible =
        p &&
        epoch(p.purchasedAt) < at &&
        (!p.product.branchId || p.product.branchId === branch);
      assert.equal(b.passId, eligible ? p.id : null);
      if (eligible)
        assert(
          !row.cancelled &&
            b.charged === 0 &&
            (!p.expiresAt || start < epoch(p.expiresAt)),
        );
      else {
        const halves = (end - start) / (hour / 2);
        assert.equal(
          b.charged,
          Math.floor(halves / 2) * 5000 + (halves % 2) * 3000,
        );
        match("BOOK", created.at, -b.charged, branch, b.id);
      }
      if (row.cancelled) {
        const [cancel] = b.history,
          [refund] = b.returns;
        assert(
          b.cause === "USER" &&
            b.history.length === 2 &&
            cancel.type === "CANCEL" &&
            cancel.actorId === u.id,
        );
        assert(
          at < epoch(cancel.at) &&
            epoch(cancel.at) < start &&
            epoch(cancel.at) <= now,
        );
        assert(
          b.returns.length === 1 &&
            refund.at === cancel.at &&
            refund.manual === false &&
            refund.operatorId === null &&
            refund.operatorName === null &&
            refund.reason === null,
        );
        assert(refund.amount === b.charged && b.refunded === b.charged);
        match("BOOK_RETURN", cancel.at, b.charged, branch, b.id);
      } else
        assert(
          !b.cause &&
            b.history.length === 1 &&
            !b.returns.length &&
            !b.refunded,
        );
    }
    assert(!expected.length);
  }
}

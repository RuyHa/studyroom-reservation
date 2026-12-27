import {
  Context,
  type Data,
  midnight,
  day,
  date,
  hour,
  epoch,
  found,
} from "./common.js";
import { transactions } from "./ledger.js";
import { state } from "./bookings.js";
import { checkFilters, within } from "./management.js";
import { passes } from "./allocation.js";
import { hours } from "./branches.js";
function totals(items: Data[]) {
  const sum = (kind: string) =>
    items.reduce((s, x) => s + (x.kind === kind ? Math.abs(x.delta) : 0), 0);
  const booked = sum("BOOK"),
    returned = sum("BOOK_RETURN");
  return {
    booked,
    returned,
    net: booked - returned,
    topup: sum("TOPUP"),
    passBought: sum("BUY_PASS"),
    passReturned: sum("PASS_RETURN"),
  };
}
function counts(c: Context, items: Data[]) {
  const cancelled = items.filter((b) => state(b, c.now) === "CANCELLED").length;
  const used = items.filter(
    (b) => epoch(b.start) <= c.now && state(b, c.now) !== "CANCELLED",
  ).length;
  return { bookings: items.length, cancelled, used };
}
function capacity(versions: Data[], x: number, y: number) {
  let ms = 0;
  for (const [i, v] of versions.entries()) {
    const start = Math.max(x, +v.since),
      end = Math.min(y, +(versions[i + 1]?.since ?? y)),
      b = v.config;
    if (start >= end || b.closedDates.includes(date(x))) continue;
    for (const [from, to] of hours(b, x)) {
      const left = Math.max(start, from),
        right = Math.min(end, to);
      if (right <= left) continue;
      ms += b.seats.length * (right - left);
      for (const s of b.stops)
        ms -= Math.max(
          0,
          Math.min(right, epoch(s.end)) - Math.max(left, epoch(s.start)),
        );
    }
  }
  return ms;
}
async function statistics(c: Context, bookings: Data[]) {
  const { branchId, from, to, unit } = c.q;
  const branches = await c.rows(
    "select id,data from branches where ($1::text is null or id=$1) order by id",
    [branchId],
  );
  const versions = await c.rows(
    "select branch,since,config from branch_versions where ($1::text is null or branch=$1) order by since,seq",
    [branchId],
  );
  const items = [];
  for (const b of branches) {
    const list = bookings.filter((r) => r.branchId === b.id),
      history = versions.filter((v) => v.branch === b.id);
    const last = midnight(to) + day;
    for (let x = midnight(from); x < last;) {
      let y = x + day,
        available = capacity(history, x, y);
      while (
        y < last &&
        unit !== "DAY" &&
        (unit === "WEEK"
          ? new Date(y + 9 * hour).getUTCDay() !== 1
          : !date(y).endsWith("-01"))
      ) {
        available += capacity(history, y, y + day);
        y += day;
      }
      const rows = list.filter(
        (r) => epoch(r.start) >= x && epoch(r.start) < y,
      );
      const used = list.reduce(
        (sum, r) =>
          state(r, c.now) === "CANCELLED"
            ? sum
            : sum +
              Math.max(
                0,
                Math.min(
                  epoch(r.endedAt ?? r.end),
                  Math.floor(c.now / 1000) * 1000,
                  y,
                ) - Math.max(epoch(r.start), x),
              ),
        0,
      );
      items.push({
        branchId: b.id,
        branchName: b.data.name,
        from: date(x),
        to: date(y - day),
        ...counts(c, rows),
        usedMinutes: Math.round(used / 600) / 100,
        availableMinutes: Math.round(available / 60000),
        utilization: available ? Math.min(1, used / available) : null,
      });
      x = y;
    }
  }
  return { items };
}
export async function reports(c: Context) {
  await checkFilters(c);
  const { branchId, group, email, status } = c.q;
  if (c.task === "S06") {
    const list = await passes(c, c.path.memberId);
    return c.page(
      list
        .filter(
          (p) => within(c, p.purchasedAt) && (!status || status === p.status),
        )
        .sort(
          (a, b) =>
            b.purchasedAt.localeCompare(a.purchasedAt) ||
            a.id.localeCompare(b.id),
        ),
    );
  }
  const entries = c.task === "S01" ? [] : await transactions(c);
  if (c.task === "S03") return c.page(entries);
  if (c.task === "S02") {
    const branches = await c.rows(
      "select id,data->>'name' as name from branches",
    );
    const byBranch = group === "BRANCH";
    const grouped = Map.groupBy(entries, (e) =>
      byBranch ? e.branchId : e.memberId,
    );
    const groups = Array.from(grouped, ([key, list]) => ({
      ...totals(list),
      branchId: byBranch ? key : null,
      memberId: byBranch ? null : key,
      label: byBranch
        ? key
          ? found(branches.find((b) => b.id === key)).name
          : "미귀속"
        : list[0].email,
    })).sort((a, b) =>
      String(a.branchId ?? a.memberId).localeCompare(
        String(b.branchId ?? b.memberId),
      ),
    );
    return { total: totals(entries), groups };
  }
  const bookings = (
    await c.rows(
      "select data from bookings where ($1::text is null or branch=$1)",
      [branchId],
    )
  ).map((x) => x.data);
  if (c.task === "S01") return statistics(c, bookings);
  const users = await c.rows(
    "select id,email,verified,balance from accounts where role='MEMBER' and ($1::text is null or id=$1) order by created desc,id",
    [c.path.memberId],
  );
  const rows = users
    .filter(
      (u) => !email || u.email.toLowerCase().includes(email.toLowerCase()),
    )
    .map((u) => {
      const { used, bookings: n } = counts(
        c,
        bookings.filter((b) => b.memberId === u.id && within(c, b.start)),
      );
      const { booked, returned } = totals(
        entries.filter((e) => e.memberId === u.id),
      );
      return {
        memberId: u.id,
        email: u.email,
        bookings: n,
        used,
        spent: booked,
        returned,
      };
    });
  if (c.task === "S04") return c.page(rows);
  const u = found(users[0]);
  return {
    ...rows[0],
    balance: Number(u.balance),
    verified: u.verified,
    passCount: (await passes(c, u.id)).filter((p) => p.position).length,
  };
}

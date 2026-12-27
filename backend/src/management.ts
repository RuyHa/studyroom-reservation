import {
  Context,
  id,
  type Data,
  found,
  conflict,
  invalid,
  epoch,
  day,
  midnight,
  date,
  stable,
} from "./common.js";
import { branch, open, occupied, stopped } from "./branches.js";
import { change, action, cancel, bookingView, state } from "./bookings.js";
import { post } from "./ledger.js";
import { allocate, applyAllocation } from "./allocation.js";
import { saveBranch } from "./office.js";
export async function checkFilters(c: Context) {
  if (c.q.branchId) await branch(c, c.q.branchId, true);
  if (c.q.memberId || c.path.memberId)
    found(
      await c.one("select id from accounts where id=$1 and role='MEMBER'", [
        c.q.memberId ?? c.path.memberId,
      ]),
    );
}
export const within = (c: Context, s: string) =>
  !c.q.from || (s.slice(0, 10) >= c.q.from && s.slice(0, 10) <= c.q.to);
function reason(c: Context) {
  if (!c.body.reason.trim()) invalid("body.reason", "REASON_REQUIRED");
  return c.body.reason.trim();
}
export async function management(c: Context) {
  const { task, body } = c;
  if (task === "M01") {
    await checkFilters(c);
    const { branchId, status, q, memberId } = c.q;
    const list = await c.rows(
      "select b.data,a.email from bookings b join accounts a on a.id=b.uid where ($1::text is null or b.branch=$1) and ($2::text is null or b.uid=$2) order by starts desc,b.id",
      [branchId, memberId],
    );
    return c.page(
      list
        .map(({ data: b, email }): Data => ({
          ...bookingView(c, b),
          memberId: b.memberId,
          email,
        }))
        .filter(
          (b) =>
            within(c, b.start) &&
            (!status || status === b.status) &&
            (!q ||
              [b.email, b.seatLabel].some((s) =>
                s.toLowerCase().includes(q.toLowerCase()),
              )),
        ),
    );
  }
  const { data: b, email } = found(
    await c.one(
      "select b.data,a.email from bookings b join accounts a on a.id=b.uid where b.id=$1",
      [c.path.bookingId],
    ),
  );
  const detail = (history: Data[]) => ({
    ...bookingView(c, b),
    memberId: b.memberId,
    email,
    history,
  });
  if (task === "M02") return detail(b.history);
  const remaining = b.charged - b.refunded;
  if (task === "M06")
    return {
      bookingId: b.id,
      charged: b.charged,
      refunded: b.refunded,
      remaining,
      items: b.returns,
    };
  if (task !== "M03" && b.rev !== body.rev) conflict();
  if (state(b, c.now) !== "IN_USE") conflict("NOT_ACTIVE");
  if (task === "M05") {
    if (b.passId) conflict("WRONG_PAYMENT");
    const amount = body.amount;
    if (amount > remaining) conflict("REFUND_LIMIT");
    if (amount <= 0) invalid("body.amount", "INVALID_AMOUNT");
    const a = action(c, "REFUND", reason(c));
    const record = {
      id: id(),
      at: c.at,
      amount,
      manual: true,
      reason: a.reason,
      operatorId: c.uid,
      operatorName: "총괄 관리자",
    };
    b.returns.unshift(record);
    b.endedAt = c.at;
    b.cause = "REFUND";
    b.refunded += amount;
    await change(c, b, a, true);
    await post(c, b.memberId, "BOOK_RETURN", amount, b.branchId, b.id);
    return { booking: detail([a]), record, remaining: remaining - amount };
  }
  const office = await branch(c, b.branchId, true),
    end = epoch(b.end);
  if (!open(office, c.now, end)) conflict("CLOSED");
  const { busy } = await occupied(c, b.branchId, c.now, end);
  const items: Data[] = office.seats
    .filter((s: Data) => s.id !== b.seatId)
    .map((s: Data) => ({
      seatId: s.id,
      label: s.label,
      availability: stopped(office, s.id, c.now, end)
        ? "STOPPED"
        : busy.has(s.id)
          ? "TAKEN"
          : "FREE",
    }));
  if (task === "M03") return { rev: b.rev, items };
  let a;
  if (task === "M04") {
    if (!body.consulted) invalid("body.consulted", "CONSULT_REQUIRED");
    const target = items.find((s) => s.seatId === body.seatId);
    if (!target) invalid("body.seatId", "INVALID_TARGET");
    if (target.availability !== "FREE")
      conflict(
        target.availability === "TAKEN" ? "SEAT_CONFLICT" : "SEAT_STOPPED",
      );
    a = action(c, "MOVE", reason(c), b.seatId, target.seatId);
    b.seatId = target.seatId;
    b.seatLabel = target.label;
    b.occupiedFrom = c.at;
  } else {
    if (!b.passId) conflict("WRONG_PAYMENT");
    if (!body.faultConfirmed) invalid("body.faultConfirmed", "FAULT_REQUIRED");
    if (items.some((s) => s.availability === "FREE"))
      conflict("ALTERNATIVE_EXISTS");
    a = action(c, "END", reason(c));
    b.cause = "NO_ALTERNATIVE";
    b.endedAt = c.at;
  }
  await change(c, b, a, true);
  return detail([a]);
}
export async function operations(c: Context) {
  const b = await branch(c, c.path.branchId, true);
  const closure = ["X03", "X04"].includes(c.task),
    preview = ["X01", "X03"].includes(c.task),
    kind = closure ? "X03" : "X01";
  const old = preview ? null : await c.consume(kind, b.id, c.body.previewId);
  const input = old?.input ?? c.body;
  const x = closure ? midnight(input.date) : epoch(input.start),
    y = closure ? x + day : epoch(input.end);
  if (closure) {
    if (input.date < date(c.now))
      preview ? invalid("body.date", "INVALID_TIME") : conflict();
    if (b.closedDates.includes(input.date)) conflict("ALREADY_BLOCKED");
  } else {
    if (preview) reason(c);
    if (!b.seats.some((s: Data) => s.id === input.seatId))
      preview ? found(null) : conflict();
    if (x % 60000 || y % 60000 || y <= x || y <= c.now)
      preview ? invalid("body.end", "INVALID_TIME") : conflict();
    if (stopped(b, input.seatId, x, y)) conflict("ALREADY_BLOCKED");
  }
  const matches = (
    await c.rows(
      "select data from bookings where branch=$1 and not cancelled and ended is null and starts<$2 and ends>$3 and ($4::text is null or seat=$4) order by starts,id",
      [b.id, new Date(y), new Date(Math.max(c.now, x)), input.seatId],
    )
  ).map((x) => x.data);
  const future = matches.filter((r) => state(r, c.now) === "SCHEDULED"),
    activeIds = matches
      .filter((r) => state(r, c.now) === "IN_USE")
      .map((r) => r.id);
  const cancelIds = future.map((r) => r.id),
    pointIds = future.filter((r) => !r.passId).map((r) => r.id),
    passIds = future.filter((r) => r.passId).map((r) => r.id);
  const plans = [];
  for (const uid of [
    ...new Set(future.filter((r) => r.passId).map((r) => r.memberId)),
  ].sort())
    plans.push(await allocate(c, uid, cancelIds));
  const blockedIds = plans.flatMap((p) => p.blocked),
    refund = future.reduce((n, r) => n + r.charged, 0);
  const impact = {
    allowed: !blockedIds.length && !activeIds.length,
    cancelIds,
    refund,
    pointIds,
    passIds,
    blockedIds,
    activeIds,
  };
  const scope = {
    input,
    impact,
    rev: b.rev,
    versions: matches.map((r) => [r.id, r.rev]),
    plans: plans.map((p) => [p.plan, p.changes]),
  };
  if (preview) {
    const { key, expiresAt } = await c.save(kind, b.id, scope);
    return { ...impact, previewId: key, expiresAt };
  }
  if (activeIds.length) conflict("ACTIVE_EXISTS");
  if (blockedIds.length) conflict("PASS_CONFLICT");
  if (stable(old) !== stable(scope)) conflict();
  for (const r of future)
    await cancel(c, r, closure ? "CLOSURE" : "STOP", input.reason ?? null);
  for (const plan of plans) await applyAllocation(c, plan);
  const changeId = id();
  if (closure) b.closedDates.push(input.date);
  else b.stops.push({ ...input, id: changeId });
  await saveBranch(c, b);
  await c.rows("update audit set evidence=evidence||$1::jsonb where rid=$2", [
    JSON.stringify({ input, impact, id: changeId }),
    c.rid,
  ]);
  return {
    id: changeId,
    cancelledIds: cancelIds,
    refunded: refund,
    mailCount: cancelIds.length,
    rev: b.rev,
  };
}

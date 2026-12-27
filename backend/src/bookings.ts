import { reviewTarget, publishReview } from "./reviews.js";
import {
  Context,
  type Data,
  epoch,
  found,
  conflict,
  id,
  hour,
} from "./common.js";
import { branch, checkSlot, occupied, stopped } from "./branches.js";
import { balance, post, sufficient } from "./ledger.js";
import { allocate, applyAllocation } from "./allocation.js";
export function state(b: Data, now: number) {
  return b.endedAt
    ? "ENDED"
    : b.cause
      ? "CANCELLED"
      : epoch(b.start) > now
        ? "SCHEDULED"
        : epoch(b.end) > now
          ? "IN_USE"
          : "COMPLETED";
}
export function bookingView(c: Context, b: Data): Data {
  const { memberId, history, returns, occupiedFrom, ...data } = b,
    status = state(b, c.now),
    cancellable = status === "SCHEDULED";
  return {
    ...data,
    status,
    cancellable,
    cancelRefund: cancellable ? b.charged : 0,
  };
}
export function action(
  c: Context,
  type: string,
  reason: string | null = null,
  fromSeatId: string | null = null,
  toSeatId: string | null = null,
) {
  return {
    id: id(),
    at: c.at,
    type,
    actorId: c.uid,
    reason,
    fromSeatId,
    toSeatId,
  };
}
export async function change(c: Context, b: Data, a: Data, notice = false) {
  b.rev = id();
  b.changedAt = c.at;
  b.history.unshift(a);
  await c.rows(
    "update bookings set data=$1,seat=$2,occupied_from=$3,cancelled=$4,ended=$5,refunded=$6 where id=$7",
    [
      b,
      b.seatId,
      b.occupiedFrom,
      !!b.cause && !b.endedAt,
      b.endedAt,
      b.refunded,
      b.id,
    ],
  );
  if (notice)
    await c.rows(
      "insert into mail(id,uid,kind,event,payload,due,rev) values($1,$2,'BOOKING',$3,$4,$5,$6)",
      [
        id(),
        b.memberId,
        a.id,
        {
          bookingId: b.id,
          action: a.type,
          cause: b.cause,
          seatLabel: b.seatLabel,
          at: c.at,
          refunded: b.refunded,
        },
        new Date(c.now),
        id(),
      ],
    );
}
export async function cancel(
  c: Context,
  b: Data,
  cause: string,
  reason: string | null = null,
) {
  b.cause = cause;
  b.refunded = b.charged;
  if (b.charged)
    b.returns.unshift({
      id: id(),
      amount: b.charged,
      at: c.at,
      manual: false,
      reason: null,
      operatorId: null,
      operatorName: null,
    });
  await change(c, b, action(c, "CANCEL", reason), cause !== "USER");
  if (b.charged)
    await post(c, b.memberId, "BOOK_RETURN", b.charged, b.branchId, b.id);
}
async function reserve(c: Context) {
  const map = c.task === "R01",
    confirm = c.task === "R03";
  const previous = confirm ? await c.consume("R02", "", c.body.quoteId) : null;
  const selection = map ? c.q : (previous?.selection ?? c.body);
  const { seatId, start, end } = selection,
    branchId = map ? c.path.branchId : selection.branchId;
  const b = await branch(c, branchId),
    x = epoch(start),
    y = epoch(end);
  checkSlot(
    b,
    x,
    y,
    c.now,
    map ? "query.start" : confirm ? "body.quoteId" : "body.start",
  );
  const { busy, memberBookingIds } = await occupied(c, branchId, x, y);
  const memberConflict = memberBookingIds.length > 0;
  const seats = b.seats.map((s: Data) => ({
    ...s,
    availability: stopped(b, s.id, x, y)
      ? "STOPPED"
      : busy.has(s.id)
        ? "TAKEN"
        : "FREE",
    matches: !c.q.feature || s.features.includes(c.q.feature),
  }));
  if (map)
    return { branchId, start, end, seats, memberConflict, memberBookingIds };
  const seat = found<Data>(seats.find((s: Data) => s.id === seatId));
  if (seat.availability === "STOPPED") conflict("SEAT_STOPPED");
  if (seat.availability === "TAKEN") conflict("SEAT_CONFLICT");
  if (memberConflict) conflict("MEMBER_CONFLICT");
  const a = await allocate(c, c.uid, [], undefined, selection);
  if (a.blocked.length) conflict("PASS_CONFLICT", { affectedIds: a.blocked });
  const normal =
      Math.floor((y - x) / hour) * 5000 + ((y - x) % hour ? 3000 : 0),
    due = a.chosen ? 0 : normal,
    bal = await balance(c);
  const price = {
    normal,
    due,
    passId: a.chosen?.id ?? null,
    passProduct: a.chosen?.product ?? null,
    balance: bal,
    missing: Math.max(0, due - bal),
  };
  const details = { ...selection, branchName: b.name, seatLabel: seat.label };
  if (!confirm) {
    const { key, expiresAt } = await c.save("R02", "", { selection, price });
    return { ...details, price, quoteId: key, expiresAt };
  }
  if (previous.price.passId !== price.passId || previous.price.due !== due)
    conflict();
  sufficient(bal, due);
  if (previous.price.missing) conflict();
  const row = {
    ...details,
    id: id(),
    passId: price.passId,
    charged: due,
    refunded: 0,
    cause: null,
    changedAt: c.at,
    endedAt: null,
    rev: id(),
    memberId: c.uid,
    occupiedFrom: start,
    history: [action(c, "CREATE")],
    returns: [],
  };
  await c.rows(
    "insert into bookings values($1,$2,$3,$4,$5,$6,$5,false,null,$7,$8,0,$9)",
    [row.id, c.uid, branchId, seatId, start, end, row.passId, due, row],
  );
  if (due) await post(c, c.uid, "BOOK", -due, branchId, row.id);
  else await applyAllocation(c, a);
  return bookingView(c, row);
}
const memberQuery = `select b.data, (g.data->>'published')::boolean as published,r.id as review
 from bookings b join branches g on g.id=b.branch left join reviews r on r.booking=b.id where b.uid=$1 `;
function memberView(c: Context, row: Data): Data {
  const data = bookingView(c, row.data);
  return {
    ...data,
    reviewStatus:
      !row.published || data.status !== "COMPLETED"
        ? "UNAVAILABLE"
        : row.review
          ? "WRITTEN"
          : "AVAILABLE",
  };
}
export async function bookings(c: Context) {
  if (c.task === "R07") {
    const { data, location } = await reviewTarget(c);
    if (state(data, c.now) !== "COMPLETED") conflict("REVIEW_NOT_ELIGIBLE");
    return publishReview(c, location);
  }
  if (c.task === "R05")
    return memberView(
      c,
      found(
        await c.one(memberQuery + "and b.id=$2", [c.uid, c.path.bookingId]),
      ),
    );
  if (["R01", "R02", "R03"].includes(c.task)) return reserve(c);
  if (c.task === "R04") {
    const { tab, passId } = c.q;
    if (passId)
      found(
        await c.one("select id from passes where uid=$1 and id=$2", [
          c.uid,
          passId,
        ]),
      );
    const list = await c.rows(
      memberQuery +
        "and ($2::text is null or b.pass=$2) order by b.starts " +
        (tab === "OPEN" ? "asc" : "desc") +
        ",b.id",
      [c.uid, passId],
    );
    return c.page(
      list
        .map((x) => memberView(c, x))
        .filter(
          (b) =>
            !tab ||
            ["SCHEDULED", "IN_USE"].includes(b.status) === (tab === "OPEN"),
        ),
    );
  }
  const b = found(
    await c.one("select data from bookings where uid=$1 and id=$2", [
      c.uid,
      c.path.bookingId,
    ]),
  ).data;
  if (c.task === "R06") {
    if (b.rev !== c.body.rev) conflict();
    if (state(b, c.now) !== "SCHEDULED") conflict("NOT_CANCELLABLE");
    if (b.passId) {
      const a = await allocate(c, c.uid, [b.id]);
      if (a.blocked.length)
        conflict("PASS_CONFLICT", { affectedIds: a.blocked });
      await applyAllocation(c, a);
    }
    await cancel(c, b, "USER");
  }
  return bookingView(c, b);
}

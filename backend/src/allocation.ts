import { Context, type Data, epoch, nextMonth, time, id } from "./common.js";
// Time only fixes the first actual use. Future windows are recalculated for each proposal.
export async function passes(c: Context, uid = c.uid): Promise<Data[]> {
  const list = (
    await c.rows("select data from passes where uid=$1 order by seq", [uid])
  ).map((x) => x.data);
  let pos = 0;
  for (const p of list) {
    if (p.expectedStart && epoch(p.expectedStart) <= c.now) {
      p.startsAt = p.expectedStart;
      p.expectedStart = null;
      p.expiresAt = time(nextMonth(epoch(p.startsAt)));
    }
    p.status = p.cancelledAt
      ? "CANCELLED"
      : !p.startsAt
        ? "WAITING"
        : epoch(p.expiresAt) <= c.now
          ? "EXPIRED"
          : "ACTIVE";
    p.cancellable = p.status === "WAITING";
    p.position = p.cancellable || p.status === "ACTIVE" ? ++pos : null;
  }
  return list;
}
export async function allocate(
  c: Context,
  uid: string,
  removed: string[] = [],
  purchase?: string,
  proposal?: Data,
) {
  const queue = (await passes(c, uid)).filter(
    (p) => p.position && p.id !== purchase,
  );
  const bookings = (
    await c.rows(
      "select data from bookings where uid=$1 and starts>$2 and pass is not null and not cancelled order by starts,id",
      [uid, new Date(c.now)],
    )
  )
    .map((x) => x.data)
    .filter((b) => !removed.includes(b.id));
  if (proposal) bookings.push(proposal);
  bookings.sort((a, b) => epoch(a.start) - epoch(b.start));
  const starts = new Map<string, string>(),
    blocked: string[] = [],
    changes: Data[] = [];
  let chosen: Data | null = null;
  for (const b of bookings) {
    const t = epoch(b.start);
    const p = queue.find((p) => {
      const start = p.startsAt ?? starts.get(p.id);
      return !start || t < nextMonth(epoch(start));
    });
    if (
      !p ||
      (p.product.scope === "BRANCH" && p.product.branchId !== b.branchId)
    ) {
      if (b !== proposal) blocked.push(b.id);
      continue;
    }
    if (!starts.has(p.id)) starts.set(p.id, b.start);
    if (b === proposal) chosen = p;
    else if (p.id !== b.passId) changes.push({ booking: b, passId: p.id });
  }
  const plan = queue.map((p) => ({
    id: p.id,
    expectedStart: p.startsAt ? null : (starts.get(p.id) ?? null),
  }));
  return { chosen, blocked, changes, plan, queue };
}
export async function applyAllocation(
  c: Context,
  a: Awaited<ReturnType<typeof allocate>>,
) {
  for (const { booking, passId } of a.changes) {
    const data = { ...booking, passId, rev: id(), changedAt: c.at };
    await c.rows("update bookings set data=$1,pass=$2 where id=$3", [
      data,
      passId,
      booking.id,
    ]);
  }
  for (const [i, p] of a.queue.entries()) {
    const expectedStart = a.plan[i].expectedStart;
    if (p.expectedStart !== expectedStart) p.rev = id();
    await c.rows("update passes set data=$1 where id=$2", [
      { ...p, expectedStart, position: i + 1 },
      p.id,
    ]);
  }
}

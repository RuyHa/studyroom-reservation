import { Context, conflict, invalid, id } from "./common.js";
export const options = [10000, 30000, 50000, 100000];
export async function balance(c: Context, uid = c.uid) {
  return Number(
    (await c.one("select balance from accounts where id=$1", [uid])).balance,
  );
}
export function sufficient(balance: number, required: number) {
  if (balance < required)
    conflict("INSUFFICIENT_POINTS", {
      shortage: { required, balance, missing: required - balance },
    });
}
export async function post(
  c: Context,
  uid: string,
  kind: string,
  delta: number,
  branchId: string | null = null,
  bookingId: string | null = null,
  passId: string | null = null,
) {
  const row = await c.one(
    "update accounts set balance=balance+$2 where id=$1 and balance+$2>=0 returning balance",
    [uid, delta],
  );
  if (!row) sufficient(await balance(c, uid), -delta);
  const entry = {
    id: id(),
    kind,
    delta,
    bookingId,
    branchId,
    passId,
    at: c.at,
    balance: Number(row.balance),
  };
  await c.rows("insert into ledger values($1,$2,$3,$4,$5,$6,$7,$8,$9)", [
    entry.id,
    uid,
    bookingId,
    passId,
    kind,
    delta,
    row.balance,
    new Date(c.now),
    branchId,
  ]);
  return { entry, balance: entry.balance };
}
export async function transactions(c: Context, uid?: string) {
  const { kind, branchId, from, to } = c.q;
  return c.rows(
    `select l.id,l.kind,delta::float8,balance::float8,booking as "bookingId",pass as "passId",branch as "branchId",to_char(at_time at time zone 'Asia/Seoul','YYYY-MM-DD"T"HH24:MI:SS"+09:00"') as at ${uid ? "" : ',uid as "memberId",(select email from accounts where id=uid) email'} from ledger l where ($1::text is null or uid=$1) and ($2::text is null or kind=$2) and ($3::text is null or branch=$3) and ($4::date is null or (at_time at time zone 'Asia/Seoul')::date between $4 and $5) order by at_time desc,id`,
    [uid ?? c.q.memberId, kind, branchId, from, to],
  );
}
export async function wallet(c: Context) {
  if (c.task === "W01") {
    const page = c.page(await transactions(c, c.uid));
    // Resolve only the current page. Do not include admin notes or other members' data.
    const byId = new Map(page.items.map((entry) => [entry.id, entry]));
    if (page.items.some((e) => e.bookingId || e.passId)) {
      const targets = await c.rows(
        `select l.id, p.data->'product' as product,
                b.data->>'branchName' as "branchName", b.data->>'seatLabel' as "seatLabel",
                b.data->>'start' as start, b.data->>'end' as "end"
         from ledger l
         left join bookings b on b.id=l.booking and b.uid=l.uid
         left join passes p on p.id=l.pass and p.uid=l.uid
         where l.uid=$1 and l.id=any($2::text[])`,
        [c.uid, [...byId.keys()]],
      );
      for (const { id, product, ...booking } of targets) {
        const entry = byId.get(id)!;
        if (product) entry.product = product;
        if (booking.start) entry.booking = booking;
      }
    }
    return { ...page, balance: await balance(c), options };
  }
  if (!options.includes(c.body.amount))
    invalid("body.amount", "INVALID_AMOUNT");
  return post(c, c.uid, "TOPUP", c.body.amount);
}

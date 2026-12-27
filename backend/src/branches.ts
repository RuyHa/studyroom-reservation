import { publicInfo, reviewKeywords } from "./review-options.js";
import { latest, summaries } from "./reviews.js";
import {
  Context,
  type Data,
  found,
  midnight,
  date,
  day,
  epoch,
  invalid,
  conflict,
  hour,
} from "./common.js";
export const overlaps = (a: number, b: number, x: number, y: number) =>
  a < y && x < b;
export const continuous = (b: Data) =>
  b.week.every((d: Data) => d.mode === "ALL_DAY");
export function span(d: Data, start: number) {
  const minutes = (s: string) =>
    Number(s.slice(0, 2)) * 60 + Number(s.slice(-2));
  return [
    start + minutes(d.open) * 60000,
    start + (minutes(d.close) + (d.nextDay ? 1440 : 0)) * 60000,
  ];
}
export function hours(b: Data, t: number) {
  const start = midnight(date(t));
  return [start - day, start].flatMap((x) => {
    if (b.closedDates.includes(date(x))) return [];
    const weekday = new Date(x + 9 * hour).getUTCDay() || 7;
    const d = b.week.find((v: Data) => v.weekday === weekday);
    return d.mode === "CLOSED" ? [] : [span(d, x)];
  });
}
export function open(b: Data, start: number, end: number) {
  if (
    b.closedDates.some((d: string) =>
      overlaps(start, end, midnight(d), midnight(d) + day),
    )
  )
    return false;
  return (
    continuous(b) || hours(b, start).some(([x, y]) => x <= start && end <= y)
  );
}
export function checkSlot(
  b: Data,
  start: number,
  end: number,
  now: number,
  field: string,
) {
  if (start % 1800000 || end % 1800000 || end - start < hour)
    invalid(field, "INVALID_TIME");
  if (start < now || start > now + 7 * day) invalid(field, "OUTSIDE_WINDOW");
  if (continuous(b) && end - start > 12 * hour) invalid(field, "TOO_LONG");
  if (!open(b, start, end)) conflict("CLOSED");
}
export const stopped = (b: Data, seat: string, start: number, end: number) =>
  b.stops.some(
    (s: Data) =>
      s.seatId === seat && overlaps(start, end, epoch(s.start), epoch(s.end)),
  );
export async function branch(c: Context, key: string, admin = false) {
  return found(
    (
      await c.one(
        "select data from branches where id=$1 and ($2 or (data->>'published')::boolean)",
        [key, admin],
      )
    )?.data,
  );
}
export async function occupied(
  c: Context,
  key: string,
  start: number,
  end: number,
) {
  const rows = await c.rows(
    "select id,seat,branch,uid from bookings where not cancelled and starts<$2 and coalesce(ended,ends)>$1 and (branch=$3 or uid=$4) order by starts,id",
    [new Date(start), new Date(end), key, c.uid],
  );
  return {
    busy: new Set(rows.filter((x) => x.branch === key).map((x) => x.seat)),
    memberBookingIds: rows.filter((x) => x.uid === c.uid).map((x) => x.id),
  };
}
export async function view(c: Context, b: Data, admin = false) {
  const { published, rev, stops, seats, ...info } = b;
  const detail = {
    ...info,
    closedDates: b.closedDates.filter((x: string) => x >= date(c.now)).sort(),
    openNow: open(b, c.now, c.now + 1),
  };
  if (!admin) return detail;
  const { busy } = await occupied(c, b.id, c.now, c.now + 1);
  return {
    ...detail,
    published,
    rev,
    stops,
    seats: seats.map((s: Data) => ({
      ...s,
      availability: stopped(b, s.id, c.now, c.now + 1)
        ? "STOPPED"
        : busy.has(s.id)
          ? "TAKEN"
          : "FREE",
    })),
  };
}
function distance(lat: number, lng: number, b: Data) {
  const r = Math.PI / 180;
  return Math.round(
    12742000 *
      Math.asin(
        Math.sqrt(
          Math.min(
            1,
            Math.sin(((b.lat - lat) * r) / 2) ** 2 +
              Math.cos(lat * r) *
                Math.cos(b.lat * r) *
                Math.sin(((b.lng - lng) * r) / 2) ** 2,
          ),
        ),
      ),
  );
}
function todayOpen(b: Data, now: number) {
  if (b.closedDates.includes(date(now))) return null;
  const weekday = new Date(now + 9 * hour).getUTCDay() || 7;
  return b.week.find((d: Data) => d.weekday === weekday)?.open ?? null;
}
export async function browse(c: Context) {
  if (c.task === "B02" || c.task === "B03") {
    const b = await branch(c, c.path.branchId);
    if (c.task === "B03") return latest(c, b.id, c.q.limit ?? 10, c.q.cursor);
    return {
      ...(await view(c, publicInfo(b))),
      reviewSummary: (await summaries(c, [b]))[0],
      recentReviews: (await latest(c, b.id, 3)).items,
      reviewKeywords: reviewKeywords(b),
    };
  }
  const admin = c.task === "G01";
  const all = (
    await c.rows(
      "select data from branches where $1 or (data->>'published')::boolean order by created desc,id",
      [admin],
    )
  ).map((r) => r.data);
  const { region, q, lat, lng } = c.q;
  const list = all
    .filter(
      (b) =>
        (!region || region === b.region) &&
        (!q || b.name.toLowerCase().includes(q.toLowerCase())),
    )
    .map((b) => {
      const item = {
        id: b.id,
        name: b.name,
        region: b.region,
        openNow: open(b, c.now, c.now + 1),
      };
      return admin
        ? { ...item, rev: b.rev, published: b.published }
        : {
            ...item,
            address: publicInfo(b).address,
            todayOpen: todayOpen(b, c.now),
            cover: b.photos[0] ?? null,
            distanceM: lat === undefined ? null : distance(lat, lng, b),
          };
    });
  if (admin) return c.page(list);
  list.sort(
    (a: Data, b: Data) =>
      a.distanceM - b.distanceM ||
      a.name.localeCompare(b.name, "ko") ||
      a.id.localeCompare(b.id),
  );
  const page = c.page(list);
  const lookup = new Map(all.map((b) => [b.id, b]));
  const stats = await summaries(
    c,
    page.items.map((item) => lookup.get(item.id)),
  );
  return {
    ...page,
    items: page.items.map((item, i) => ({ ...item, reviewSummary: stats[i] })),
    regions: [...new Set(all.map((b) => b.region))].sort(),
  };
}

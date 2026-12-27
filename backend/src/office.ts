import {
  Context,
  id,
  type Data,
  hash,
  epoch,
  conflict,
  invalid,
  day,
} from "./common.js";
import { branch, view, browse, span, open } from "./branches.js";
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";
export const regions =
  "서울 경기 인천 강원 충북 충남 대전 세종 전북 전남 광주 경북 경남 대구 울산 부산 제주".split(
    " ",
  );
export function uploadDir() {
  return (
    ".local/" + new URL(process.env.DATABASE_URL!).pathname.slice(1) + "/photos"
  );
}
export async function saveBranch(c: Context, b: Data) {
  b.rev = id();
  await c.rows(
    "insert into branches(id,data) values($1,$2) on conflict(id) do update set data=excluded.data",
    [b.id, b],
  );
  await c.rows(
    "insert into branch_versions(branch,since,config) values($1,$2,$3)",
    [b.id, new Date(c.now), b],
  );
}
function info(body: Data) {
  const { region, lat, lng, name, address, guide, policy, facilities } = body;
  if (!regions.includes(region)) invalid("body.region", "INVALID_BRANCH");
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180)
    invalid("body.lat", "INVALID_BRANCH");
  return {
    region,
    lat,
    lng,
    name: name.trim(),
    address,
    guide,
    policy,
    facilities,
  };
}
async function upload(c: Context, b: Data) {
  const file = c.file!,
    key = id();
  let bytes: Buffer;
  try {
    const image = sharp(file.buffer, {
      limitInputPixels: 40000000,
      failOn: "warning",
    });
    const meta = await image.metadata();
    if (
      !["png", "jpeg", "webp"].includes(meta.format) ||
      file.mimetype !== "image/" + meta.format ||
      (meta.pages ?? 1) > 1
    )
      throw Error();
    bytes = await image.rotate().webp().toBuffer();
  } catch {
    invalid("body.file", "INVALID_PHOTO");
  }
  const path = uploadDir() + "/" + key + ".webp",
    digest = hash(file.buffer);
  await mkdir(uploadDir(), { recursive: true, mode: 0o700 });
  await writeFile(path, bytes, { flag: "wx", mode: 0o600 });
  await c.rows(
    "insert into photos(id,branch,file,created,request_id,digest) values($1,$2,$3,$4,$5,$6)",
    [key, b.id, path, new Date(c.now), c.rid, digest],
  );
  await c.rows(
    "insert into photo_log(photo,actor,branch,request_id,digest,registered) values($1,$2,$3,$4,$5,$6)",
    [key, c.uid, b.id, c.rid, digest, new Date(c.now)],
  );
  return { id: key, url: process.env.PUBLIC_ORIGIN + "/media/" + key };
}
function layout(b: Data, seats: Data[]) {
  const labels = new Set(),
    coords = new Set(),
    ids = new Set();
  return seats.map((s, i) => {
    const field = "body.seats." + i;
    const label = s.label.trim().replace(/\s+/g, " "),
      pos = [s.x, s.y].join(",");
    if (labels.has(label)) invalid(field + ".label", "DUPLICATE_LABEL");
    if (
      coords.has(pos) ||
      [s.x, s.y].some(
        (x) => x < 0 || x > 1 || Math.abs(x * 100 - Math.round(x * 100)) > 1e-8,
      ) ||
      new Set(s.features).size !== s.features.length ||
      (s.id && (ids.has(s.id) || !b.seats.some((x: Data) => x.id === s.id)))
    )
      invalid(field, "INVALID_LAYOUT");
    labels.add(label);
    coords.add(pos);
    ids.add(s.id);
    return { ...s, label, id: s.id ?? id() };
  });
}
export function validateHours(week: Data[]) {
  const bad = () => invalid("body.week", "INVALID_HOURS");
  if (week.length !== 7 || new Set(week.map((w) => w.weekday)).size !== 7)
    bad();
  const ranges: number[][] = [];
  for (const d of week) {
    if (d.weekday > 7) bad();
    if (d.mode === "CLOSED") {
      if (d.open !== null || d.close !== null || d.nextDay) bad();
      continue;
    }
    if (!d.open || !d.close) bad();
    const [x, y] = span(d, (d.weekday - 1) * day);
    if (
      d.mode === "ALL_DAY"
        ? d.open !== "00:00" || d.close !== "00:00" || !d.nextDay
        : y <= x || y - x >= day
    )
      bad();
    ranges.push([x, y], [x + 7 * day, y + 7 * day]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  if (ranges.some(([x], i) => i > 0 && ranges[i - 1][1] > x)) bad();
  return week.sort((a, b) => a.weekday - b.weekday);
}
async function connect(c: Context, b: Data, ids: string[]) {
  if (ids.length > 5 || new Set(ids).size !== ids.length)
    invalid("body.photoIds", "INVALID_PHOTO");
  const items = await c.rows(
    "select id from photos where branch=$1 and id=any($2::text[]) and (linked or created>$3) for update",
    [b.id, ids, new Date(c.now - day)],
  );
  if (items.length !== ids.length) invalid("body.photoIds", "INVALID_PHOTO");
  const removed = await c.rows(
    "delete from photos where branch=$1 and linked and not(id=any($2::text[])) returning id",
    [b.id, ids],
  );
  await c.rows(
    "update photo_log set removed=$1,cleanup='REMOVED' where photo=any($2::text[])",
    [new Date(c.now), removed.map((x) => x.id)],
  );
  await c.rows("update photos set linked=true where id=any($1::text[])", [ids]);
  await c.rows(
    "update photo_log set connected=coalesce(connected,$1) where photo=any($2::text[])",
    [new Date(c.now), ids],
  );
  return ids.map((id) => ({
    id,
    url: process.env.PUBLIC_ORIGIN + "/media/" + id,
  }));
}
export async function office(c: Context) {
  const { task, body } = c;
  if (task === "G01") return browse(c);
  if (task === "G02") {
    const b = {
      ...info(body),
      id: id(),
      published: false,
      photos: [],
      seats: [],
      stops: [],
      closedDates: [],
      week: Array.from({ length: 7 }, (_, i) => ({
        weekday: i + 1,
        mode: "CLOSED",
        open: null,
        close: null,
        nextDay: false,
      })),
    };
    await saveBranch(c, b);
    return view(c, b, true);
  }
  const b = await branch(c, c.path.branchId, true);
  if (task === "G05") return view(c, b, true);
  if (task === "G03") return upload(c, b);
  if (b.rev !== body.rev) conflict();
  const before = structuredClone(b);
  if (task === "G04")
    Object.assign(b, info(body), {
      published: body.published,
      photos: await connect(c, b, body.photoIds),
    });
  if (task === "G06") b.week = validateHours(body.week);
  if (task === "G07") b.seats = layout(b, body.seats);
  const unpublishing = before.published && !b.published;
  const missing = (s: string) => !b.seats.some((x: Data) => x.id === s);
  const reservations = await c.rows(
    "select data from bookings where branch=$1 and ends>$2 and not cancelled and ended is null",
    [b.id, new Date(c.now)],
  );
  for (const { data: r } of reservations)
    if (
      unpublishing ||
      missing(r.seatId) ||
      !open(b, Math.max(c.now, epoch(r.start)), epoch(r.end))
    )
      conflict("EXISTING_BOOKINGS");
  for (const s of b.stops)
    if (
      epoch(s.end) > c.now &&
      (unpublishing ||
        missing(s.seatId) ||
        (task === "G06" &&
          lostHours(before, b, Math.max(c.now, epoch(s.start)), epoch(s.end))))
    )
      conflict("EXISTING_BOOKINGS");
  if (b.published) {
    if (!b.seats.length && task === "G07")
      invalid("body.seats", "INVALID_LAYOUT");
    if (!b.week.some((d: Data) => d.mode !== "CLOSED") && task === "G06")
      invalid("body.week", "INVALID_HOURS");
    if (
      !b.photos.length ||
      !b.seats.length ||
      !b.week.some((d: Data) => d.mode !== "CLOSED")
    )
      invalid("body.published", "INVALID_BRANCH");
  }
  await saveBranch(c, b);
  return view(c, b, true);
}
function lostHours(a: Data, b: Data, start: number, end: number) {
  // Weekly recurrence: at most eight days to check every intersecting minute.
  for (let x = start; x < Math.min(end, start + 8 * day); x += 60000)
    if (
      open({ ...a, closedDates: [] }, x, x + 1) &&
      !open({ ...b, closedDates: [] }, x, x + 1)
    )
      return true;
  return false;
}

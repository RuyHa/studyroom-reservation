import type { PoolClient } from "pg";
import { mkdir, readFile, rm, open } from "node:fs/promises";
import { Database } from "./database.js";
import { hash, id, stable, type Data } from "./common.js";
import { uploadDir } from "./office.js";
import { inspect, slots, type Asset, type Prepared } from "./seed-images.js";

export type Stored = Asset & { id: string };
export const urlFor = (key: string) => ({
  id: key,
  url: process.env.PUBLIC_ORIGIN + "/media/" + key,
});
export const fileFor = (key: string) => uploadDir() + "/" + key + ".webp";
export const names =
  "강남 홍대 동탄 인천 강릉 청주 천안 대전 세종 전주 순천 광주 경주 창원 대구 울산 부산 제주 수원 잠실".split(
    " ",
  );
export function legacy(branch: string, index: number) {
  const name = "mock-0" + (((Number(branch.slice(1)) - 1) % 3) + 1);
  return (
    "../../mvp-studyroom-mock-images/v3-reading-room/" +
    name +
    "/" +
    name +
    "-0" +
    (index + 1) +
    ".png"
  );
}

// Publish by DB commit only. Never unlink files after an ambiguous COMMIT result.
// A crash before commit leaves private orphan files covered by the existing 24h sweep.
export async function publish<T>(
  db: Database,
  work: (c: PoolClient, paths: string[]) => Promise<T>,
) {
  const paths: string[] = [];
  let committing = false;
  try {
    return await db.transaction(async (c) => {
      await c.query("select pg_advisory_xact_lock(85011)");
      const result = await work(c, paths);
      committing = true;
      return result;
    });
  } catch (e) {
    if (!committing)
      await Promise.all(paths.map((file) => rm(file, { force: true })));
    throw e;
  }
}
export async function install(
  c: PoolClient,
  paths: string[],
  batch: string,
  branch: string,
  entries: Prepared[],
  previous: Data | null,
) {
  const items = entries.filter((x) => x.asset.branch === branch);
  if (stable(items.map((x) => x.asset.slot)) !== stable(slots))
    throw Error(branch + " incomplete");
  const manifest: Stored[] = [];
  await mkdir(uploadDir(), { recursive: true, mode: 0o700 });
  for (const { asset, bytes } of items) {
    const key = id(),
      file = fileFor(key);
    const handle = await open(file, "wx", 0o600);
    paths.push(file);
    try {
      await handle.writeFile(bytes);
      await handle.sync();
    } finally {
      await handle.close();
    }
    if (hash(await readFile(file)) !== asset.webp.digest)
      throw Error("write verification failed");
    await c.query(
      "insert into photos(id,branch,file,linked,created,digest) values($1,$2,$3,true,now(),$4)",
      [key, branch, file, asset.source.digest],
    );
    manifest.push({ ...asset, id: key });
  }
  await c.query(
    "insert into seed_photo_sets(batch,branch,previous,manifest) values($1,$2,$3,$4)",
    [batch, branch, previous, JSON.stringify(manifest)],
  );
  return manifest.map((x) => urlFor(x.id));
}
export type State = {
  branch: string;
  data: Data;
  initial: Data[];
  rows: Data[];
  batch?: string;
  manifest?: Stored[];
  previous?: Data;
};
export async function states(c: PoolClient, ids: string[], lock = false) {
  const ready = (
    await c.query("select to_regclass('seed_photo_sets') is not null as ok")
  ).rows[0].ok;
  const active: Data[] = ready
    ? (
        await c.query(
          "select * from seed_photo_sets where rolled_back is null order by branch" +
            (lock ? " for update" : ""),
        )
      ).rows
    : [];
  const result: State[] = [];
  for (const branch of ids) {
    const b = (
      await c.query(
        `select data,(select config->'photos' from branch_versions where branch=$1 order by seq limit 1) as initial
     from branches where id=$1` + (lock ? " for update" : ""),
        [branch],
      )
    ).rows[0];
    if (!b) throw Error("missing branch " + branch);
    const rows = (
      await c.query(
        `select to_jsonb(p) as row from photos p where branch=$1 and linked order by id` +
          (lock ? " for update" : ""),
        [branch],
      )
    ).rows.map((r) => r.row);
    result.push({
      branch,
      ...b,
      rows,
      ...active.find((s) => s.branch === branch),
    });
  }
  return { ready, result, active };
}
export function ordered(s: State): Data[] {
  const refs = s.data.photos;
  if (
    s.data.id !== s.branch ||
    s.data.name !== names[Number(s.branch.slice(1)) - 1] + "점" ||
    !Array.isArray(refs) ||
    refs.length !== 4 ||
    s.rows.length !== 4 ||
    new Set(refs.map((r) => r.id)).size !== 4
  )
    throw Error(s.branch + " branch identity or photo count changed");
  return refs.map((ref) => {
    const row = s.rows.find((r) => r.id === ref.id);
    if (
      !row ||
      row.request_id !== null ||
      stable(ref) !== stable(urlFor(row.id))
    )
      throw Error(s.branch + " user photo or link changed");
    return row;
  });
}

export async function validateSet(s: State) {
  const rows = ordered(s);
  if (!s.manifest || s.manifest.length !== 4)
    throw Error(s.branch + " missing manifest");
  for (const [i, m] of s.manifest.entries()) {
    const row = rows[i];
    if (
      m.branch !== s.branch ||
      m.slot !== slots[i] ||
      m.id !== row.id ||
      row.file !== fileFor(m.id) ||
      row.digest !== m.source.digest ||
      stable(await inspect(await readFile(row.file))) !== stable(m.webp)
    )
      throw Error(
        s.branch + " changed user order, mapping or webp at " + slots[i],
      );
  }
}

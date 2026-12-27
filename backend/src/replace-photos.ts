import { readFile } from "node:fs/promises";
import type { PoolClient } from "pg";
import { parseArgs } from "node:util";
import { Database, assertLocal } from "./database.js";
import { hash, id, stable } from "./common.js";
import {
  branches,
  duplicates,
  prepare,
  recheck,
  type Prepared,
  type Report,
} from "./seed-images.js";
import {
  install,
  legacy,
  ordered,
  publish,
  states,
  validateSet,
  type State,
  type Stored,
} from "./seed-store.js";

async function legacyBytes(s: State) {
  if (stable(s.data.photos) !== stable(s.initial))
    throw Error(s.branch + " changed seed order");
  const originals: Buffer[] = [];
  for (const [i, r] of ordered(s).entries()) {
    if (r.file !== legacy(s.branch, i))
      throw Error(s.branch + " unexpected legacy mapping");
    const bytes = await readFile(r.file);
    if (hash(bytes) !== r.digest)
      throw Error(s.branch + " legacy original changed");
    originals.push(bytes);
  }
  return originals;
}

async function change(
  c: PoolClient,
  paths: string[],
  s: State,
  batch: string,
  entries: Prepared[],
  archived: Set<string>,
  rollback?: string,
) {
  const { branch, previous } = s;
  const old: State = rollback
    ? {
        ...s,
        data: { ...s.data, photos: previous!.photos },
        rows: previous!.rows,
      }
    : s;
  const bytes = await legacyBytes(old);
  for (const [i, row] of ordered(old).entries()) {
    if (archived.has(row.digest)) continue;
    if (!rollback)
      await c.query(
        "insert into seed_photo_originals values($1,$2) on conflict do nothing",
        [row.digest, bytes[i]],
      );
    const copy = (
      await c.query("select bytes from seed_photo_originals where digest=$1", [
        row.digest,
      ])
    ).rows[0];
    if (!copy || !copy.bytes.equals(bytes[i]))
      throw Error(branch + " invalid recovery copy");
    archived.add(row.digest);
  }
  const removed = await c.query(
    "delete from photos where branch=$1 and id=any($2::text[]) and linked and request_id is null",
    [branch, s.rows.map((r) => r.id)],
  );
  if (removed.rowCount !== 4) throw Error(branch + " concurrent edit");
  let photos;
  if (rollback) {
    await c.query(
      "insert into photos select * from jsonb_populate_recordset(null::photos,$1)",
      [JSON.stringify(previous!.rows)],
    );
    await c.query(
      "update seed_photo_sets set rolled_back=clock_timestamp() where branch=$1 and batch=$2",
      [branch, rollback],
    );
    photos = previous!.photos;
  } else {
    photos = await install(c, paths, batch, branch, entries, {
      rev: s.data.rev,
      photos: s.data.photos,
      rows: s.rows,
    });
  }
  // Preserve all non-photo attributes, including edits since import.
  const updated = await c.query(
    `update branches set data=data||jsonb_build_object('photos',$2::jsonb,'rev',$3::text)
    where id=$1 and data->>'rev'=$4 returning data`,
    [branch, JSON.stringify(photos), id(), s.data.rev],
  );
  if (updated.rowCount !== 1) throw Error(branch + " stale rev");
  await c.query(
    "insert into branch_versions(branch,since,config) values($1,clock_timestamp(),$2)",
    [branch, updated.rows[0].data],
  );
}

async function main(db: Database) {
  const { values } = parseArgs({
    options: {
      ids: { type: "string" },
      apply: { type: "string" },
      rollback: { type: "string" },
    },
  });
  const { apply, rollback } = values;
  if ((apply !== undefined || rollback !== undefined) && !values.ids)
    throw Error("--ids b1,b2 required");
  if (apply !== undefined && !/^[a-f0-9]{64}$/.test(apply))
    throw Error("expected --apply PREVIEW_DIGEST");
  if (rollback !== undefined && !/^[a-f0-9-]{36}$/.test(rollback))
    throw Error("expected --rollback BATCH_UUID");
  const ids = values.ids?.split(",") ?? branches;
  if (
    ids.some((b) => !branches.includes(b)) ||
    new Set(ids).size !== ids.length
  )
    throw Error("invalid branch IDs");
  const snapshot = await db.transaction(async (c) => {
    await c.query("set transaction isolation level repeatable read read only");
    return states(c, ids);
  });
  const { entries, report }: { entries: Prepared[]; report: Report } = rollback
    ? { entries: [], report: { errors: [], warnings: [] } }
    : await prepare(ids);
  const assets = entries.map((x) => x.asset);
  if (!rollback)
    duplicates(
      [
        ...assets,
        ...snapshot.active
          .filter((a) => !ids.includes(a.branch))
          .flatMap((a) => a.manifest),
      ],
      report,
    );
  const changes: string[] = [];
  for (const s of snapshot.result) {
    try {
      if (s.manifest) {
        await validateSet(s);
        if (rollback) {
          if (rollback !== s.batch || !s.previous)
            throw Error("different batch or new seed");
          await legacyBytes({
            ...s,
            data: { ...s.data, photos: s.previous.photos },
            rows: s.previous.rows,
          });
          changes.push(s.branch);
        } else if (
          stable(s.manifest.map(({ id: _, ...a }: Stored) => a)) !==
          stable(assets.filter((a) => a.branch === s.branch))
        )
          throw Error("already imported with different sources");
      } else {
        if (rollback) throw Error("no active import");
        await legacyBytes(s);
        if (assets.filter((a) => a.branch === s.branch).length === 4)
          changes.push(s.branch);
      }
    } catch (e) {
      report.errors.push(s.branch + " " + String(e));
    }
  }
  const preview = hash(
    stable({
      ids,
      rollback,
      snapshot,
      assets,
      origin: process.env.PUBLIC_ORIGIN,
    }),
  );
  console.log(
    JSON.stringify({
      ids,
      rollback,
      changes,
      batches: snapshot.result.map((s) => [s.branch, s.batch]),
      assets,
      ...report,
      migrated: snapshot.ready,
      preview: report.errors.length ? null : preview,
    }),
  );
  if (report.errors.length)
    throw Error("batch rejected " + report.errors.join(", "));
  if (!apply || !changes.length) return;
  if (!snapshot.ready)
    throw Error("run --migrate-only first and preview again");
  if (preview !== apply) throw Error("preview changed, inspect again");
  const batch = rollback ?? id();
  await publish(db, async (c, paths) => {
    const current = await states(c, ids, true);
    if (stable(snapshot) !== stable(current))
      throw Error("concurrent edit, inspect again");
    const archived = new Set<string>();
    for (const s of current.result)
      if (changes.includes(s.branch))
        await change(c, paths, s, batch, entries, archived, rollback);
    if (!rollback) await recheck(entries);
  });
  console.log(
    JSON.stringify({ committed: batch, changes, rollback: !!rollback }),
  );
}

assertLocal();
if (
  !["test", "development"].includes(process.env.NODE_ENV!) ||
  !/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(process.env.PUBLIC_ORIGIN!)
)
  throw Error("local only");
const db = new Database();
try {
  await main(db);
} finally {
  await db.onModuleDestroy();
}

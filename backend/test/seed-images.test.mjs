import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFile, writeFile, rename, readdir, rm } from "node:fs/promises";
import { createServer, request } from "node:http";
import { once } from "node:events";
import sharp from "sharp";
import { assertLocal, Database } from "../dist/database.js";
import { create } from "../dist/http.js";
import { Maintenance } from "../dist/mail.js";
import { day, hash, id } from "../dist/common.js";
import { legacy } from "../dist/seed-store.js";
import { sourceDir, prepare, duplicates } from "../dist/seed-images.js";
import { uploadDir } from "../dist/office.js";
import { verifyMedia } from "../scripts/media.mjs";

assertLocal();
assert.match(process.cwd(), /\.photo-test-[\w-]+\/app\/backend$/);
assert.match(process.env.DB_CONTAINER, /^studyroom-mvp-test-[a-f0-9]{48}$/);
assert.equal(process.env.NODE_ENV, "test");
assert.equal(
  new URL(process.env.DATABASE_URL).pathname,
  "/studyroom_test_base",
);
assert.notEqual(new URL(process.env.DATABASE_URL).port, "55432");

const run = async (...args) =>
  (await promisify(execFile)(process.execPath, args, { maxBuffer: 4_000_000 }))
    .stdout;
const tool = async (...args) =>
  (await run("dist/replace-photos.js", ...args))
    .trim()
    .split("\n")
    .map((x) => JSON.parse(x));
const ids = ["--ids", "b1,b2"];
const preview = async (...args) => (await tool(...ids, ...args))[0];
const apply = async (digest, ...args) =>
  (await tool(...ids, ...args, "--apply", digest)).at(-1);

test("isolated 20x4 seed, legacy batch and rollback", async (t) => {
  const app = await create();
  await app.listen(0, "127.0.0.1");
  const api = await app.getUrl();
  const proxy = createServer((req, res) => {
    const upstream = request(api + req.url, (r) => {
      res.writeHead(r.statusCode, r.headers);
      r.pipe(res);
    });
    req.pipe(upstream);
  });
  proxy.listen(0, "127.0.0.1");
  await once(proxy, "listening");
  t.after(async () => {
    proxy.close();
    await app.close();
  });
  const bases = [api, "http://127.0.0.1:" + proxy.address().port];
  const db = app.get(Database);
  const query = async (sql, args) => (await db.pool.query(sql, args)).rows;
  const dump = () => query("select id, data from branches order by id");
  const photos = () =>
    query("select to_jsonb(p) as row from photos p order by id");
  const unchanged = async () =>
    Promise.all(
      [
        "accounts",
        "ledger",
        "sessions",
        "bookings",
        "mail",
        "passes",
        "photo_log",
      ].map((table) => query("select * from " + table + " order by 1")),
    );
  const before = await unchanged();
  await t.test(
    "fresh seed repeat, B01 + B02 and 200 decoded GETs",
    async () => {
      const seeded = await dump();
      await run("dist/setup.js", "--seed-v2");
      assert.deepEqual(await dump(), seeded);
      await verifyMedia(bases);
      assert.deepEqual((await preview()).changes, []);
      await assert.rejects(tool("--apply", "a".repeat(64)), /--ids/);
      await assert.rejects(tool("--ids", "b1,b1"), /invalid branch/);
    },
  );

  // Model the exact old paths, UUIDs and branch revisions with generated PNGs.
  for (const branch of ["b1", "b2"]) {
    const [{ data }] = await query("select data from branches where id=$1", [
      branch,
    ]);
    for (const [i, ref] of data.photos.entries()) {
      const file = legacy(branch, i);
      await query("update photos set file=$1,digest=$2 where id=$3", [
        file,
        hash(await readFile(file)),
        ref.id,
      ]);
    }
    await query("delete from seed_photo_sets where branch=$1", [branch]);
  }
  const initial = await dump(),
    old = await photos();
  const files = await readdir(uploadDir());
  const cover = sourceDir + "/b1/cover.PNG",
    other = sourceDir + "/b2/cover.PNG";
  const original = await readFile(cover);
  await t.test(
    "missing, corrupt, ambiguous, equal pixels, cross-batch and format checks",
    async () => {
      await rename(cover, cover + ".tmp");
      await assert.rejects(preview(), /unexpected/);
      await rename(cover + ".tmp", cover);
      await writeFile(cover, original.subarray(0, 100));
      await assert.rejects(preview(), /batch rejected/);
      await writeFile(cover, await readFile(other));
      await assert.rejects(preview(), /identical bytes/);
      await writeFile(
        cover,
        await sharp(other)
          .png({ compressionLevel: 1, adaptiveFiltering: true })
          .toBuffer(),
      );
      await assert.rejects(preview(), /identical pixels/);
      await writeFile(cover, await readFile(sourceDir + "/b3/cover.PNG"));
      await assert.rejects(preview(), /identical bytes/);
      await writeFile(cover, original);
      await writeFile(cover + ".jpg", original);
      await assert.rejects(preview(), /unexpected/);
      await rm(cover + ".jpg");
      await rename(cover, cover.replace(".PNG", ".JPG"));
      assert(
        (await preview()).warnings.some((w) => w.includes("decoded as png")),
      );
      await rename(cover.replace(".PNG", ".JPG"), cover);
      assert.deepEqual(await photos(), old);
      assert.deepEqual(await readdir(uploadDir()), files);
    },
  );
  await t.test(
    "large cover downscales, near duplicates warn and changed input invalidates preview",
    async () => {
      const first = await preview();
      try {
        await writeFile(
          cover,
          await sharp(original).resize(1600, 1000).png().toBuffer(),
        );
        const { entries, report } = await prepare(["b1"]);
        assert.deepEqual(report.errors, []);
        const scaled = entries[0].asset;
        assert.equal(scaled.webp.width, 1280);
        assert.equal(scaled.webp.height, 800);
        assert(scaled.webp.size < scaled.source.size);
        duplicates([first.assets[0], scaled], report);
        assert(report.warnings.some((w) => w.includes("similar dHash")));
        await assert.rejects(apply(first.preview), /preview changed/);
      } finally {
        await writeFile(cover, original);
      }
    },
  );
  const plan = await preview();
  assert.deepEqual(plan.changes, ["b1", "b2"]);
  await t.test(
    "user photo edit, stale preview and SQL failure preserve the batch",
    async () => {
      await query("update photos set request_id='manual' where id=$1", [
        initial[0].data.photos[0].id,
      ]);
      await assert.rejects(apply(plan.preview), /user photo/);
      await query(
        "update photos set request_id=null where request_id='manual'",
      );
      await query(
        "update branches set data=data||jsonb_build_object('rev',$1::text) where id='b1'",
        [id()],
      );
      await assert.rejects(apply(plan.preview), /preview changed/);
      await query("update branches set data=$1 where id='b1'", [
        initial[0].data,
      ]);
      await query(
        "alter table seed_photo_sets add constraint fail_second check(branch<>'b2')",
      );
      await assert.rejects(apply(plan.preview), /fail_second/);
      await query("alter table seed_photo_sets drop constraint fail_second");
      assert.deepEqual(await photos(), old);
      assert.deepEqual(await dump(), initial);
      assert.deepEqual(await readdir(uploadDir()), files);
      assert.deepEqual(
        await query("select digest from seed_photo_originals"),
        [],
      );
    },
  );
  let batch;
  await t.test(
    "two simultaneous commits, idempotent repeat and API decode",
    async () => {
      const race = await Promise.allSettled([
        apply(plan.preview),
        apply(plan.preview),
      ]);
      const commits = race.filter((r) => r.value?.committed);
      assert.equal(commits.length, 1, String(race[0].reason));
      batch = commits[0].value.committed;
      const current = await dump();
      const rows = await photos();
      assert.deepEqual((await apply(plan.preview)).changes, []);
      assert.deepEqual(await dump(), current);
      assert.deepEqual(await photos(), rows);
      assert.deepEqual(
        current.filter((b) => !["b1", "b2"].includes(b.id)),
        initial.filter((b) => !["b1", "b2"].includes(b.id)),
      );
      assert.equal(
        (await query("select digest from seed_photo_originals")).length,
        8,
      );
      await verifyMedia(bases);
    },
  );
  await t.test(
    "cleanup, changed order refusal, exact restore and unrelated edits preserved",
    async () => {
      const rb = ["--rollback", batch];
      const [{ data }] = await query("select data from branches where id='b1'");
      await query("update branches set data=$1 where id='b1'", [
        { ...data, photos: [...data.photos].reverse() },
      ]);
      await assert.rejects(preview(...rb), /order/);
      await query("update branches set data=$1 where id='b1'", [
        { ...data, guide: "운영자 수정", rev: id() },
      ]);
      const maintenance = app.get(Maintenance);
      maintenance.clock.now = () => Date.now() + 2 * day;
      await maintenance.tick();
      const rollback = await preview(...rb);
      await apply(rollback.preview, ...rb);
      assert.deepEqual(await photos(), old);
      assert.equal((await dump())[0].data.guide, "운영자 수정");
      assert.deepEqual((await dump())[0].data.photos, initial[0].data.photos);
      assert.equal((await query("select * from discarded_files")).length, 8);
      await maintenance.tick();
      assert.deepEqual(await query("select * from discarded_files"), []);
      assert.equal(
        (await query("select digest from seed_photo_originals")).length,
        8,
      );
      assert.deepEqual(await unchanged(), before);
      assert.deepEqual(await readFile(cover), original);
      assert.equal(
        (await fetch(api + "/media/" + data.photos[0].id)).status,
        404,
      );
      assert.equal(
        (await fetch(api + "/media/" + initial[0].data.photos[0].id)).status,
        200,
      );
    },
  );
});

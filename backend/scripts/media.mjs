import assert from "node:assert/strict";
import { assertLocal, Database } from "../dist/database.js";
import { branches, duplicates, inspect, prepare } from "../dist/seed-images.js";
import { states, validateSet } from "../dist/seed-store.js";

async function get(base, path, status = 200) {
  const res = await fetch(base + path, {
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(res.status, status, base + path + " HTTP " + res.status);
  return res;
}

export async function verifyMedia(bases, ids = branches) {
  assertLocal();
  assert(
    ids.length > 0 &&
      ids.every((id) => branches.includes(id)) &&
      new Set(ids).size === ids.length,
  );
  const db = new Database();
  let result;
  try {
    ({ result } = await db.transaction(async (c) => {
      await c.query(
        "set transaction isolation level repeatable read read only",
      );
      return states(c, ids);
    }));
  } finally {
    await db.onModuleDestroy();
  }
  const { entries, report } = await prepare(ids);
  duplicates(
    entries.map((e) => e.asset),
    report,
  );
  assert.deepEqual(report.errors, []);
  const keys = new Set();
  for (const s of result) {
    await validateSet(s);
    assert.deepEqual(
      s.manifest.map(({ id, ...m }) => m),
      entries.filter((e) => e.asset.branch === s.branch).map((e) => e.asset),
    );
    for (const m of s.manifest) keys.add(m.id);
  }
  assert.equal(keys.size, ids.length * 4);
  console.log(
    JSON.stringify({
      branches: ids.length,
      linked: keys.size,
      warnings: report.warnings,
    }),
  );
  for (const base of bases) {
    assert.match(base, /^http:\/\/(localhost|127\.0\.0\.1):\d+$/);
    const list = [];
    let cursor;
    do {
      const page = await (
        await get(
          base,
          "/api/v1/branches?limit=100" +
            (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
        )
      ).json();
      list.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor && list.length < 10000);
    let count = 0;
    for (const { branch, data, manifest } of result) {
      const found = list.filter((b) => b.id === branch);
      assert.equal(found.length, 1, branch);
      const detail = await (
        await get(base, "/api/v1/branches/" + branch)
      ).json();
      assert.equal(detail.id, branch);
      assert.deepEqual(detail.photos, data.photos);
      assert.deepEqual(found[0].cover, data.photos[0]);
      for (const [index, photo] of [
        found[0].cover,
        ...detail.photos,
      ].entries()) {
        const path = new URL(photo.url).pathname;
        assert.equal(path, "/media/" + photo.id);
        const res = await get(base, path);
        assert.equal(res.headers.get("content-type"), "image/webp");
        const bytes = Buffer.from(await res.arrayBuffer());
        assert.deepEqual(
          await inspect(bytes),
          manifest[Math.max(0, index - 1)].webp,
          branch + " " + path,
        );
        count++;
      }
    }
    await get(base, "/media/missing", 404);
    console.log(
      JSON.stringify({
        base,
        branches: ids.length,
        decodedGET200: count,
        missing: 404,
      }),
    );
  }
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  assert(!args.length || (args.length === 2 && args[0] === "--ids"));
  await verifyMedia(
    ["http://localhost:3000", "http://127.0.0.1:5173"],
    args[1]?.split(","),
  );
}

// Explicit, additive local portfolio fixtures only. Never run by app startup or setup.
import assert from "node:assert/strict";
import { assertLocal, Database } from "../dist/database.js";
import { id, stable, time } from "../dist/common.js";
import {
  localReviews,
  publicInfo,
  reviewKeywords,
} from "../dist/review-options.js";
import samples from "./local-reviews.json" with { type: "json" };
assertLocal();
assert(localReviews());
assert.equal(process.argv[2], "--apply-local");
assert.equal(process.argv.length, 3);
const url = new URL(process.env.DATABASE_URL);
if (process.env.NODE_ENV === "development") {
  assert.equal(url.pathname, "/studyroom_local");
  assert.equal(url.host, "127.0.0.1:55432");
} else {
  assert.match(url.pathname, /^\/studyroom_test_[a-z0-9]+$/);
  assert.notEqual(url.port, "55432");
}
const db = new Database();
try {
  const result = await db.transaction(async (client) => {
    await client.query("select pg_advisory_xact_lock(85011)");
    const locations = (
      await client.query(
        `select b.data,s.manifest from branches b join seed_photo_sets s on s.branch=b.id and s.rolled_back is null
 where b.id=any($1::text[]) for share of b,s`,
        [Object.keys(samples)],
      )
    ).rows;
    assert.equal(locations.length, 20);
    const names = new Set(),
      texts = new Set(),
      dates = new Set();
    let inserted = 0;
    for (const { data: b, manifest } of locations) {
      assert.deepEqual(
        b.photos.map((x) => x.id),
        manifest.map((x) => x.id),
      );
      assert.equal(b.photos.length, 4);
      const rows = samples[b.id];
      assert(
        b.published &&
          publicInfo(b) !== b &&
          rows.length >= 8 &&
          rows.length <= 20,
        b.id,
      );
      const allowed = reviewKeywords(b);
      for (const [
        index,
        [at, nickname, rating, keywords, body],
      ] of rows.entries()) {
        const key = "portfolio-v1/" + b.id + "/" + index;
        assert.equal(time(Date.parse(at)), at);
        assert(Date.parse(at) < Date.now() && !dates.has(at));
        assert(nickname.trim() && !names.has(nickname));
        assert(
          body.trim() === body &&
            [...body].length >= 1 &&
            [...body].length <= 1000 &&
            !texts.has(body),
        );
        assert(
          !/가상|예시|데모|모의 지점|https?:|@|[0-9]{5}/.test(body + nickname),
        );
        assert(Number.isInteger(rating) && rating >= 1 && rating <= 5);
        assert(
          keywords.length <= 3 &&
            new Set(keywords).size === keywords.length &&
            keywords.every((k) => allowed.includes(k)),
          key,
        );
        dates.add(at);
        names.add(nickname);
        texts.add(body);
        const write = await client.query(
          `insert into reviews (id,branch,local_seed,rating,keywords,nickname,body,created_at)
 values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(local_seed) do nothing`,
          [id(), b.id, key, rating, keywords, nickname, body, at],
        );
        inserted += write.rowCount;
        if (!write.rowCount) {
          const old = (
            await client.query(
              "select branch,rating,keywords,nickname,body,created_at from reviews where local_seed=$1",
              [key],
            )
          ).rows[0];
          assert.equal(
            stable(old),
            stable({
              branch: b.id,
              rating,
              keywords,
              nickname,
              body,
              created_at: new Date(at).toISOString(),
            }),
            key,
          );
        }
      }
    }
    return {
      branches: locations.length,
      distinctBodies: texts.size,
      distinctNicknames: names.size,
      distinctTimes: dates.size,
      inserted,
    };
  });
  console.log(JSON.stringify(result));
} finally {
  await db.onModuleDestroy();
}

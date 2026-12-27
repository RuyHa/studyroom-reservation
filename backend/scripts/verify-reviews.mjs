// Public GETs only. Rebuild every aggregate from the paged, public source rows.
import assert from "node:assert/strict";
import { date } from "../dist/common.js";
import { ops, validateResult } from "../dist/contract.js";
import samples from "./local-reviews.json" with { type: "json" };

async function verify(base) {
  let requests = 0,
    pages = 0;
  async function get(task, path) {
    const r = await fetch(base + "/api/v1/branches" + path, {
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    assert.equal(r.status, 200);
    requests++;
    const data = await r.json();
    validateResult(
      ops.find((o) => o.id === task),
      data,
    );
    return data;
  }
  const all = await get("B01", "?limit=100");
  assert.equal(all.nextCursor, null);
  const seen = new Set();
  let matched = 0;
  const counts = {};
  for (const [branch, fixtures] of Object.entries(samples)) {
    const card = all.items.find((c) => c.id === branch);
    assert(card, branch);
    const detail = await get("B02", "/" + branch);
    assert.equal(card.address, detail.address);
    assert.equal(
      card.todayOpen,
      detail.closedDates.includes(date(Date.now()))
        ? null
        : (detail.week.find(
            (d) =>
              d.weekday ===
              (new Date(Date.now() + 9 * 3600000).getUTCDay() || 7),
          )?.open ?? null),
    );
    assert.equal(detail.photos.length, 4);
    assert(
      !/가상|예시|데모|모의/.test(
        [detail.address, detail.guide, ...detail.facilities].join(" "),
      ),
    );
    const rows = [];
    let cursor;
    do {
      const page = await get(
        "B03",
        "/" +
          branch +
          "/reviews" +
          (cursor ? "?cursor=" + encodeURIComponent(cursor) : ""),
      );
      pages++;
      assert(page.items.length <= 10);
      if (page.nextCursor) assert.equal(page.items.length, 10);
      for (const review of page.items) {
        assert(!seen.has(review.id));
        seen.add(review.id);
        assert(Date.parse(review.createdAt) <= Date.now());
        if (rows.length) assert(rows.at(-1).createdAt >= review.createdAt);
        rows.push(review);
      }
      cursor = page.nextCursor;
    } while (cursor);
    assert.deepEqual(rows.slice(0, 3), detail.recentReviews);
    const fixtureKeys = new Set(fixtures.map((row) => JSON.stringify(row)));
    for (const r of rows)
      if (
        fixtureKeys.delete(
          JSON.stringify([
            r.createdAt,
            r.nickname,
            r.rating,
            r.keywords,
            r.body,
          ]),
        )
      )
        matched++;
    assert.equal(fixtureKeys.size, 0, branch);
    const ratingCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
      votes = new Map(detail.reviewKeywords.map((keyword) => [keyword, 0]));
    let sum = 0;
    for (const review of rows) {
      ratingCounts[review.rating]++;
      sum += review.rating;
      assert.equal(new Set(review.keywords).size, review.keywords.length);
      for (const k of review.keywords) {
        assert(votes.has(k));
        votes.set(k, votes.get(k) + 1);
      }
    }
    const highlights = [...votes]
      .map(([keyword, count]) => ({ keyword, count }))
      .filter((h) => h.count)
      .sort((a, b) => b.count - a.count);
    const expected = {
      averageRating: Math.round((sum * 10) / rows.length) / 10,
      reviewCount: rows.length,
      ratingCounts,
      highlights,
    };
    assert.deepEqual(detail.reviewSummary, expected, branch);
    assert.deepEqual(card.reviewSummary, expected, branch);
    counts[branch] = rows.length;
  }
  console.log(
    JSON.stringify({
      base,
      requests,
      pages,
      counts,
      uniqueIds: seen.size,
      matched,
    }),
  );
}
for (const port of [3000, 5173]) await verify("http://127.0.0.1:" + port);

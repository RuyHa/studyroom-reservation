import {
  Context,
  type Data,
  conflict,
  found,
  id,
  invalid,
  sign,
  time,
} from "./common.js";
import { localReviews, reviewKeywords } from "./review-options.js";

// Fetch all rating/keyword buckets for the requested page in one round trip.
// Missing branches have a zero bucket for each rating, even on first publish.
export async function summaries(c: Context, branches: Data[]) {
  const rows = await c.rows(
    `select branch,rating,keywords,count(*)::int as n from reviews
 where branch=any($1::text[]) and (local_seed is null or $2)
 group by branch,rating,keywords`,
    [branches.map((b) => b.id), localReviews()],
  );
  const byId = new Map(
    branches.map((b) => [
      b.id,
      { counts: [0, 0, 0, 0, 0], votes: new Map<string, number>() },
    ]),
  );
  for (const row of rows) {
    const { counts, votes } = byId.get(row.branch)!;
    counts[row.rating - 1] += row.n;
    for (const k of row.keywords) votes.set(k, (votes.get(k) ?? 0) + row.n);
  }
  return branches.map((b) => {
    const { counts, votes } = byId.get(b.id)!;
    const reviewCount = counts.reduce((n, x) => n + x, 0);
    const total = counts.reduce((n, x, i) => n + x * (i + 1), 0);
    const order = reviewKeywords(b);
    // Former options may have been retired by a facility change.
    const retired = [...votes.keys()].filter((k) => !order.includes(k)).sort();
    const highlights = [...order, ...retired]
      .filter((k) => votes.has(k))
      .map((keyword) => ({ keyword, count: votes.get(keyword)! }))
      .sort((a, b) => b.count - a.count);
    return {
      reviewCount,
      averageRating: reviewCount
        ? Math.round((total * 10) / reviewCount) / 10
        : null,
      ratingCounts: Object.fromEntries(counts.map((n, i) => [i + 1, n])),
      highlights,
    };
  });
}
const fields = "id,rating,keywords,nickname,body,created_at";
function review(r: Data) {
  return {
    id: r.id,
    rating: r.rating,
    keywords: r.keywords,
    nickname: r.nickname,
    body: r.body,
    createdAt: time(+r.created_at),
  };
}
export async function latest(
  c: Context,
  branch: string,
  limit: number,
  cursor?: string,
) {
  const encode = (key: string) => key + "." + sign("B03|" + branch + "|" + key);
  let after: string | null = null;
  if (cursor) {
    after = cursor.split(".")[0];
    if (!/^[0-9a-f-]{36}$/.test(after) || cursor !== encode(after))
      invalid("query.cursor");
  }
  const rows = await c.rows(
    `select ${fields} from reviews
 where branch=$1 and (local_seed is null or $2)
 and ($3::uuid is null or (created_at,id)<(select created_at,id from reviews where id=$3 and branch=$1 and (local_seed is null or $2)))
 order by created_at desc,id desc limit $4`,
    [branch, localReviews(), after, limit + 1],
  );
  const items = rows.slice(0, limit).map(review);
  return {
    items,
    nextCursor: rows.length > limit ? encode(items.at(-1)!.id) : null,
  };
}
export async function reviewTarget(c: Context) {
  return found(
    await c.one(
      `select b.data, g.data as location from bookings b
 join branches g on g.id=b.branch where b.uid=$1 and b.id=$2 and (g.data->>'published')::boolean
 for share of g,b`,
      [c.uid, c.path.bookingId],
    ),
  );
}
export async function publishReview(c: Context, b: Data) {
  const { rating, keywords, body } = c.body;
  const allowed = reviewKeywords(b);
  if (!keywords.every((k: string) => allowed.includes(k)))
    invalid("body.keywords", "INVALID_REVIEW");
  const nickname = "독서가 " + id().slice(0, 6);
  const row = await c.one(
    `insert into reviews(id,branch,booking,rating,keywords,nickname,body,created_at)
 values($1,$2,$3,$4,$5,$6,$7,$8) on conflict(booking) do nothing returning ${fields}`,
    [
      id(),
      b.id,
      c.path.bookingId,
      rating,
      keywords,
      nickname,
      body.trim(),
      new Date(c.now),
    ],
  );
  if (!row) conflict("REVIEW_ALREADY_EXISTS");
  return { review: review(row), reviewSummary: (await summaries(c, [b]))[0] };
}

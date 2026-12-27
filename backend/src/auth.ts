import { PasswordHasher } from "@nestjs/authentication";
import {
  Context,
  hash,
  sign,
  token,
  fail,
  invalid,
  id,
  hour,
  day,
  time,
  type Account,
} from "./common.js";
const hasher = new PasswordHasher();
export async function session(c: Context, role: string) {
  const row = await c.one(
    "update sessions s set touched=$2 from accounts a where s.uid=a.id and s.hash=$1 and s.issued>$3 and s.touched>$4 returning a.id,a.email,a.verified,a.role",
    [
      hash(c.cookie),
      new Date(c.now),
      new Date(c.now - day),
      new Date(c.now - hour / 2),
    ],
  );
  if (!row) fail(401, "SESSION_REQUIRED");
  if (
    (role === "회원" && (row.role !== "MEMBER" || !row.verified)) ||
    (role === "관리자" && row.role !== "ADMIN")
  )
    fail(403, "FORBIDDEN");
  c.user = row as Account;
}
async function limit(c: Context, key: string, ms: number, max: number) {
  const subject = sign(key);
  const hits = await c.rows(
    "select at_time from attempts where subject=$1 and at_time>$2 order by at_time",
    [subject, new Date(c.now - ms)],
  );
  if (hits.length >= max)
    fail(429, "RATE_LIMITED", {
      retryAfterSec: Math.max(
        1,
        Math.ceil((+hits[0].at_time + ms - c.now) / 1000),
      ),
    });
  return {
    hit: () =>
      c.rows("insert into attempts values($1,$2)", [subject, new Date(c.now)]),
    merged: hits.length && c.now - Number(hits.at(-1)!.at_time) < 5000,
  };
}
export async function auth(c: Context) {
  const { password, terms, privacy } = c.body,
    email = c.body.email?.toLowerCase();
  if (c.task === "H06") return c.user;
  if (c.task === "H07") {
    await c.rows("delete from sessions where hash=$1", [hash(c.cookie)]);
    c.clear = true;
    return;
  }
  if (c.task === "H05") {
    const gate = await limit(c, "login:" + email, hour / 4, 5);
    const row = await c.one(
      "select id,email,verified,role,password from accounts where email=$1",
      [email],
    );
    if (!(await hasher.verify(password, row?.password))) {
      await gate.hit();
      fail(401, "BAD_CREDENTIALS");
    }
    if (!row.verified) fail(403, "EMAIL_UNVERIFIED");
    if (row.role !== c.body.target) fail(403, "FORBIDDEN");
    if (c.cookie)
      await c.rows("delete from sessions where hash=$1", [hash(c.cookie)]);
    c.sid = token();
    await c.rows("insert into sessions values($1,$2,$3,$3)", [
      hash(c.sid),
      row.id,
      new Date(c.now),
    ]);
    delete row.password;
    return { account: row };
  }
  if (
    ["H01", "H09"].includes(c.task) &&
    ([...password].length < 8 || [...password].length > 64)
  )
    invalid("body.password", "WEAK_PASSWORD");
  if (["H02", "H04", "H09"].includes(c.task)) {
    const purpose =
      c.task === "H04" ? c.body.purpose : c.task === "H02" ? "VERIFY" : "RESET";
    const link = await c.one(
      "select * from links where hash=$1 and purpose=$2 and expires>$3 for update",
      [hash(c.body.token), purpose, new Date(c.now)],
    );
    if (!link) fail(410, "LINK_INVALID");
    if (c.task === "H04") return { expiresAt: time(+link.expires) };
    await c.rows("delete from links where hash=$1", [link.hash]);
    if (purpose === "VERIFY")
      await c.rows("update accounts set verified=true where id=$1", [link.uid]);
    else {
      await c.rows("update accounts set password=$1 where id=$2", [
        await hasher.hash(password),
        link.uid,
      ]);
      await c.rows("delete from sessions where uid=$1", [link.uid]);
    }
    return;
  }
  if (c.task === "H01" && (!terms || !privacy))
    invalid(!terms ? "body.terms" : "body.privacy", "CONSENT_REQUIRED");
  const purpose = c.task === "H08" ? "RESET" : "VERIFY";
  const gate = await limit(c, "mail:" + purpose + ":" + email, hour, 3);
  if (c.task === "H01") {
    const consent = {
      terms: { version: "1", at: c.at },
      privacy: { version: "1", at: c.at },
    };
    await c.rows(
      "insert into accounts(id,email,password,role,consent) values($1,$2,$3,'MEMBER',$4) on conflict(email) do nothing",
      [id(), email, await hasher.hash(password), consent],
    );
  }
  await gate.hit();
  const account = await c.one(
    "select id from accounts where email=$1 and verified=$2",
    [email, purpose === "RESET"],
  );
  if (
    account &&
    (!gate.merged ||
      !(await c.one(
        "select 1 from links where uid=$1 and purpose=$2 and expires>$3",
        [account.id, purpose, new Date(c.now)],
      )))
  ) {
    const event = id(),
      digest = hash(sign("link:" + event));
    await c.rows(
      "insert into links values($1,$2,$3,$4) on conflict(uid,purpose) do update set hash=excluded.hash,expires=excluded.expires",
      [
        digest,
        account.id,
        purpose,
        new Date(c.now + (purpose === "RESET" ? hour / 2 : day)),
      ],
    );
    await c.rows(
      "insert into mail(id,uid,kind,event,payload,due,rev) values($1,$2,$3,$4,$5,$6,$7)",
      [id(), account.id, purpose, event, { digest }, new Date(c.now), id()],
    );
  }
  return { accepted: true };
}

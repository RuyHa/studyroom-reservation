import pg from "pg";
import { sign } from "../dist/common.js";
import { assertLocal } from "../dist/database.js";
assertLocal();
const [email, kind] = process.argv.slice(2);
if (
  process.env.NODE_ENV !== "development" ||
  !email?.endsWith(".test") ||
  !["VERIFY", "RESET", "BOOKING"].includes(kind)
)
  throw Error(
    "개발 전용 .test 이메일과 VERIFY, RESET, BOOKING 중 한 종류를 지정하세요.",
  );
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  const { rows } = await db.query(
    `select m.event,m.payload from mail m join accounts a on a.id=m.uid
 where a.email=$1 and m.kind=$2 and m.state='SENT'
 and (m.kind='BOOKING' or exists(select 1 from links where hash=m.payload->>'digest' and expires>now()))
 order by due desc limit 1`,
    [email.toLowerCase(), kind],
  );
  if (!rows.length) console.log("현재 유효한 메일 없음");
  else if (kind === "BOOKING") console.log(rows[0].payload);
  else if (!process.stdout.isTTY)
    throw Error("링크는 로컬 대화형 터미널에서만 확인할 수 있습니다.");
  else
    console.log(
      "http://127.0.0.1:5173/#" +
        kind.toLowerCase() +
        "?token=" +
        sign("link:" + rows[0].event),
    );
} finally {
  await db.end();
}

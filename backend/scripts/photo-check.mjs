import pg from "pg";
import { readFileSync } from "node:fs";
import { hash } from "../dist/common.js";
import { assertLocal } from "../dist/database.js";
assertLocal();
const [actor, branch, request, file] = process.argv.slice(2);
if (!actor || !branch || !request || !file)
  throw Error("actorId branchId requestId localImagePath");
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query("begin read only");
  const { rows } = await db.query(
    `select photo,actor,branch,request_id,registered,connected,removed,cleanup,
 digest=$4 as same_bytes from photo_log where actor=$1 and branch=$2 and request_id=$3`,
    [actor, branch, request, hash(readFileSync(file))],
  );
  console.log(
    rows.length === 1 && rows[0].same_bytes ? rows[0] : "처리 확인 중",
  );
} finally {
  await db.query("rollback");
  await db.end();
}

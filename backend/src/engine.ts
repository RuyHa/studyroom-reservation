import { reviewTarget } from "./reviews.js";
import { Injectable } from "@nestjs/common";
import { Database, Clock } from "./database.js";
import {
  Context,
  fail,
  hash,
  Problem,
  stable,
  conflict,
  day,
  invalid,
  type Data,
} from "./common.js";
import { purchases } from "./purchases.js";
import { management, operations } from "./management.js";
import { office } from "./office.js";
import { failures } from "./mail.js";
import { reports } from "./reports.js";
import { auth, session } from "./auth.js";
import { browse } from "./branches.js";
import { bookings } from "./bookings.js";
import { wallet } from "./ledger.js";
import { inputs, validateResult, type Operation } from "./contract.js";
async function execute(c: Context): Promise<any> {
  switch (c.task[0]) {
    case "H":
      return auth(c);
    case "B":
      return browse(c);
    case "R":
      return bookings(c);
    case "W":
      return wallet(c);
    case "P":
      return purchases(c);
    case "M":
      return management(c);
    case "X":
      return operations(c);
    case "G":
      return office(c);
    case "S":
      return reports(c);
    case "N":
      return failures(c);
    default:
      fail(503, "UNAVAILABLE");
  }
}
export type Reply = {
  status: number;
  rid: string;
  value?: any;
  sid?: string;
  clear?: boolean;
};
@Injectable()
export class Engine {
  constructor(
    readonly store: Database,
    readonly clock: Clock,
  ) {}
  async authorize(op: Operation, cookie: string) {
    if (op.role === "공개") return;
    if (!cookie) fail(401, "SESSION_REQUIRED");
    const now = this.clock.now();
    const row = (
      await this.store.pool.query(
        "select a.role,a.verified from sessions s join accounts a on a.id=s.uid where s.hash=$1 and s.issued>$2 and s.touched>$3",
        [hash(cookie), new Date(now - day), new Date(now - 1800000)],
      )
    ).rows[0];
    if (!row) fail(401, "SESSION_REQUIRED");
    if (
      (op.role === "회원" && (row.role !== "MEMBER" || !row.verified)) ||
      (op.role === "관리자" && row.role !== "ADMIN")
    )
      fail(403, "FORBIDDEN");
  }
  async run(
    op: Operation,
    rid: string,
    path: Data,
    q: Data,
    body: Data,
    cookie: string,
    key?: string,
    file?: Express.Multer.File,
  ): Promise<Reply> {
    return this.store.transaction(async (db) => {
      const c = new Context(
        db,
        this.clock.now(),
        op.id,
        rid,
        null!,
        path,
        q,
        body,
        cookie,
        file,
      );
      // An independent nonblocking lock identifies an in-flight retry even before
      // the writer acquires the domain lock. Recheck access while holding the latter.
      let digest = "",
        fingerprint = "";
      if (op.key) {
        if (!key || !/^[^\s,]+$/.test(key)) invalid("header.Idempotency-Key");
        const u = await c.one("select uid from sessions where hash=$1", [
          hash(cookie),
        ]);
        if (!u) fail(401, "SESSION_REQUIRED");
        digest = hash(stable([u.uid, op.id, path, key]));
        fingerprint = hash(file ? file.buffer : stable(body));
        if (
          !(
            await c.one(
              "select pg_try_advisory_xact_lock(hashtextextended($1,0)) as ok",
              [digest],
            )
          ).ok
        )
          conflict("IN_PROGRESS", { retryAfterSec: 1 });
      }
      // Single ordered admission for multi-branch pass cascades in this MVP.
      await db.query("select pg_advisory_xact_lock(85011)");
      c.now = this.clock.now();
      if (op.role !== "공개") await session(c, op.role);
      inputs(op, q, body, path);
      if (op.role === "관리자")
        await c.rows(
          "insert into audit(actor,task,target,rid,at_time,evidence) values($1,$2,$3,$4,$5,$6)",
          [
            c.uid,
            c.task,
            {
              ...path,
              branchId: path.branchId ?? q.branchId,
              memberId: path.memberId ?? q.memberId,
            },
            rid,
            new Date(c.now),
            {
              reason: body.reason,
              consulted: body.consulted,
              faultConfirmed: body.faultConfirmed,
              amount: body.amount,
              previewId: body.previewId,
            },
          ],
        );
      if (digest) {
        const old = await c.one("select * from outcomes where hash=$1", [
          digest,
        ]);
        if (old && c.now - Number(old.finished) < 31 * day) {
          // A previously successful reply cannot bypass a subsequent unpublish.
          if (op.id === "R07") await reviewTarget(c);
          if (c.now - Number(old.finished) >= day) conflict("KEY_EXPIRED");
          if (old.fingerprint !== fingerprint) conflict("KEY_REUSED");
          return { status: old.status, rid: old.rid, value: old.result };
        }
        if (old) await c.rows("delete from outcomes where hash=$1", [digest]);
      }
      await db.query("savepoint business");
      let status = op.status,
        value;
      try {
        value = await execute(c);
        validateResult(op, value);
      } catch (e) {
        if (!(e instanceof Problem) || e.status >= 500) throw e;
        if (e.code !== "BAD_CREDENTIALS")
          await db.query("rollback to business");
        value = e.body(rid);
        status = e.status;
      }
      if (digest && status !== 429) {
        const finished = new Date(this.clock.now());
        await c.rows("insert into outcomes values($1,$2,$3,$4,$5,$6)", [
          digest,
          fingerprint,
          status,
          value,
          rid,
          finished,
        ]);
        if (op.id === "G03" && status === 201) {
          await c.rows("update photos set created=$1 where id=$2", [
            finished,
            value.id,
          ]);
          await c.rows("update photo_log set registered=$1 where photo=$2", [
            finished,
            value.id,
          ]);
        }
      }
      return { rid, status, value, sid: c.sid, clear: c.clear };
    });
  }
}

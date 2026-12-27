import { Injectable } from "@nestjs/common";
import { Clock, Database } from "./database.js";
import { Context, id, time, found, conflict, day } from "./common.js";
import { uploadDir } from "./office.js";
import { rm, readdir, stat } from "node:fs/promises";
export async function failures(c: Context) {
  if (c.task === "N01") {
    const rows = await c.rows(
      "select id,kind,failed,attempts,rev from mail where state='FAILED' order by failed desc,id",
    );
    return c.page(
      rows.map(({ failed, ...x }) => ({
        ...x,
        failedAt: time(+failed),
        resendable: x.kind === "BOOKING",
      })),
    );
  }
  const m = found(
    await c.one("select * from mail where id=$1 for update", [
      c.path.failureId,
    ]),
  );
  if (
    m.kind !== "BOOKING" ||
    m.state !== "FAILED" ||
    !(await c.one("select id from bookings where id=$1 and uid=$2", [
      m.payload.bookingId,
      m.uid,
    ]))
  )
    conflict("NOT_RESENDABLE");
  if (m.rev !== c.body.rev) conflict();
  await c.rows("update mail set state='REQUEUED',rev=$2 where id=$1", [
    m.id,
    id(),
  ]);
  await c.rows(
    "insert into mail(id,uid,kind,event,payload,due,rev) values($1,$2,'BOOKING',$3,$4,$5,$6)",
    [id(), m.uid, "retry:" + m.id, m.payload, new Date(c.now), id()],
  );
  return { accepted: true };
}
@Injectable()
export class LocalDelivery {
  // No network transport. SENT is the local inbox, never an SMTP delivery.
  accept() {
    return true;
  }
}
@Injectable()
export class Maintenance {
  timer?: NodeJS.Timeout;
  running?: Promise<void>;
  constructor(
    readonly store: Database,
    readonly clock: Clock,
    readonly mail: LocalDelivery,
  ) {}
  onApplicationBootstrap() {
    if (process.env.NODE_ENV !== "test")
      this.timer = setInterval(() => {
        if (!this.running)
          this.running = this.tick()
            .catch(() => console.error('{"event":"maintenance_failed"}'))
            .finally(() => {
              this.running = undefined;
            });
      }, 3000);
  }
  async beforeApplicationShutdown() {
    clearInterval(this.timer);
    await this.running;
  }
  async tick() {
    await this.store.transaction(async (db) => {
      await db.query("select pg_advisory_xact_lock(85011)");
      const t = this.clock.now(),
        now = new Date(t);
      const queue = (
        await db.query(
          "select * from mail where state='PENDING' and due<=$1 order by due limit 100 for update",
          [now],
        )
      ).rows;
      for (const m of queue) {
        if (
          m.kind !== "BOOKING" &&
          !(
            await db.query("select 1 from links where hash=$1 and expires>$2", [
              m.payload.digest,
              now,
            ])
          ).rowCount
        ) {
          await db.query("update mail set state='VOID' where id=$1", [m.id]);
          continue;
        }
        const ok = this.mail.accept(),
          delay = [1, 5, 30][m.attempts],
          failed = !ok && !delay;
        await db.query(
          "update mail set attempts=attempts+1,state=$1,due=$2,failed=$3,rev=$4 where id=$5",
          [
            ok ? "SENT" : failed ? "FAILED" : "PENDING",
            new Date(t + (delay ?? 0) * 60000),
            failed ? now : null,
            id(),
            m.id,
          ],
        );
      }
      for (const sql of [
        "delete from attempts where at_time<=$1-interval '1 hour'",
        "delete from sessions where touched<=$1-interval '30 minutes' or issued<=$1-interval '24 hours'",
        "delete from links where expires<=$1",
        "delete from snapshots where expires<=$1",
        "delete from outcomes where finished<=$1-interval '31 days'",
        "update outcomes set result=null,fingerprint=null,status=null,rid=null where finished<=$1-interval '24 hours' and status is not null",
      ]) {
        await db.query(sql.replaceAll("$1", "$1::timestamptz"), [now]);
      }
      await db.query(
        "with gone as (delete from photos where not linked and created<=$1 returning id) update photo_log set removed=$2,cleanup='EXPIRED' where photo in(select id from gone)",
        [new Date(t - day), now],
      );
      const files = (await db.query("select file from discarded_files")).rows;
      for (const { file } of files)
        if (
          file.startsWith(uploadDir() + "/") &&
          /^[a-f0-9-]+\.webp$/.test(file.slice(uploadDir().length + 1))
        ) {
          await rm(file, { force: true });
          await db.query("delete from discarded_files where file=$1", [file]);
        }
      // Recover orphaned local files after an interrupted or rolled-back upload.
      const dir = uploadDir();
      for (const name of await readdir(dir).catch(() => [])) {
        if (!/^[a-f0-9-]+\.webp$/.test(name)) continue;
        const file = dir + "/" + name;
        if (
          (await stat(file)).mtimeMs < t - day &&
          !(await db.query("select 1 from photos where file=$1", [file]))
            .rowCount
        )
          await rm(file, { force: true });
      }
    });
  }
}

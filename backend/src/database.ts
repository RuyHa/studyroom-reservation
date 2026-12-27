import { Injectable } from "@nestjs/common";
import pg from "pg";
import { readFileSync, readdirSync } from "node:fs";
import { hash } from "./common.js";
@Injectable()
export class Clock {
  now() {
    return Date.now();
  }
}
@Injectable()
export class Database {
  pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 3000,
    statement_timeout: 15000,
    max: 16,
  });
  constructor() {
    this.pool.on("error", () =>
      console.error('{"event":"database unavailable"}'),
    );
  }
  async onModuleDestroy() {
    await this.pool.end();
  }
  async transaction<T>(work: (db: pg.PoolClient) => Promise<T>) {
    const db = await this.pool.connect();
    try {
      await db.query("begin");
      const val = await work(db);
      await db.query("commit");
      return val;
    } catch (error) {
      await db.query("rollback");
      throw error;
    } finally {
      db.release();
    }
  }
  async migrate() {
    await this.transaction(async (db) => {
      await db.query("select pg_advisory_xact_lock(85010)");
      await db.query(
        "create table if not exists migrations(name text primary key,digest text not null)",
      );
      for (const file of readdirSync("migrations")
        .filter((f) => f.endsWith(".sql"))
        .sort()) {
        const sql = readFileSync("migrations/" + file, "utf8");
        const old = (
          await db.query("select digest from migrations where name=$1", [file])
        ).rows[0];
        if (old) {
          if (old.digest !== hash(sql))
            throw Error("Migration changed: " + file);
          continue;
        }
        await db.query(sql);
        await db.query("insert into migrations values($1,$2)", [
          file,
          hash(sql),
        ]);
      }
    });
  }
}
export function assertLocal() {
  const url = new URL(process.env.DATABASE_URL!);
  const isolated =
    process.env.NODE_ENV === "test" &&
    /^studyroom-mvp-test-[a-f0-9]{48}$/.test(process.env.DB_CONTAINER ?? "") &&
    /^\/studyroom_test_[a-z0-9]+$/.test(url.pathname) &&
    url.hostname === "127.0.0.1" &&
    Number(url.port) > 1024;
  if (
    (!isolated && url.host !== "127.0.0.1:55432") ||
    !/^\/studyroom_(local|test_[a-z0-9]+)$/.test(url.pathname) ||
    url.search ||
    !process.env.DB_CONTAINER?.startsWith("studyroom-mvp-")
  )
    throw Error("Dedicated local DB required");
}

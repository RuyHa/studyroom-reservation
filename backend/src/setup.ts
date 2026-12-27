import { PasswordHasher } from "@nestjs/authentication";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { Database, assertLocal } from "./database.js";
import { token, id } from "./common.js";
import { branches, duplicates, prepare, recheck } from "./seed-images.js";
import { names, install, publish } from "./seed-store.js";
import { regions } from "./office.js";
assertLocal();
const db = new Database();
async function seed() {
  if (process.env.NODE_ENV === "production") throw Error("No production seed");
  if ((await db.pool.query("select 1 from accounts limit 1")).rowCount) return;
  if (process.argv.slice(2).join(" ") !== "--seed-v2")
    throw Error("Empty database. Explicit --seed-v2 required.");
  const { entries, report } = await prepare(branches);
  duplicates(
    entries.map((x) => x.asset),
    report,
  );
  if (report.warnings.length) console.warn(JSON.stringify(report.warnings));
  if (report.errors.length) throw Error(report.errors.join("\n"));
  const batch = id();
  mkdirSync(".local", { recursive: true, mode: 0o700 });
  const path = ".local/accounts.json";
  if (!existsSync(path))
    writeFileSync(
      path,
      JSON.stringify(
        ["member", "second", "admin"].map((name) => ({
          email: name + "@studyroom.test",
          password: token().slice(0, 20),
          target: name === "admin" ? "ADMIN" : "MEMBER",
        })),
        null,
        2,
      ),
      { flag: "wx", mode: 0o600 },
    );
  const accounts = JSON.parse(readFileSync(path, "utf8"));
  const hasher = new PasswordHasher();
  await publish(db, async (client, paths) => {
    if ((await client.query("select 1 from accounts limit 1")).rowCount) return;
    for (const a of accounts) {
      const uid = id(),
        amount = a.target === "MEMBER" ? 300000 : 0;
      await client.query(
        "insert into accounts(id,email,password,role,verified,balance) values($1,$2,$3,$4,true,$5)",
        [uid, a.email, await hasher.hash(a.password), a.target, amount],
      );
      for (let n = 100000; n <= amount; n += 100000)
        await client.query(
          "insert into ledger(id,uid,kind,delta,balance,at_time) values($1,$2,'TOPUP',100000,$3,clock_timestamp())",
          [id(), uid, n],
        );
    }
    const coords = [
      [37.5, 127.03],
      [37.55, 126.92],
      [37.2, 127.1],
      [37.45, 126.7],
      [37.75, 128.89],
      [36.64, 127.49],
      [36.8, 127.15],
      [36.35, 127.38],
      [36.48, 127.29],
      [35.82, 127.15],
      [34.95, 127.49],
      [35.16, 126.85],
      [35.85, 129.22],
      [35.23, 128.68],
      [35.87, 128.6],
      [35.54, 129.31],
      [35.18, 129.08],
      [33.5, 126.53],
      [37.26, 127.02],
      [37.51, 127.1],
    ];
    for (const [i, name] of names.entries()) {
      const branch = "b" + (i + 1),
        region = [regions[0], ...regions, "경기", "서울"][i];
      const seats = Array.from({ length: 12 }, (_, n) => ({
        id: branch + "s" + (n + 1),
        label: "ABC"[Math.floor(n / 4)] + ((n % 4) + 1),
        features: [
          ["LAPTOP", "PARTITION"],
          ["PARTITION"],
          ["GROUP"],
          [],
          ["LAPTOP"],
        ][n % 5],
        x: 0.14 + (n % 4) * 0.24,
        y: 0.2 + Math.floor(n / 4) * 0.3,
      })).map((s) => ({ ...s, x: +s.x.toFixed(2), y: +s.y.toFixed(2) }));
      const week = Array.from({ length: 7 }, (_, d) => ({
        weekday: d + 1,
        ...(i % 3 === 0
          ? { mode: "ALL_DAY", open: "00:00", close: "00:00", nextDay: true }
          : i % 3 === 1
            ? { mode: "HOURS", open: "08:00", close: "23:00", nextDay: false }
            : { mode: "HOURS", open: "10:00", close: "02:00", nextDay: true }),
      }));
      const data = {
        id: branch,
        region,
        name: name + "점",
        address: region + " " + name + " 예시로 " + (i + 1) + " (가상 지점)",
        lat: coords[i][0],
        lng: coords[i][1],
        facilities: ["Wi-Fi", "콘센트", "정수기"],
        guide: "가상 독서실입니다. 컴퓨터는 제공하지 않습니다.",
        policy: "시작 전 취소 시 포인트 전액 반환",
        week,
        seats,
        photos: [] as { id: string; url: string }[],
        rev: id(),
        published: true,
        stops: [],
        closedDates: [],
      };
      await client.query(
        "insert into branches values($1,$2,clock_timestamp())",
        [branch, data],
      );
      data.photos = await install(client, paths, batch, branch, entries, null);
      await client.query("update branches set data=$2 where id=$1", [
        branch,
        data,
      ]);
      await client.query(
        "insert into branch_versions(branch,since,config) values($1,'2000-01-01',$2)",
        [branch, data],
      );
    }
    await recheck(entries);
  });
}
try {
  await db.migrate();
  if (!process.argv.includes("--migrate-only")) await seed();
  console.log("Local migration complete");
} finally {
  await db.onModuleDestroy();
}

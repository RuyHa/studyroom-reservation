// Local-only, additive fixture. No app startup, migrations, test DB, or service calls.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import { PasswordHasher } from "@nestjs/authentication";
import pg from "pg";
import { assertLocal } from "../dist/database.js";
import {
  Context,
  hash,
  id,
  sign,
  stable,
  time,
  token,
} from "../dist/common.js";
import { state } from "../dist/bookings.js";
import { management } from "../dist/management.js";
import { reports } from "../dist/reports.js";
import { ops, validateResult } from "../dist/contract.js";
import { countBy, emails, generate, validate } from "./demo137-plan.mjs";

const target = "studyroom-mvp-c0f9d884";
const cluster = "7723718295585464358";
const path = ".local/demo137.json";
const tableNames = ["accounts", "passes", "bookings", "ledger"];
const otherTables = [
  "attempts",
  "audit",
  "branch_versions",
  "branches",
  "discarded_files",
  "links",
  "mail",
  "migrations",
  "outcomes",
  "photo_log",
  "photos",
  "reviews",
  "seed_photo_originals",
  "seed_photo_sets",
  "sessions",
  "snapshots",
];
const all = [...tableNames, ...otherTables].sort();
const [mode = "--plan", confirmation, ...extra] = process.argv.slice(2);
const restore = mode === "--restore-local";
const preview = mode === "--preview-restore";
const apply = mode === "--apply-local";
const counts = (plan) =>
  Object.fromEntries(tableNames.map((k) => [k, plan[k].length]));
const ids = (plan) =>
  Object.fromEntries(
    tableNames.map((k) => [k, plan[k].map((row) => row.id).sort()]),
  );
const digest = (rows) => hash(stable(rows));
let stage = "local guard";

function guard() {
  assert(!extra.length && (restore ? !!confirmation : !confirmation));
  assert(
    [
      "--plan",
      "--apply-local",
      "--preview-restore",
      "--restore-local",
    ].includes(mode),
  );
  assertLocal();
  const url = new URL(process.env.DATABASE_URL);
  assert(
    process.env.NODE_ENV === "development" &&
      process.env.DB_CONTAINER === target &&
      process.env.APP_SECRET,
  );
  assert(
    ["postgres:", "postgresql:"].includes(url.protocol) &&
      url.host === "127.0.0.1:55432" &&
      url.pathname === "/studyroom_local" &&
      !url.search &&
      !url.hash,
  );
  const local = lstatSync(".local");
  assert(
    local.isDirectory() &&
      local.uid === process.getuid() &&
      !(local.mode & 0o077),
  );
  const docker = (...args) =>
    execFileSync("docker", args, {
      encoding: "utf8",
      timeout: 5000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  assert(
    !process.env.DOCKER_HOST &&
      docker(
        "context",
        "inspect",
        "--format",
        "{{.Endpoints.docker.Host}}",
      ).startsWith("unix:///"),
  );
  const info = docker(
    "inspect",
    "--format",
    "{{.State.Running}} {{.Config.Image}} {{json .NetworkSettings.Ports}}",
    target,
  );
  assert.equal(
    info,
    'true postgres:17 {"5432/tcp":[{"HostIp":"127.0.0.1","HostPort":"55432"}]}',
  );
}

async function verifyTarget(db) {
  const {
    rows: [r],
  } =
    await db.query(`select current_database() as db,current_setting('server_version_num')::int as version,
 (pg_control_system()).system_identifier::text as cluster,inet_server_port() port,clock_timestamp() as at`);
  assert(
    r.db === "studyroom_local" &&
      r.cluster === cluster &&
      r.port === 5432 &&
      Math.floor(r.version / 10000) === 17,
  );
  assert(Math.abs(+r.at - Date.now()) < 5000);
  const files = readdirSync("migrations")
    .filter((f) => f.endsWith(".sql"))
    .sort();
  assert.deepEqual(files, ["001.sql", "002.sql", "003.sql", "004.sql"]);
  assert.deepEqual(
    (await db.query("select name,digest from migrations order by name")).rows,
    files.map((name) => ({
      name,
      digest: hash(readFileSync("migrations/" + name)),
    })),
  );
  const schema = await db.query(
    "select relname from pg_class where relnamespace='public'::regnamespace and relkind in ('r','p','f')",
  );
  assert.deepEqual(schema.rows.map((r) => r.relname).sort(), all);
  return +r.at;
}

async function transaction(db, write, work) {
  await db.query(
    write ? "begin" : "begin isolation level repeatable read read only",
  );
  try {
    await db.query("set local search_path=pg_catalog,public");
    await db.query("set local time zone 'UTC'");
    await db.query("set local lock_timeout='3s'");
    if (write) {
      await db.query("select pg_advisory_xact_lock(85011)");
      // Also exclude non-app writers during dependency and preservation checks.
      await db.query(
        "lock table " + all.join(",") + " in share row exclusive mode",
      );
    }
    const now = await verifyTarget(db);
    const result = await work(now);
    await db.query(write ? "commit" : "rollback");
    return result;
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}

async function source(db) {
  const locations = new Map();
  const versions = (
    await db.query(
      "select branch,since,config from branch_versions order by since,seq",
    )
  ).rows;
  for (const b of (
    await db.query("select id,created,data from branches order by id")
  ).rows) {
    const history = versions.filter((v) => v.branch === b.id);
    assert.deepEqual(history.at(-1).config, b.data);
    locations.set(b.id, { created: b.created, versions: history });
  }
  assert.equal(locations.size, 20);
  const existing = (
    await db.query(
      "select uid,branch,seat,starts,ends from bookings order by id",
    )
  ).rows;
  return { locations, existing };
}

async function prepare(db, now) {
  assert(!existsSync(path) && !preview && !restore);
  const roles = (await db.query("select role,email from accounts")).rows;
  assert.deepEqual(
    countBy(roles, (r) => r.role),
    { ADMIN: 1, MEMBER: 3 },
  );
  assert(!roles.some((u) => u.email.toLowerCase().startsWith("demo137-")));
  const sizes = await db.query(
    "select (select count(*)::int from passes) passes,(select count(*)::int from ledger) ledger",
  );
  assert.deepEqual(sizes.rows[0], { passes: 4, ledger: 27 });
  const { locations, existing } = await source(db);
  assert.equal(existing.length, 13);
  const plan = await generate(now, locations, existing);
  validate(plan, now, locations, existing);
  return plan;
}

async function passwords() {
  const hasher = new PasswordHasher(),
    result = [],
    seen = new Set();
  for (const email of emails) {
    const plain = token();
    assert(plain.length >= 8 && plain.length <= 64 && !seen.has(hash(plain)));
    seen.add(hash(plain));
    const encoded = await hasher.hash(plain);
    assert(await hasher.verify(plain, encoded));
    result.push({ email, encoded });
  }
  return result;
}

// Stable PostgreSQL JSON retains sub-millisecond timestamps and pass sequence numbers.
// Store only fingerprints, never source rows. Check references outside the exact IDs.
async function snapshot(db, keys) {
  const refs = [
    ...Object.values(keys).flat(),
    ...emails,
    ...emails.flatMap((e) =>
      ["login:", "mail:VERIFY:", "mail:RESET:"].map((p) => sign(p + e)),
    ),
  ];
  const preserved = {},
    prints = {};
  for (const table of all) {
    const own = new Set(keys[table] ?? []);
    const rows =
      table === "seed_photo_originals"
        ? (
            await db.query(
              "select digest || encode(sha256(bytes),'hex') as body from seed_photo_originals",
            )
          ).rows
        : (
            await db.query(
              `select ${tableNames.includes(table) ? "t.id," : ""} to_jsonb(t)::text as body from ${table} t`,
            )
          ).rows;
    const fingerprints = [];
    if (tableNames.includes(table)) prints[table] = {};
    for (const { id, body } of rows) {
      if (own.has(id)) prints[table][id] = hash(body);
      else {
        if (table === "accounts")
          assert(!JSON.parse(body).email.toLowerCase().startsWith("demo137-"));
        if (table !== "seed_photo_originals")
          assert(
            !refs.some((ref) => body.includes(ref)),
            "dependency: " + table,
          );
        fingerprints.push(hash(body));
      }
    }
    preserved[table] = {
      count: fingerprints.length,
      digest: digest(fingerprints.sort()),
    };
  }
  return { preserved, prints };
}

function loadManifest() {
  const stat = lstatSync(path);
  assert(
    stat.isFile() && stat.uid === process.getuid() && !(stat.mode & 0o077),
  );
  const { payload, mac } = JSON.parse(readFileSync(path, "utf8"));
  assert(
    mac === sign(stable(payload)) &&
      payload.target === target &&
      payload.cluster === cluster,
  );
  assert.deepEqual(payload.roster.map((u) => u.email).sort(), emails);
  assert.deepEqual(counts(payload.keys), {
    accounts: 20,
    passes: 8,
    bookings: 48,
    ledger: 88,
  });
  assert.deepEqual(
    payload.roster.map((u) => u.id).sort(),
    payload.keys.accounts,
  );
  return payload;
}
function saveManifest(payload) {
  writeFileSync(
    path,
    JSON.stringify({ payload, mac: sign(stable(payload)) }, null, 2),
    { flag: "wx", mode: 0o600, flush: true },
  );
  assert.equal(digest(loadManifest()), digest(payload));
}

async function insert(db, plan) {
  for (const table of tableNames) {
    // Only column names from the local generator, never from CLI or the manifest.
    const columns = Object.keys(plan[table][0]);
    const parameters = columns.map((_, i) => "$" + (i + 1)).join(",");
    const sql = `insert into ${table} (${columns.join(",")}) values (${parameters})`;
    for (const row of plan[table]) {
      assert.equal(
        (
          await db.query(
            sql,
            columns.map((k) => row[k]),
          )
        ).rowCount,
        1,
      );
    }
  }
}
async function readBatch(db, keys) {
  const plan = {};
  for (const table of tableNames) {
    const { rows } = await db.query(
      `select * from ${table} where id=any($1::text[]) order by id`,
      [keys[table]],
    );
    for (const row of rows) {
      for (const k of ["balance", "charged", "refunded", "delta"])
        if (k in row) row[k] = Number(row[k]);
      // The sequence is assigned by PostgreSQL and covered by the full-row fingerprint.
      if (table === "passes") delete row.seq;
    }
    plan[table] = rows;
  }
  assert.deepEqual(ids(plan), keys);
  return plan;
}

// Call only read functions directly. No HTTP sessions or audit entries.
async function readViews(db, now, plan) {
  async function view(task, path = {}, query = {}) {
    const context = new Context(db, now, task, id(), {}, path, query);
    const result = await (task.startsWith("M") ? management : reports)(context);
    validateResult(
      ops.find((o) => o.id === task),
      result,
    );
    return result;
  }
  const members = (await view("S04", {}, { email: "demo137-", limit: 100 }))
    .items;
  const reservations = (await view("M01", {}, { q: "demo137-", limit: 100 }))
    .items;
  assert.equal(members.length, 20);
  assert.equal(reservations.length, 48);
  const examples = [];
  for (const u of plan.accounts.toSorted((a, b) =>
    a.email.localeCompare(b.email),
  )) {
    const path = { memberId: u.id };
    const detail = await view("S05", path);
    const passes = (await view("S06", path)).items;
    const bookings = reservations.filter((b) => b.memberId === u.id);
    const ledger = (await view("S03", {}, { ...path, limit: 100 })).items;
    assert(
      detail.verified &&
        detail.balance === u.balance &&
        detail.bookings === bookings.length,
    );
    assert.equal(
      ledger.length,
      plan.ledger.filter((l) => l.uid === u.id).length,
    );
    assert.equal(ledger[0].balance, u.balance);
    assert.equal(detail.passCount, passes.filter((p) => p.position).length);
    for (const b of bookings) {
      const detail = await view("M02", { bookingId: b.id });
      const returns = await view("M06", { bookingId: b.id });
      assert.equal(detail.history.length, b.cause ? 2 : 1);
      assert.equal(returns.items.length, b.cause ? 1 : 0);
    }
    examples.push([
      u.email.slice(8, 10),
      u.balance,
      passes[0]?.status ?? "-",
      bookings
        .map((b) =>
          [
            b.branchName,
            b.seatLabel,
            b.start.slice(5, 16),
            b.end.slice(11, 16),
            b.status,
            b.charged,
          ].join(" "),
        )
        .join(" / "),
    ]);
  }
  return examples;
}

function summary(plan, now) {
  return {
    at: time(now),
    counts: counts(plan),
    branches: new Set(plan.bookings.map((r) => r.branch)).size,
    states: countBy(plan.bookings, (b) => state(b.data, now)),
    ledger: countBy(plan.ledger, (l) => l.kind),
    points: Object.fromEntries(
      Object.entries(Object.groupBy(plan.ledger, (r) => r.kind)).map(
        ([k, rows]) => [k, rows.reduce((s, r) => s + r.delta, 0)],
      ),
    ),
    balance: plan.accounts.reduce((s, u) => s + u.balance, 0),
  };
}

async function applyBatch(db, now, hashed) {
  stage = "locked recheck";
  const plan = await prepare(db, now);
  for (const [i, u] of plan.accounts.entries()) {
    assert.equal(u.email, hashed[i].email);
    u.password = hashed[i].encoded;
  }
  const keys = ids(plan);
  const before = await snapshot(db, keys);
  assert(Object.values(before.prints).every((p) => !Object.keys(p).length));
  stage = "insert and reconcile";
  await insert(db, plan);
  const actual = await readBatch(db, keys);
  for (const k of tableNames)
    assert.equal(
      digest(actual[k]),
      digest(plan[k].toSorted((a, b) => a.id.localeCompare(b.id))),
    );
  const { locations, existing } = await source(db);
  const checkAt = Date.now();
  validate(
    actual,
    checkAt,
    locations,
    existing.filter((r) => !keys.accounts.includes(r.uid)),
  );
  stage = "read models";
  const examples = await readViews(db, checkAt, actual);
  stage = "preservation";
  const after = await snapshot(db, keys);
  assert.deepEqual(after.preserved, before.preserved);
  const stats = summary(actual, Date.now());
  assert.deepEqual(stats.states, {
    COMPLETED: 26,
    IN_USE: 2,
    SCHEDULED: 12,
    CANCELLED: 8,
  });
  const batch = id();
  stage = "private manifest";
  saveManifest({
    target,
    cluster,
    batch,
    keys,
    roster: actual.accounts.map(({ id, email }) => ({ id, email })),
    ...after,
    stats,
  });
  return { batch, stats, examples, preservedTables: all.length };
}

async function inspect(db, now, remove = false) {
  const manifest = loadManifest(),
    { keys, batch } = manifest;
  const snap = await snapshot(db, keys);
  assert.equal(
    digest(snap.prints),
    digest(manifest.prints),
    "missing or changed batch row",
  );
  const actual = await readBatch(db, keys);
  assert.deepEqual(actual.accounts.map((u) => u.email).sort(), emails);
  assert(actual.accounts.every((u) => u.role === "MEMBER" && u.verified));
  const result = {
    batch,
    action: preview ? "restore preview" : "unchanged",
    stats: summary(actual, now),
    originalBaseline: digest(snap.preserved) === digest(manifest.preserved),
  };
  if (!remove) return result;
  // Separate opt-in recovery only. Never entered by plan/apply/preview.
  assert(restore && confirmation === batch);
  for (const table of tableNames.toReversed()) {
    const removed = await db.query(
      `delete from ${table} where id=any($1::text[])`,
      [keys[table]],
    );
    assert.equal(removed.rowCount, keys[table].length);
  }
  const end = await snapshot(db, keys);
  assert.deepEqual(end.preserved, snap.preserved);
  assert(Object.values(end.prints).every((p) => !Object.keys(p).length));
  return { batch, action: "restored", removed: counts(keys) };
}

async function main() {
  guard();
  const db = new pg.Client({
    connectionString: process.env.DATABASE_URL,
    connectionTimeoutMillis: 3000,
    statement_timeout: 10000,
    application_name: "demo137",
  });
  await db.connect();
  try {
    stage = "read-only preflight";
    if (existsSync(path)) {
      const result = await transaction(db, false, (now) => inspect(db, now));
      if (!restore) return result;
      assert.equal(confirmation, result.batch);
      stage = "selective recovery";
      return transaction(db, true, (now) => inspect(db, now, true));
    }
    const stats = await transaction(db, false, async (now) => {
      const plan = await prepare(db, now);
      const before = await snapshot(db, ids(plan));
      assert(Object.values(before.prints).every((p) => !Object.keys(p).length));
      return summary(plan, now);
    });
    if (!apply) return { action: "plan", stats };
    stage = "password hashing";
    const hashed = await passwords();
    guard();
    const result = await transaction(db, true, (now) =>
      applyBatch(db, now, hashed),
    );
    stage = "post-commit read-only verification";
    const checked = await transaction(db, false, (now) => inspect(db, now));
    return {
      ...result,
      verified: checked.batch === result.batch,
      originalBaseline: checked.originalBaseline,
    };
  } finally {
    await db.end();
  }
}
try {
  console.log(JSON.stringify(await main(), null, 2));
} catch (error) {
  // Never log pg detail, input rows, credentials, connection strings or hashes.
  const reason = error.message?.startsWith("dependency: ")
    ? error.message
    : (error.code ?? "check failed");
  console.error(
    "demo137 stopped",
    stage,
    reason,
    error.stack
      ?.split("\n")
      .find((s) => s.includes("at ") && s.includes("demo137")),
  );
  process.exitCode = 1;
}

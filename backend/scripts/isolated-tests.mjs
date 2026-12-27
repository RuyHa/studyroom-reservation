// No .env, shared DB, accounts, project photos or downloads. Run from app/backend.
import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { once } from "node:events";
import sharp from "sharp";
import { branches, slots } from "../dist/seed-images.js";
import { legacy } from "../dist/seed-store.js";

const token = () => randomBytes(24).toString("hex");
const name = "studyroom-mvp-test-" + token();
const password = token();
const docker = (...args) =>
  execFileSync("docker", args, {
    encoding: "utf8",
    env: { ...process.env, POSTGRES_PASSWORD: password },
  }).trim();
const root = mkdtempSync(resolve(".photo-test-"));
const work = root + "/app/backend";
const env = {
  ...process.env,
  NODE_ENV: "test",
  DB_CONTAINER: name,
  LOCAL_HTTP: "1",
  PUBLIC_ORIGIN: "http://localhost:3000",
  FRONT_ORIGINS: "http://127.0.0.1:5173",
  APP_SECRET: token(),
};
let container;
async function fixtures() {
  mkdirSync(work, { recursive: true });
  for (const path of [
    "src",
    "scripts",
    "dist",
    "migrations",
    "test",
    "../../API명세",
  ])
    symlinkSync(resolve(path), work + "/" + path);
  let n = 0;
  for (const b of branches) {
    const dir = root + "/지점이미지_v2/" + b;
    mkdirSync(dir, { recursive: true });
    for (const [i, slot] of slots.entries()) {
      let seed = ++n;
      const data = Buffer.alloc(32 * 20 * 3);
      for (let p = 0; p < data.length; p++) {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        data[p] = seed >>> 24;
      }
      const image = sharp(data, {
        raw: { width: 32, height: 20, channels: 3 },
      }).resize(160, 100);
      const ext = ["PNG", "JpG", "WebP", "pNg"][i];
      await image
        .clone()
        .toFormat(["png", "jpeg", "webp", "png"][i])
        .toFile(dir + "/" + slot + "." + ext);
      if (n <= 12) {
        const file = work + "/" + legacy(b, i);
        mkdirSync(resolve(file, ".."), { recursive: true });
        await image.clone().negate().toFile(file);
      }
    }
  }
}
async function ready() {
  const p = spawn("docker", ["logs", "-f", container], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  p.stdout.resume();
  const timer = setTimeout(() => p.kill(), 30000);
  try {
    for await (const line of createInterface({ input: p.stderr })) {
      if (line.includes("database system is ready to accept connections"))
        return;
    }
    throw Error("isolated postgres not ready");
  } finally {
    clearTimeout(timer);
    p.kill();
  }
}
try {
  await fixtures();
  container = docker(
    "run",
    "--pull=never",
    "--rm",
    "-d",
    "--name",
    name,
    "-p",
    "127.0.0.1::5432",
    "-e",
    "POSTGRES_PASSWORD",
    "-e",
    "POSTGRES_DB=studyroom_test_base",
    "--tmpfs",
    "/var/lib/postgresql/data",
    "postgres:17",
    "postgres",
    "-c",
    "log_destination=stderr",
    "-c",
    "logging_collector=off",
  );
  const host = docker("port", container, "5432/tcp");
  if (!/^127\.0\.0\.1:\d+$/.test(host) || host.endsWith(":55432"))
    throw Error("dedicated port required");
  env.DATABASE_URL =
    "postgres://postgres:" + password + "@" + host + "/studyroom_test_base";
  await ready();
  // No implicit v2 seed, even with all 80 sources present.
  try {
    execFileSync(process.execPath, ["dist/setup.js"], {
      cwd: work,
      env,
      stdio: "pipe",
    });
    throw Error("unrequested seed");
  } catch (e) {
    if (!e.stderr?.toString().includes("Explicit --seed-v2 required")) throw e;
  }
  execFileSync(process.execPath, ["dist/setup.js", "--seed-v2"], {
    cwd: work,
    env,
    stdio: "pipe",
  });
  const suite = spawn(
    process.execPath,
    [
      "--test",
      "--test-concurrency=1",
      ...(process.argv.includes("--photos-only") ? [] : ["test/api.test.mjs"]),
      "test/seed-images.test.mjs",
    ],
    { env, cwd: work, stdio: "inherit" },
  );
  const [code] = await once(suite, "exit");
  process.exitCode = code ?? 1;
} finally {
  if (container) docker("stop", "-t", "3", container);
  rmSync(root, { recursive: true, force: true });
}

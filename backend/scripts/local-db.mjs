import { randomBytes } from "node:crypto";
import { writeFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";

if (existsSync(".env"))
  throw Error("기존 .env를 확인하세요. 덮어쓰지 않습니다.");
const secret = () => randomBytes(32).toString("hex");
const password = secret();
const name = "studyroom-mvp-" + secret().slice(0, 8);
execFileSync(
  "docker",
  [
    "run",
    "--pull=never",
    "-d",
    "--name",
    name,
    "-p",
    "127.0.0.1:55432:5432",
    "-e",
    "POSTGRES_PASSWORD",
    "-e",
    "POSTGRES_DB=studyroom_local",
    "-v",
    name + ":/var/lib/postgresql/data",
    "postgres:17",
  ],
  { env: { ...process.env, POSTGRES_PASSWORD: password } },
);
writeFileSync(
  ".env",
  [
    "NODE_ENV=development",
    "LOCAL_HTTP=1",
    "PORT=3000",
    "DB_CONTAINER=" + name,
    "DATABASE_URL=postgres://postgres:" +
      password +
      "@127.0.0.1:55432/studyroom_local",
    "APP_SECRET=" + secret(),
    "PUBLIC_ORIGIN=http://localhost:3000",
    "FRONT_ORIGINS=http://localhost:5173,http://127.0.0.1:5173",
    "",
  ].join("\n"),
  { flag: "wx", mode: 0o600 },
);
console.log(name);

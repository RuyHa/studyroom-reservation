import { openSync, writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { spawn, execFileSync } from "node:child_process";
mkdirSync(".local", { recursive: true, mode: 0o700 });
const log = openSync(".local/service.log", "a", 0o600);
if (process.argv[2] === "restart") {
  const pid = Number(readFileSync(".local/pid", "utf8"));
  const cmd = execFileSync("ps", ["-p", String(pid), "-o", "command="], {
    encoding: "utf8",
  });
  if (
    !cmd.includes("node --env-file=.env dist/main.js") ||
    !execFileSync("lsof", ["-a", "-p", String(pid), "-d", "cwd", "-Fn"], {
      encoding: "utf8",
    })
      .normalize()
      .includes(process.cwd().normalize())
  )
    throw Error("Process mismatch");
  process.kill(pid, "SIGTERM");
}
const proc = spawn(process.execPath, ["--env-file=.env", "dist/main.js"], {
  detached: true,
  stdio: ["ignore", log, log],
});
writeFileSync(".local/pid", String(proc.pid));
proc.unref();
console.log(proc.pid);

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

const root = process.cwd();
const standaloneDir = path.join(root, ".next", "standalone");
const serverEntry = path.join(standaloneDir, "server.js");

if (!fs.existsSync(serverEntry)) {
  console.error("Missing .next/standalone/server.js — run `pnpm build` first.");
  process.exit(1);
}

const copyIfExists = (src, dest) => {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(src, dest, { recursive: true, force: true });
};

copyIfExists(path.join(root, "public"), path.join(standaloneDir, "public"));
copyIfExists(
  path.join(root, ".next", "static"),
  path.join(standaloneDir, ".next", "static")
);
if (fs.existsSync(path.join(root, ".env"))) {
  fs.copyFileSync(path.join(root, ".env"), path.join(standaloneDir, ".env"));
}

const child = spawn(process.execPath, [serverEntry], {
  stdio: "inherit",
  env: {
    ...process.env,
    HOSTNAME: process.env.HOSTNAME || "127.0.0.1",
    AUTH_TRUST_HOST: process.env.AUTH_TRUST_HOST || "true"
  }
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});

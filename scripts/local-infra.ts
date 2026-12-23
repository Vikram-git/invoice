import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import fs from "fs";
import fsp from "fs/promises";
import path from "path";
import net from "net";
import { spawn } from "child_process";

const DATA_ROOT = path.resolve(process.cwd(), ".data");
const PG_PORT = Number(process.env.LOCAL_PG_PORT || 5434);
const PGLITE_DIR = path.join(DATA_ROOT, `pglite-exlathena-${PG_PORT}`);
const PID_FILE = path.join(DATA_ROOT, `local-infra-${PG_PORT}.pid`);
const MAILBOX_FILE = path.join(DATA_ROOT, "mail-outbox.json");
const SMTP_PORT = Number(process.env.SMTP_PORT || 1025);

async function isPortOpen(port: number, host = "127.0.0.1"): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = new net.Socket();
    sock.setTimeout(600);
    sock.once("connect", () => {
      sock.destroy();
      resolve(true);
    });
    sock.once("error", () => {
      sock.destroy();
      resolve(false);
    });
    sock.once("timeout", () => {
      sock.destroy();
      resolve(false);
    });
    sock.connect(port, host);
  });
}

export async function applyMigrationsToPglite(db: PGlite): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS "_app_migrations" (
      "name" TEXT PRIMARY KEY,
      "applied_at" TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const migrationsDir = path.resolve(process.cwd(), "prisma", "migrations");
  const entries = (await fsp.readdir(migrationsDir, { withFileTypes: true }))
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();

  for (const dirName of entries) {
    const check = await db.query<{ name: string }>(
      `SELECT "name" FROM "_app_migrations" WHERE "name" = $1`,
      [dirName]
    );
    if (check.rows.length > 0) continue;

    const sqlPath = path.join(migrationsDir, dirName, "migration.sql");
    if (!fs.existsSync(sqlPath)) continue;
    const sql = await fsp.readFile(sqlPath, "utf8");
    await db.exec(sql);
    await db.query(`INSERT INTO "_app_migrations" ("name") VALUES ($1)`, [dirName]);
    process.stdout.write(`Applied migration: ${dirName}\n`);
  }
}

function startLocalSmtpCaptureServer(port: number): net.Server {
  const server = net.createServer((socket) => {
    socket.write("220 localhost ESMTP ExlAthenaDevMail\r\n");
    let inData = false;
    let rawData = "";
    let mailFrom = "";
    const rcptTo: string[] = [];

    socket.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      if (inData) {
        rawData += text;
        if (rawData.includes("\r\n.\r\n")) {
          const messageBody = rawData.split("\r\n.\r\n")[0] || "";
          inData = false;
          rawData = "";
          try {
            const existing = fs.existsSync(MAILBOX_FILE)
              ? (JSON.parse(fs.readFileSync(MAILBOX_FILE, "utf8")) as unknown[])
              : [];
            existing.push({
              receivedAt: new Date().toISOString(),
              from: mailFrom,
              to: [...rcptTo],
              raw: messageBody.slice(0, 65536)
            });
            fs.writeFileSync(MAILBOX_FILE, JSON.stringify(existing.slice(-200), null, 2));
          } catch {
            // ignore dev mailbox write errors
          }
          socket.write("250 2.0.0 OK queued\r\n");
        }
        return;
      }

      const lines = text.split(/\r?\n/).filter(Boolean);
      for (const line of lines) {
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO") || upper.startsWith("HELO")) {
          socket.write("250-localhost\r\n250 SIZE 20971520\r\n");
        } else if (upper.startsWith("MAIL FROM:")) {
          mailFrom = line.slice(10).trim();
          rcptTo.length = 0;
          socket.write("250 2.1.0 OK\r\n");
        } else if (upper.startsWith("RCPT TO:")) {
          rcptTo.push(line.slice(8).trim());
          socket.write("250 2.1.5 OK\r\n");
        } else if (upper === "DATA") {
          inData = true;
          rawData = "";
          socket.write("354 End data with <CR><LF>.<CR><LF>\r\n");
        } else if (upper === "RSET") {
          inData = false;
          rawData = "";
          socket.write("250 OK\r\n");
        } else if (upper === "NOOP") {
          socket.write("250 OK\r\n");
        } else if (upper === "QUIT") {
          socket.write("221 Bye\r\n");
          socket.end();
        } else {
          socket.write("250 OK\r\n");
        }
      }
    });
  });

  server.listen(port, "127.0.0.1");
  return server;
}

async function runForegroundDaemon() {
  await fsp.mkdir(PGLITE_DIR, { recursive: true });
  await fsp.writeFile(PID_FILE, String(process.pid));
  const db = await PGlite.create(PGLITE_DIR);
  await applyMigrationsToPglite(db);

  const pgServer = new PGLiteSocketServer({
    db,
    port: PG_PORT,
    host: "127.0.0.1",
    maxConnections: 100
  });
  await pgServer.start();
  process.stdout.write(`PostgreSQL 16 (PGlite wire server) listening on 127.0.0.1:${PG_PORT}\n`);

  let smtpServer: net.Server | null = null;
  if (!(await isPortOpen(SMTP_PORT))) {
    smtpServer = startLocalSmtpCaptureServer(SMTP_PORT);
    process.stdout.write(`Local SMTP capture server listening on 127.0.0.1:${SMTP_PORT}\n`);
  }

  // Optional MinIO server if binary exists and port 9000 is free
  let minioProc: ReturnType<typeof spawn> | null = null;
  const minioBin = "/Users/vikram17/.local/bin/minio";
  if (fs.existsSync(minioBin) && !(await isPortOpen(9000))) {
    const minioDir = path.join(DATA_ROOT, "minio");
    await fsp.mkdir(minioDir, { recursive: true });
    minioProc = spawn(minioBin, ["server", minioDir, "--address", "127.0.0.1:9000"], {
      env: {
        ...process.env,
        MINIO_ROOT_USER: process.env.S3_ACCESS_KEY_ID || "minioadmin",
        MINIO_ROOT_PASSWORD: process.env.S3_SECRET_ACCESS_KEY || "minioadmin"
      },
      stdio: "ignore"
    });
    process.stdout.write(`MinIO S3 server started on 127.0.0.1:9000\n`);
  }

  const shutdown = async () => {
    if (minioProc) {
      minioProc.kill("SIGTERM");
    }
    if (smtpServer) {
      smtpServer.close();
    }
    await pgServer.stop();
    await db.close();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown());
  process.on("SIGINT", () => void shutdown());
}

async function main() {
  const cmd = process.argv[2] || "daemon";
  await fsp.mkdir(DATA_ROOT, { recursive: true });

  if (cmd === "daemon") {
    await runForegroundDaemon();
    return;
  }

  if (cmd === "start") {
    if (await isPortOpen(PG_PORT)) {
      process.stdout.write(`Local PostgreSQL already running on 127.0.0.1:${PG_PORT}\n`);
      return;
    }
    const child = spawn(
      process.execPath,
      ["--import", "tsx", path.resolve(__dirname, "local-infra.ts"), "daemon"],
      {
        detached: true,
        stdio: "ignore",
        env: process.env
      }
    );
    child.unref();
    if (child.pid) {
      await fsp.writeFile(PID_FILE, String(child.pid));
    }
    for (let i = 0; i < 50; i++) {
      if (await isPortOpen(PG_PORT)) {
        process.stdout.write(`Local infra started (PID ${child.pid})\n`);
        return;
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error("Timed out waiting for local PostgreSQL on port " + PG_PORT);
  }

  if (cmd === "stop") {
    if (fs.existsSync(PID_FILE)) {
      const pid = Number((await fsp.readFile(PID_FILE, "utf8")).trim());
      if (pid) {
        try {
          process.kill(pid, "SIGTERM");
        } catch {
          // already stopped
        }
      }
      await fsp.unlink(PID_FILE).catch(() => undefined);
    }
    process.stdout.write("Stopped local infra\n");
  }
}

if (require.main === module || process.argv[1]?.endsWith("local-infra.ts")) {
  void main();
}

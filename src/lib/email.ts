import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import nodemailer from "nodemailer";
import { logger } from "./logger";

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Never deliver externally; capture in the local outbox only (used for the public demo account). */
  localOutboxOnly?: boolean;
  attachments?: Array<{
    filename: string;
    content: Buffer;
    contentType: string;
  }>;
}

export interface SendEmailResult {
  ok: boolean;
  messageId?: string;
  deliveryMode?: "smtp" | "local-outbox";
  error?: string;
}

function resolveWorkspaceDataDir(): string {
  const cwd = process.cwd();
  const root = cwd.includes(`${path.sep}.next${path.sep}`)
    ? path.resolve(cwd, "..", "..")
    : cwd;
  return path.join(root, ".data");
}

async function writeToLocalDevOutbox(
  from: string,
  input: SendEmailInput
): Promise<SendEmailResult> {
  const dataDir = resolveWorkspaceDataDir();
  await fs.mkdir(dataDir, { recursive: true });
  const mailboxFile = path.join(dataDir, "mail-outbox.json");
  const messageId = `<outbox-${crypto.randomUUID()}@exlathena.local>`;

  let existing: unknown[] = [];
  try {
    const raw = await fs.readFile(mailboxFile, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) existing = parsed;
  } catch {
    existing = [];
  }

  existing.push({
    receivedAt: new Date().toISOString(),
    messageId,
    from,
    to: [input.to],
    subject: input.subject,
    text: input.text,
    attachments: (input.attachments || []).map((a) => ({
      filename: a.filename,
      contentType: a.contentType,
      sizeBytes: a.content.byteLength
    }))
  });

  await fs.writeFile(mailboxFile, JSON.stringify(existing.slice(-200), null, 2));
  logger.info("Captured email in local dev outbox", {
    to: input.to,
    subject: input.subject,
    mailboxFile
  });

  return { ok: true, messageId, deliveryMode: "local-outbox" };
}

export async function sendSystemEmail(input: SendEmailInput): Promise<SendEmailResult> {
  const host = (process.env.SMTP_HOST || "127.0.0.1").trim();
  const port = Number(process.env.SMTP_PORT || 1025);
  const secure = process.env.SMTP_SECURE === "true" || port === 465;
  const user = (process.env.SMTP_USER || "").trim();
  const rawPass = process.env.SMTP_PASS || "";
  const pass = host.includes("gmail.com") ? rawPass.replace(/\s+/g, "") : rawPass;
  const from = (process.env.SMTP_FROM || "").trim() || (user ? `ExlAthena Billing <${user}>` : "ExlAthena Billing <no-reply@exlathena.com>");
  const isLocalLoopback = (host === "127.0.0.1" || host === "localhost") && !user;

  if (input.localOutboxOnly) {
    try {
      return await writeToLocalDevOutbox(from, input);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      connectionTimeout: isLocalLoopback ? 2500 : 15000,
      greetingTimeout: isLocalLoopback ? 2500 : 15000,
      socketTimeout: isLocalLoopback ? 5000 : 30000,
      ...(user ? { auth: { user, pass } } : {}),
      tls: { rejectUnauthorized: process.env.NODE_ENV === "production" }
    });

    const info = await transporter.sendMail({
      from,
      to: input.to,
      subject: input.subject,
      text: input.text,
      html: input.html,
      attachments: input.attachments
    });

    return { ok: true, messageId: info.messageId, deliveryMode: "smtp" };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // In local dev without external SMTP credentials, fall back to .data/mail-outbox.json
    // when the local SMTP capture port (1025) is not running, or even in standalone builds
    // running locally against 127.0.0.1:1025 with no SMTP_USER.
    if (isLocalLoopback) {
      try {
        return await writeToLocalDevOutbox(from, input);
      } catch (outboxErr) {
        const outboxMsg =
          outboxErr instanceof Error ? outboxErr.message : String(outboxErr);
        logger.warn("Email delivery and local outbox fallback failed", {
          to: input.to,
          error: outboxMsg
        });
        return { ok: false, error: message };
      }
    }

    logger.warn("Email delivery failed", { to: input.to, subject: input.subject, error: message });
    return { ok: false, error: message };
  }
}

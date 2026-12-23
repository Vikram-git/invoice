import crypto from "crypto";

function getKeyBuffer(): Buffer {
  const hex =
    process.env.ENCRYPTION_KEY ||
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  if (hex.length === 64 && /^[0-9a-fA-F]+$/.test(hex)) {
    return Buffer.from(hex, "hex");
  }
  return crypto.createHash("sha256").update(hex).digest();
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getKeyBuffer(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(ciphertext: string): string {
  const parts = ciphertext.split(".");
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) {
    throw new Error("Invalid encrypted payload format");
  }
  const iv = Buffer.from(parts[0], "base64url");
  const tag = Buffer.from(parts[1], "base64url");
  const encrypted = Buffer.from(parts[2], "base64url");
  const decipher = crypto.createDecipheriv("aes-256-gcm", getKeyBuffer(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}

export function sha256Hex(input: string): string {
  return crypto.createHash("sha256").update(input, "utf8").digest("hex");
}

export function generateRandomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

/**
 * Generates a tenant-scoped opaque token `<companyId>.<randomSecret>` so public
 * routes (share links, invitations) can establish PostgreSQL RLS context for
 * `companyId` before verifying `sha256Hex(fullToken)` without bypassing RLS.
 */
export function createTenantScopedToken(companyId: string): {
  rawToken: string;
  tokenHash: string;
} {
  const secret = generateRandomToken(32);
  const rawToken = `${companyId}.${secret}`;
  return {
    rawToken,
    tokenHash: sha256Hex(rawToken)
  };
}

export function parseTenantScopedToken(rawToken: string): {
  companyId: string;
  tokenHash: string;
} | null {
  const dotIdx = rawToken.indexOf(".");
  if (dotIdx <= 0) return null;
  const companyId = rawToken.slice(0, dotIdx);
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if (!uuidRegex.test(companyId)) return null;
  return {
    companyId,
    tokenHash: sha256Hex(rawToken)
  };
}

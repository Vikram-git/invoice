import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadBucketCommand,
  CreateBucketCommand
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { logger } from "./logger";

const REGION = process.env.S3_REGION || "ap-south-1";
const BUCKET = process.env.S3_BUCKET || "exlathena-invoices-private";
const ENDPOINT = process.env.S3_ENDPOINT || "";
const workspaceRoot = process.cwd().endsWith(path.join(".next", "standalone"))
  ? path.resolve(process.cwd(), "..", "..")
  : process.cwd();
const LOCAL_FALLBACK_DIR = process.env.LOCAL_STORAGE_DIR
  ? path.resolve(process.env.LOCAL_STORAGE_DIR)
  : path.resolve(workspaceRoot, "storage-local");

let s3ClientSingleton: S3Client | null = null;
let bucketEnsured = false;

function getS3Client(): S3Client | null {
  if (process.env.STORAGE_DRIVER === "local") {
    return null;
  }
  if (!process.env.S3_ACCESS_KEY_ID || !process.env.S3_SECRET_ACCESS_KEY) {
    return null;
  }
  if (!s3ClientSingleton) {
    s3ClientSingleton = new S3Client({
      region: REGION,
      ...(ENDPOINT ? { endpoint: ENDPOINT } : {}),
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === "true",
      credentials: {
        accessKeyId: process.env.S3_ACCESS_KEY_ID,
        secretAccessKey: process.env.S3_SECRET_ACCESS_KEY
      }
    });
  }
  return s3ClientSingleton;
}

async function ensureS3Bucket(client: S3Client): Promise<boolean> {
  if (bucketEnsured) return true;
  try {
    await client.send(new HeadBucketCommand({ Bucket: BUCKET }));
    bucketEnsured = true;
    return true;
  } catch {
    try {
      await client.send(new CreateBucketCommand({ Bucket: BUCKET }));
      bucketEnsured = true;
      return true;
    } catch (err) {
      logger.warn("S3 endpoint unreachable; using private local object store fallback", {
        error: err instanceof Error ? err.message : String(err)
      });
      return false;
    }
  }
}

function sanitizeStorageKey(key: string): string {
  const normalized = key.replace(/^\/+/, "").replace(/\.\./g, "");
  if (!normalized || normalized.includes("\0")) {
    throw new Error("Invalid storage key");
  }
  return normalized;
}

export async function putPrivateObject(params: {
  key: string;
  body: Buffer | Uint8Array;
  contentType: string;
}): Promise<string> {
  const safeKey = sanitizeStorageKey(params.key);
  const client = getS3Client();
  if (client && (await ensureS3Bucket(client))) {
    await client.send(
      new PutObjectCommand({
        Bucket: BUCKET,
        Key: safeKey,
        Body: params.body,
        ContentType: params.contentType,
        ServerSideEncryption: ENDPOINT ? undefined : "AES256"
      })
    );
    return safeKey;
  }

  const dest = path.join(LOCAL_FALLBACK_DIR, safeKey);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  await fs.writeFile(dest, params.body);
  return safeKey;
}

export async function getPrivateObjectBuffer(key: string): Promise<Buffer> {
  const safeKey = sanitizeStorageKey(key);
  const client = getS3Client();
  if (client && (await ensureS3Bucket(client))) {
    try {
      const res = await client.send(
        new GetObjectCommand({
          Bucket: BUCKET,
          Key: safeKey
        })
      );
      if (res.Body) {
        const bytes = await res.Body.transformToByteArray();
        return Buffer.from(bytes);
      }
    } catch {
      // Fall through to local fallback check
    }
  }

  const localPath = path.join(LOCAL_FALLBACK_DIR, safeKey);
  return fs.readFile(localPath);
}

export async function deletePrivateObject(key: string): Promise<void> {
  const safeKey = sanitizeStorageKey(key);
  const client = getS3Client();
  if (client && (await ensureS3Bucket(client))) {
    try {
      await client.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: safeKey }));
      return;
    } catch {
      // Fall through
    }
  }
  const localPath = path.join(LOCAL_FALLBACK_DIR, safeKey);
  await fs.unlink(localPath).catch(() => undefined);
}

/**
 * Generates either a short-lived S3 presigned URL (when configured for direct S3
 * signing) OR an HMAC-signed internal download URL bound to `companyId`, key,
 * and expiry timestamp so private files are never publicly addressable.
 */
export async function createSignedDownloadUrl(params: {
  companyId: string;
  key: string;
  filename?: string;
  ttlSeconds?: number;
  preferAppSignedRoute?: boolean;
}): Promise<string> {
  const safeKey = sanitizeStorageKey(params.key);
  const ttl = params.ttlSeconds ?? Number(process.env.S3_SIGNED_URL_TTL_SECONDS || 300);

  const client = getS3Client();
  if (!params.preferAppSignedRoute && client && !ENDPOINT && (await ensureS3Bucket(client))) {
    return getSignedUrl(
      client,
      new GetObjectCommand({
        Bucket: BUCKET,
        Key: safeKey,
        ...(params.filename
          ? {
              ResponseContentDisposition: `inline; filename="${params.filename.replace(/"/g, "")}"`
            }
          : {})
      }),
      { expiresIn: ttl }
    );
  }

  const expires = Math.floor(Date.now() / 1000) + ttl;
  const sig = signInternalDownload(params.companyId, safeKey, expires);
  const qs = new URLSearchParams({
    companyId: params.companyId,
    key: safeKey,
    expires: String(expires),
    sig,
    ...(params.filename ? { filename: params.filename } : {})
  });
  return `/api/files/download?${qs.toString()}`;
}

export function signInternalDownload(
  companyId: string,
  key: string,
  expiresEpochSec: number
): string {
  const secret = process.env.AUTH_SECRET || "dev-fallback-secret";
  return crypto
    .createHmac("sha256", secret)
    .update(`${companyId}:${key}:${expiresEpochSec}`)
    .digest("hex");
}

export function verifyInternalDownload(
  companyId: string,
  key: string,
  expiresEpochSec: number,
  sig: string
): boolean {
  if (Math.floor(Date.now() / 1000) > expiresEpochSec) {
    return false;
  }
  const expected = signInternalDownload(companyId, key, expiresEpochSec);
  if (expected.length !== sig.length) return false;
  return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(sig));
}

/**
 * Validates uploaded image magic bytes (PNG or JPEG) and max byte size (2 MB).
 */
export function validateUploadedImageBuffer(
  buf: Buffer,
  maxBytes = 2 * 1024 * 1024
): { mime: "image/png" | "image/jpeg"; ext: "png" | "jpg" } {
  if (buf.length === 0) {
    throw new Error("Uploaded file is empty");
  }
  if (buf.length > maxBytes) {
    throw new Error("Image exceeds maximum allowed size of 2 MB");
  }
  // PNG magic: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return { mime: "image/png", ext: "png" };
  }
  // JPEG magic: FF D8 FF
  if (buf.length >= 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  throw new Error("Only valid PNG or JPEG images are allowed");
}

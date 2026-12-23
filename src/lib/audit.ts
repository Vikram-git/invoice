import { Prisma } from "@prisma/client";
import type { TenantTx } from "./db";

function sanitizeAuditMetadata(meta: Record<string, unknown> | undefined): Prisma.InputJsonValue | typeof Prisma.JsonNull {
  if (!meta) return Prisma.JsonNull;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    if (/password|secret|token|bankaccountnumber|accountnumber/i.test(k)) {
      if (typeof v === "string" && v.length >= 4) {
        out[k] = `****${v.slice(-4)}`;
      } else {
        out[k] = "[REDACTED]";
      }
    } else if (typeof v === "bigint") {
      out[k] = v.toString();
    } else {
      out[k] = v;
    }
  }
  return out as Prisma.InputJsonValue;
}

export async function writeAuditLog(
  tx: TenantTx,
  params: {
    companyId: string;
    actorUserId?: string | null;
    action: string;
    entityType: string;
    entityId: string;
    metadata?: Record<string, unknown>;
    ipAddress?: string | null;
    userAgent?: string | null;
  }
): Promise<void> {
  await tx.auditLog.create({
    data: {
      companyId: params.companyId,
      actorUserId: params.actorUserId ?? null,
      action: params.action,
      entityType: params.entityType,
      entityId: params.entityId,
      metadata: sanitizeAuditMetadata(params.metadata),
      ipAddress: params.ipAddress ?? null,
      userAgent: params.userAgent ?? null
    }
  });
}

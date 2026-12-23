import type { SeriesDocType } from "@prisma/client";
import type { TenantTx } from "../db";
import { INVOICE_NUMBER_REGEX } from "../validation";

const DEFAULT_SUFFIX: Record<SeriesDocType, string> = {
  INVOICE: "",
  CREDIT_NOTE: "-CN",
  DEBIT_NOTE: "-DN",
  QUOTATION: "-QT",
  PROFORMA: "-PI"
};

/**
 * Concurrency-safe per-company, per-document-type, per-financial-year number allocator.
 * Uses `INSERT ... ON CONFLICT DO NOTHING` followed by `SELECT ... FOR UPDATE` row lock
 * inside the caller's PostgreSQL transaction so two simultaneous requests (even on
 * April 1 financial-year rollover) never allocate duplicate numbers.
 */
export async function allocateNextDocumentNumber(
  tx: TenantTx,
  params: {
    companyId: string;
    docType: SeriesDocType;
    financialYear: string; // e.g. "26-27"
  }
): Promise<string> {
  const company = await tx.company.findUniqueOrThrow({
    where: { id: params.companyId },
    select: { invoicePrefix: true }
  });

  const defaultPrefix = `${company.invoicePrefix}${DEFAULT_SUFFIX[params.docType]}`.slice(0, 8);

  // Ensure row exists idempotently before row-level lock
  await tx.$executeRaw`
    INSERT INTO "NumberSeries" (
      "id", "companyId", "docType", "financialYear",
      "prefix", "separator", "paddingDigits", "startingNumber", "nextNumber",
      "createdAt", "updatedAt"
    )
    VALUES (
      gen_random_uuid(),
      ${params.companyId}::uuid,
      ${params.docType}::"SeriesDocType",
      ${params.financialYear},
      ${defaultPrefix},
      '/',
      3,
      1,
      1,
      NOW(),
      NOW()
    )
    ON CONFLICT ("companyId", "docType", "financialYear") DO NOTHING
  `;

  const lockedRows = await tx.$queryRaw<
    Array<{
      id: string;
      prefix: string;
      separator: string;
      paddingDigits: number;
      startingNumber: number;
      nextNumber: number;
    }>
  >`
    SELECT "id", "prefix", "separator", "paddingDigits", "startingNumber", "nextNumber"
    FROM "NumberSeries"
    WHERE "companyId" = ${params.companyId}::uuid
      AND "docType" = ${params.docType}::"SeriesDocType"
      AND "financialYear" = ${params.financialYear}
    FOR UPDATE
  `;

  const series = lockedRows[0];
  if (!series) {
    throw new Error("Failed to lock NumberSeries row");
  }

  const seq = Math.max(series.nextNumber, series.startingNumber);
  const padded = String(seq).padStart(series.paddingDigits, "0");
  const sep = series.separator || "/";
  const formatted = `${series.prefix}${sep}${params.financialYear}${sep}${padded}`;

  if (formatted.length > 16 || !INVOICE_NUMBER_REGEX.test(formatted)) {
    throw new Error(
      `Generated number "${formatted}" exceeds GST 16-character limit or has invalid characters. Shorten your prefix in Company Settings.`
    );
  }

  await tx.numberSeries.update({
    where: { id: series.id },
    data: { nextNumber: seq + 1 }
  });

  return formatted;
}

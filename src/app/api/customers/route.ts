import { NextRequest, NextResponse } from "next/server";
import Papa from "papaparse";
import { prismaSystem } from "@/lib/db";
import {
  ALL_ROLES,
  jsonErrorResponse,
   runTenantAction,
  WRITE_ROLES
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import { customerSchema } from "@/lib/validation";
import { writeAuditLog } from "@/lib/audit";

export async function GET(req: NextRequest) {
  try {
    const q = (req.nextUrl.searchParams.get("q") || "").trim();
    const customers = await runTenantAction(ALL_ROLES, (_ctx, tx) =>
      tx.customer.findMany({
        where: {
          isArchived: false,
          ...(q
            ? {
                OR: [
                  { legalName: { contains: q, mode: "insensitive" } },
                  { gstin: { contains: q, mode: "insensitive" } },
                  { contactPerson: { contains: q, mode: "insensitive" } }
                ]
              }
            : {})
        },
        orderBy: { legalName: "asc" }
      })
    );
    return jsonSafe({ customers });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const contentType = req.headers.get("content-type") || "";

    // CSV bulk import mode
    if (contentType.includes("text/csv") || req.nextUrl.searchParams.get("csv") === "1") {
      const csvText = contentType.includes("application/json")
        ? String(((await req.json()) as { csv?: string }).csv || "")
        : await req.text();

      const parsedCsv = Papa.parse<Record<string, string>>(csvText, {
        header: true,
        skipEmptyLines: true
      });

      const allStates = await prismaSystem.gstState.findMany();
      const byCode = new Map(allStates.map((s) => [s.code, s]));
      const byName = new Map(allStates.map((s) => [s.name.toLowerCase(), s]));

      const imported = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
        let count = 0;
        let skipped = 0;
        const errors: string[] = [];
        const existingNames = new Set(
          (
            await tx.customer.findMany({
              where: { companyId: ctx.companyId, isArchived: false },
              select: { legalName: true }
            })
          ).map((c) => c.legalName.trim().toLowerCase())
        );

        for (let idx = 0; idx < parsedCsv.data.length; idx++) {
          const row = parsedCsv.data[idx] || {};
          const rawState = (row.stateCode || row.state || "27").trim();
          const st =
            byCode.get(rawState.padStart(2, "0")) ||
            byName.get(rawState.toLowerCase());

          if (!st) {
            errors.push(`Row ${idx + 2}: Unknown state "${rawState}"`);
            continue;
          }

          const candidate = customerSchema.safeParse({
            legalName: row.legalName || row.name || "",
            addressLine1: row.addressLine1 || row.address || "",
            addressLine2: row.addressLine2 || null,
            addressLine3: row.addressLine3 || null,
            stateCode: st.code,
            defaultPlaceOfSupplyCode: st.code,
            gstin: row.gstin || null,
            pan: row.pan || null,
            contactPerson: row.contactPerson || null,
            contactEmailOrPhone: row.contactEmailOrPhone || row.email || null,
            email: row.email || null,
            phone: row.phone || null
          });

          if (!candidate.success) {
            errors.push(
              `Row ${idx + 2}: ${candidate.error.issues[0]?.message || "Invalid row"}`
            );
            continue;
          }

          const d = candidate.data;
          if (existingNames.has(d.legalName.trim().toLowerCase())) {
            skipped += 1;
            continue;
          }
          existingNames.add(d.legalName.trim().toLowerCase());
          await tx.customer.create({
            data: {
              companyId: ctx.companyId,
              legalName: d.legalName,
              addressLine1: d.addressLine1,
              addressLine2: d.addressLine2 || null,
              addressLine3: d.addressLine3 || null,
              country: d.country,
              stateName: st.name,
              stateCode: st.code,
              defaultPlaceOfSupplyState: st.name,
              defaultPlaceOfSupplyCode: st.code,
              gstin: d.gstin || null,
              pan: d.pan || null,
              contactPerson: d.contactPerson || null,
              contactEmailOrPhone: d.contactEmailOrPhone || null,
              email: d.email || null,
              phone: d.phone || null
            }
          });
          count += 1;
        }

        await writeAuditLog(tx, {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          action: "CUSTOMERS_CSV_IMPORTED",
          entityType: "Customer",
          entityId: "bulk",
          metadata: { importedCount: count, skippedCount: skipped, errorCount: errors.length }
        });

        return { importedCount: count, skippedCount: skipped, errors };
      });

      return jsonSafe(imported, 201);
    }

    // Single customer creation
    const body = await req.json();
    const parsed = customerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid customer" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const [st, posSt] = await Promise.all([
      prismaSystem.gstState.findUnique({ where: { code: d.stateCode } }),
      prismaSystem.gstState.findUnique({ where: { code: d.defaultPlaceOfSupplyCode } })
    ]);
    if (!st || !posSt) {
      return NextResponse.json({ error: "Invalid GST state code" }, { status: 400 });
    }

    const customer = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const created = await tx.customer.create({
        data: {
          companyId: ctx.companyId,
          legalName: d.legalName,
          addressLine1: d.addressLine1,
          addressLine2: d.addressLine2 || null,
          addressLine3: d.addressLine3 || null,
          country: d.country,
          stateName: st.name,
          stateCode: st.code,
          defaultPlaceOfSupplyState: posSt.name,
          defaultPlaceOfSupplyCode: posSt.code,
          gstin: d.gstin || null,
          pan: d.pan || null,
          contactPerson: d.contactPerson || null,
          contactEmailOrPhone: d.contactEmailOrPhone || d.email || d.phone || null,
          email: d.email || null,
          phone: d.phone || null,
          defaultCurrency: d.defaultCurrency,
          defaultDueDays: d.defaultDueDays ?? null
        }
      });

      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "CUSTOMER_CREATED",
        entityType: "Customer",
        entityId: created.id,
        metadata: { legalName: created.legalName }
      });

      return created;
    });

    return jsonSafe({ customer }, 201);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

import { NextRequest, NextResponse } from "next/server";
import { prismaSystem } from "@/lib/db";
import {
  formatDateDdMmYyyy,
  formatIndianMoneyPaise,
  parseDateInputToUtc
} from "@/lib/indian-format";
import {
  ALL_ROLES,
  jsonErrorResponse,
  runTenantAction,
  WRITE_ROLES
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import { getCustomerStatementLedger } from "@/lib/services/money-service";
import { customerSchema } from "@/lib/validation";
import { writeAuditLog } from "@/lib/audit";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const mode = req.nextUrl.searchParams.get("mode");

    if (mode === "statement") {
      const fromStr = req.nextUrl.searchParams.get("from");
      const toStr = req.nextUrl.searchParams.get("to");
      const format = req.nextUrl.searchParams.get("format") || "json";

      const stmt = await runTenantAction(ALL_ROLES, (ctx, tx) =>
        getCustomerStatementLedger(tx, {
          companyId: ctx.companyId,
          customerId: id,
          ...(fromStr ? { fromDate: parseDateInputToUtc(fromStr) } : {}),
          ...(toStr ? { toDate: parseDateInputToUtc(toStr) } : {})
        })
      );

      if (format === "csv") {
        const rows = [
          ["Date", "Type", "Reference", "Description", "Debit (INR)", "Credit (INR)", "Running Balance (INR)"],
          ...stmt.entries.map((e) => [
            formatDateDdMmYyyy(e.date),
            e.type,
            e.reference,
            `"${e.description.replace(/"/g, '""')}"`,
            formatIndianMoneyPaise(e.debitPaise),
            formatIndianMoneyPaise(e.creditPaise),
            formatIndianMoneyPaise(e.runningBalancePaise)
          ])
        ];
        const csv = rows.map((r) => r.join(",")).join("\n");
        return new NextResponse(csv, {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="statement-${stmt.customer.legalName.replace(/[^A-Za-z0-9]+/g, "-")}.csv"`
          }
        });
      }

      return jsonSafe(stmt);
    }

    const customer = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const row = await tx.customer.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!row) throw new Error("Customer not found");
      return row;
    });

    return jsonSafe({ customer });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = customerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      );
    }
    const d = parsed.data;
    const [st, posSt] = await Promise.all([
      prismaSystem.gstState.findUnique({ where: { code: d.stateCode } }),
      prismaSystem.gstState.findUnique({ where: { code: d.defaultPlaceOfSupplyCode } })
    ]);
    if (!st || !posSt) {
      return NextResponse.json({ error: "Invalid state code" }, { status: 400 });
    }

    const updated = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const existing = await tx.customer.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!existing) throw new Error("Customer not found");

      const row = await tx.customer.update({
        where: { id: existing.id },
        data: {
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
          contactEmailOrPhone: d.contactEmailOrPhone || null,
          email: d.email || null,
          phone: d.phone || null,
          defaultCurrency: d.defaultCurrency,
          defaultDueDays: d.defaultDueDays ?? null
        }
      });

      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "CUSTOMER_UPDATED",
        entityType: "Customer",
        entityId: row.id
      });

      return row;
    });

    return jsonSafe({ customer: updated });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const existing = await tx.customer.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!existing) throw new Error("Customer not found");
      await tx.customer.update({
        where: { id: existing.id },
        data: { isArchived: true }
      });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "CUSTOMER_ARCHIVED",
        entityType: "Customer",
        entityId: existing.id
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

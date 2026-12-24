import { NextRequest, NextResponse } from "next/server";
import {
  ALL_ROLES,
  jsonErrorResponse,
  runTenantAction,
  WRITE_ROLES
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import { recordCompanyExpense } from "@/lib/services/business-service";
import { expenseInputSchema } from "@/lib/validation";
import { parseDateInputToUtc } from "@/lib/indian-format";
import { writeAuditLog } from "@/lib/audit";

export async function GET() {
  try {
    const expenses = await runTenantAction(ALL_ROLES, (ctx, tx) =>
      tx.expense.findMany({
        where: { companyId: ctx.companyId },
        orderBy: { expenseDate: "desc" }
      })
    );
    return jsonSafe({ expenses });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = expenseInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid expense" },
        { status: 400 }
      );
    }

    const expense = await runTenantAction(WRITE_ROLES, (ctx, tx) =>
      recordCompanyExpense(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        input: parsed.data
      })
    );
    return jsonSafe({ expense }, 201);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing expense id" }, { status: 400 });
    }
    const parsed = expenseInputSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid expense" },
        { status: 400 }
      );
    }
    const d = parsed.data;
    const taxablePaise = BigInt(Math.round(d.taxableAmountRupees * 100));
    const gstRateBps = Math.round(d.gstRatePct * 100);
    const gstPaise = BigInt(Math.round((Number(taxablePaise) * gstRateBps) / 10000));

    const expense = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const existing = await tx.expense.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw new Error("Expense not found");
      const updated = await tx.expense.update({
        where: { id: existing.id },
        data: {
          expenseDate: parseDateInputToUtc(d.expenseDate),
          vendorName: d.vendorName,
          vendorGstin: d.vendorGstin || null,
          category: d.category,
          description: d.description,
          sacOrHsnCode: d.sacOrHsnCode || null,
          taxableAmountPaise: taxablePaise,
          gstRateBps,
          gstAmountPaise: gstPaise,
          totalAmountPaise: taxablePaise + gstPaise,
          itcEligible: d.itcEligible,
          paymentMethod: d.paymentMethod,
          referenceNumber: d.referenceNumber || null
        }
      });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "EXPENSE_UPDATED",
        entityType: "Expense",
        entityId: updated.id
      });
      return updated;
    });
    return jsonSafe({ expense });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing expense id" }, { status: 400 });
    }
    await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const existing = await tx.expense.findFirst({ where: { id, companyId: ctx.companyId } });
      if (!existing) throw new Error("Expense not found");
      await tx.expense.delete({ where: { id: existing.id } });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "EXPENSE_DELETED",
        entityType: "Expense",
        entityId: existing.id,
        metadata: { vendorName: existing.vendorName, totalPaise: existing.totalAmountPaise.toString() }
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

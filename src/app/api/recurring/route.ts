import { NextRequest, NextResponse } from "next/server";
import {
  ALL_ROLES,
  jsonErrorResponse,
  runTenantAction,
  WRITE_ROLES
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import {
  createRecurringSchedule,
  generateDueRecurringDrafts
} from "@/lib/services/automation-service";
import { recurringScheduleInputSchema } from "@/lib/validation";
import { parseDateInputToUtc } from "@/lib/indian-format";
import { writeAuditLog } from "@/lib/audit";
import type { Prisma } from "@prisma/client";

export async function GET() {
  try {
    const schedules = await runTenantAction(ALL_ROLES, (ctx, tx) =>
      tx.recurringInvoiceSchedule.findMany({
        where: { companyId: ctx.companyId },
        include: { customer: { select: { legalName: true } } },
        orderBy: { nextRunDate: "asc" }
      })
    );
    return jsonSafe({ schedules });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (body && typeof body === "object" && body.action === "run_due") {
      const res = await runTenantAction(WRITE_ROLES, (ctx, tx) =>
        generateDueRecurringDrafts(tx, {
          companyId: ctx.companyId,
          actorUserId: ctx.userId
        })
      );
      return jsonSafe(res);
    }

    const parsed = recurringScheduleInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid recurring schedule" },
        { status: 400 }
      );
    }

    const schedule = await runTenantAction(WRITE_ROLES, (ctx, tx) =>
      createRecurringSchedule(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        input: parsed.data
      })
    );

    return jsonSafe({ schedule }, 201);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing schedule id" }, { status: 400 });
    }
    const body = (await req.json()) as {
      isActive?: boolean;
      name?: string;
      customerId?: string;
      frequency?: "WEEKLY" | "MONTHLY" | "QUARTERLY" | "YEARLY";
      nextRunDate?: string;
      dueDays?: number | null;
      gstRatePct?: number;
      description?: string;
      sacOrHsnCode?: string;
      amountRupees?: number;
    };

    if (body.name !== undefined && body.name.trim().length < 2) {
      return NextResponse.json({ error: "Schedule name is required" }, { status: 400 });
    }
    if (body.amountRupees !== undefined && !(Number(body.amountRupees) > 0)) {
      return NextResponse.json({ error: "Amount must be greater than 0" }, { status: 400 });
    }
    if (body.sacOrHsnCode !== undefined && !/^[0-9]{4,8}$/.test(body.sacOrHsnCode)) {
      return NextResponse.json({ error: "Enter a valid 4 to 8 digit SAC/HSN code" }, { status: 400 });
    }

    const schedule = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const existing = await tx.recurringInvoiceSchedule.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!existing) throw new Error("Recurring schedule not found");

      if (body.customerId) {
        const cust = await tx.customer.findFirst({
          where: { id: body.customerId, companyId: ctx.companyId }
        });
        if (!cust) throw new Error("Customer not found");
      }

      let linesTemplate: Prisma.InputJsonValue | undefined;
      if (
        body.amountRupees !== undefined ||
        body.description !== undefined ||
        body.sacOrHsnCode !== undefined
      ) {
        const lines = Array.isArray(existing.linesTemplate)
          ? (existing.linesTemplate as Array<Record<string, unknown>>).map((l) => ({ ...l }))
          : [];
        const first = lines[0] || { itemType: "SERVICE", quantity: 1, discountRupees: 0 };
        if (body.amountRupees !== undefined) first.unitRateRupees = Number(body.amountRupees);
        if (body.description !== undefined) first.description = body.description.trim();
        if (body.sacOrHsnCode !== undefined) first.sacOrHsnCode = body.sacOrHsnCode;
        lines[0] = first;
        linesTemplate = lines as unknown as Prisma.InputJsonValue;
      }

      const updated = await tx.recurringInvoiceSchedule.update({
        where: { id: existing.id },
        data: {
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
          ...(body.name !== undefined ? { name: body.name.trim() } : {}),
          ...(body.customerId ? { customerId: body.customerId } : {}),
          ...(body.frequency ? { frequency: body.frequency } : {}),
          ...(body.nextRunDate ? { nextRunDate: parseDateInputToUtc(body.nextRunDate) } : {}),
          ...(body.dueDays !== undefined ? { dueDays: body.dueDays } : {}),
          ...(body.gstRatePct !== undefined
            ? { gstRateBps: Math.round(Number(body.gstRatePct) * 100) }
            : {}),
          ...(linesTemplate ? { linesTemplate } : {})
        },
        include: { customer: { select: { legalName: true } } }
      });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "RECURRING_SCHEDULE_UPDATED",
        entityType: "RecurringInvoiceSchedule",
        entityId: updated.id,
        metadata: { isActive: updated.isActive }
      });
      return updated;
    });
    return jsonSafe({ schedule });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing schedule id" }, { status: 400 });
    }
    await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const existing = await tx.recurringInvoiceSchedule.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!existing) throw new Error("Recurring schedule not found");
      await tx.recurringInvoiceSchedule.delete({ where: { id: existing.id } });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "RECURRING_SCHEDULE_DELETED",
        entityType: "RecurringInvoiceSchedule",
        entityId: existing.id,
        metadata: { name: existing.name }
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

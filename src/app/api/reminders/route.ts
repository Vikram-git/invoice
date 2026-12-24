import { NextRequest, NextResponse } from "next/server";
import {
  ALL_ROLES,
  jsonErrorResponse,
  requireCompanyContext,
  runTenantAction,
  WRITE_ROLES
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import { runScheduledPaymentReminders } from "@/lib/services/automation-service";
import { writeAuditLog } from "@/lib/audit";

export async function GET() {
  try {
    const data = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const [rules, emailLogs] = await Promise.all([
        tx.paymentReminderRule.findMany({
          where: { companyId: ctx.companyId },
          orderBy: { daysOffset: "asc" }
        }),
        tx.emailDeliveryLog.findMany({
          where: { companyId: ctx.companyId },
          orderBy: { createdAt: "desc" },
          take: 50
        })
      ]);
      return { rules, emailLogs };
    });
    return jsonSafe(data);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "run_now" | "toggle_rule" | "create_rule" | "update_rule";
      ruleId?: string;
      isEnabled?: boolean;
      label?: string;
      daysOffset?: number;
    };

    if (body.action === "create_rule" || (body.label && typeof body.daysOffset === "number")) {
      const created = await runTenantAction(WRITE_ROLES, (ctx, tx) =>
        tx.paymentReminderRule.upsert({
          where: {
            companyId_daysOffset: {
              companyId: ctx.companyId,
              daysOffset: Number(body.daysOffset)
            }
          },
          update: {
            label: String(body.label),
            isEnabled: true
          },
          create: {
            companyId: ctx.companyId,
            label: String(body.label),
            daysOffset: Number(body.daysOffset),
            isEnabled: true
          }
        })
      );
      return jsonSafe({ rule: created }, 201);
    }

    if (body.action === "toggle_rule" && body.ruleId) {
      const updated = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
        const rule = await tx.paymentReminderRule.findFirst({
          where: { id: body.ruleId, companyId: ctx.companyId }
        });
        if (!rule) throw new Error("Rule not found");
        return tx.paymentReminderRule.update({
          where: { id: rule.id },
          data: { isEnabled: Boolean(body.isEnabled) }
        });
      });
      return jsonSafe({ rule: updated });
    }

    if (body.action === "update_rule" && body.ruleId) {
      const label = String(body.label || "").trim();
      const daysOffset = Number(body.daysOffset);
      if (label.length < 2) {
        return NextResponse.json({ error: "Rule name is required" }, { status: 400 });
      }
      if (!Number.isInteger(daysOffset) || daysOffset < -60 || daysOffset > 365) {
        return NextResponse.json(
          { error: "Days from due date must be a whole number between -60 and 365" },
          { status: 400 }
        );
      }
      const updated = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
        const rule = await tx.paymentReminderRule.findFirst({
          where: { id: body.ruleId, companyId: ctx.companyId }
        });
        if (!rule) throw new Error("Rule not found");
        const clash = await tx.paymentReminderRule.findFirst({
          where: { companyId: ctx.companyId, daysOffset, NOT: { id: rule.id } }
        });
        if (clash) throw new Error(`Another rule already runs at ${daysOffset} days ("${clash.label}")`);
        return tx.paymentReminderRule.update({
          where: { id: rule.id },
          data: { label, daysOffset }
        });
      });
      return jsonSafe({ rule: updated });
    }

    if (body.action === "run_now") {
      const ctx = await requireCompanyContext(WRITE_ROLES);
      const summary = await runScheduledPaymentReminders(ctx.companyId);
      return jsonSafe(summary);
    }

    return NextResponse.json({ error: "Unknown reminder action" }, { status: 400 });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing rule id" }, { status: 400 });
    }
    await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const rule = await tx.paymentReminderRule.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!rule) throw new Error("Rule not found");
      await tx.paymentReminderRule.delete({ where: { id: rule.id } });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "REMINDER_RULE_DELETED",
        entityType: "PaymentReminderRule",
        entityId: rule.id,
        metadata: { label: rule.label, daysOffset: rule.daysOffset }
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

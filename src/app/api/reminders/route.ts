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
      action?: "run_now" | "toggle_rule" | "create_rule";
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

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

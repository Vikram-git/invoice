import { NextRequest, NextResponse } from "next/server";
import type { SubscriptionPlanTier } from "@prisma/client";
import { ADMIN_ROLES, ALL_ROLES, jsonErrorResponse, runTenantAction } from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import { writeAuditLog } from "@/lib/audit";

const PLAN_CATALOG: Record<
  SubscriptionPlanTier,
  { pricePaise: bigint; seatLimit: number; invoicesPerMonthLimit: number }
> = {
  STARTER: { pricePaise: 499900n, seatLimit: 3, invoicesPerMonthLimit: 100 },
  GROWTH: { pricePaise: 1199900n, seatLimit: 15, invoicesPerMonthLimit: 1000 },
  ENTERPRISE: { pricePaise: 2999900n, seatLimit: 100, invoicesPerMonthLimit: 10000 }
};

export async function GET() {
  try {
    const data = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const sub = await tx.companySubscription.findUnique({
        where: { companyId: ctx.companyId }
      });
      return { subscription: sub, catalog: PLAN_CATALOG };
    });
    return jsonSafe(data);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      plan?: SubscriptionPlanTier;
      planTier?: SubscriptionPlanTier;
      billingCycle?: string;
    };
    const plan = body.plan || body.planTier || "GROWTH";
    const spec = PLAN_CATALOG[plan];
    if (!spec) {
      return NextResponse.json({ error: "Invalid plan tier" }, { status: 400 });
    }

    const updated = await runTenantAction(ADMIN_ROLES, async (ctx, tx) => {
      const now = new Date();
      const end = new Date(now);
      end.setFullYear(end.getFullYear() + 1);

      const sub = await tx.companySubscription.upsert({
        where: { companyId: ctx.companyId },
        update: {
          plan,
          status: "ACTIVE",
          billingCycle: body.billingCycle || "ANNUAL",
          pricePaise: spec.pricePaise,
          seatLimit: spec.seatLimit,
          invoicesPerMonthLimit: spec.invoicesPerMonthLimit,
          currentPeriodStart: now,
          currentPeriodEnd: end
        },
        create: {
          companyId: ctx.companyId,
          plan,
          status: "ACTIVE",
          billingCycle: body.billingCycle || "ANNUAL",
          pricePaise: spec.pricePaise,
          seatLimit: spec.seatLimit,
          invoicesPerMonthLimit: spec.invoicesPerMonthLimit,
          currentPeriodStart: now,
          currentPeriodEnd: end
        }
      });

      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "SUBSCRIPTION_PLAN_CHANGED",
        entityType: "CompanySubscription",
        entityId: sub.id,
        metadata: { plan, billingCycle: sub.billingCycle }
      });

      return sub;
    });

    return jsonSafe({ subscription: updated });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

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

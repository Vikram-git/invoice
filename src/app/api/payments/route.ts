import { NextRequest, NextResponse } from "next/server";
import { jsonErrorResponse, runTenantAction, WRITE_ROLES } from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import {
  recordPaymentOnInvoice,
  voidPayment
} from "@/lib/services/money-service";
import { paymentInputSchema } from "@/lib/validation";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = paymentInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid payment data" },
        { status: 400 }
      );
    }

    const res = await runTenantAction(WRITE_ROLES, (ctx, tx) =>
      recordPaymentOnInvoice(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        input: parsed.data
      })
    );

    return jsonSafe(res, 201);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const paymentId = req.nextUrl.searchParams.get("id") || "";
    const reason = req.nextUrl.searchParams.get("reason") || "Voided by accountant";
    if (!paymentId) {
      return NextResponse.json({ error: "Missing payment id" }, { status: 400 });
    }
    const updatedInvoice = await runTenantAction(WRITE_ROLES, (ctx, tx) =>
      voidPayment(tx, {
        companyId: ctx.companyId,
        paymentId,
        reason,
        actorUserId: ctx.userId
      })
    );
    return jsonSafe({ invoice: updatedInvoice });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

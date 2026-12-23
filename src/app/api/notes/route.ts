import { NextRequest, NextResponse } from "next/server";
import {
  ALL_ROLES,
  jsonErrorResponse,
  requireCompanyContext,
  runTenantAction,
  WRITE_ROLES
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import { createAndIssueCreditOrDebitNote } from "@/lib/services/money-service";
import { noteInputSchema } from "@/lib/validation";

export async function GET() {
  try {
    const notes = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const [creditNotes, debitNotes] = await Promise.all([
        tx.creditNote.findMany({
          where: { companyId: ctx.companyId },
          include: {
            customer: { select: { legalName: true } },
            invoice: { select: { invoiceNumber: true } }
          },
          orderBy: { issueDate: "desc" }
        }),
        tx.debitNote.findMany({
          where: { companyId: ctx.companyId },
          include: {
            customer: { select: { legalName: true } },
            invoice: { select: { invoiceNumber: true } }
          },
          orderBy: { issueDate: "desc" }
        })
      ]);
      return { creditNotes, debitNotes };
    });
    return jsonSafe(notes);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = noteInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid note input" },
        { status: 400 }
      );
    }

    const ctx = await requireCompanyContext(WRITE_ROLES);
    const created = await createAndIssueCreditOrDebitNote({
      companyId: ctx.companyId,
      actorUserId: ctx.userId,
      input: parsed.data
    });

    return jsonSafe({ note: created }, 201);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

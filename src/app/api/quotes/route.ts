import { NextRequest, NextResponse } from "next/server";
import {
  ALL_ROLES,
  jsonErrorResponse,
  requireCompanyContext,
  runTenantAction,
  WRITE_ROLES
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import {
  convertSalesDocumentToDraftInvoice,
  createAndIssueSalesDocument
} from "@/lib/services/automation-service";
import { salesDocumentInputSchema } from "@/lib/validation";

export async function GET() {
  try {
    const documents = await runTenantAction(ALL_ROLES, (ctx, tx) =>
      tx.salesDocument.findMany({
        where: { companyId: ctx.companyId },
        include: {
          customer: { select: { legalName: true } },
          lines: { orderBy: { lineNumber: "asc" } }
        },
        orderBy: { createdAt: "desc" }
      })
    );
    return jsonSafe({ documents });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (body && typeof body === "object" && ("convertId" in body || "salesDocumentId" in body)) {
      const targetId = String(body.convertId || body.salesDocumentId);
      const draft = await runTenantAction(WRITE_ROLES, (ctx, tx) =>
        convertSalesDocumentToDraftInvoice(tx, {
          companyId: ctx.companyId,
          salesDocumentId: targetId,
          actorUserId: ctx.userId
        })
      );
      return jsonSafe({ invoice: draft }, 201);
    }

    const parsed = salesDocumentInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid document" },
        { status: 400 }
      );
    }

    const ctx = await requireCompanyContext(WRITE_ROLES);
    const created = await createAndIssueSalesDocument({
      companyId: ctx.companyId,
      actorUserId: ctx.userId,
      input: parsed.data
    });

    return jsonSafe({ document: created }, 201);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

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
import { writeAuditLog } from "@/lib/audit";

const MANUAL_STATUSES = ["ISSUED", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"] as const;
type ManualStatus = (typeof MANUAL_STATUSES)[number];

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

export async function PATCH(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing document id" }, { status: 400 });
    }
    const body = await req.json();

    if (body && typeof body === "object" && "status" in body && !("lines" in body)) {
      const status = String(body.status) as ManualStatus;
      if (!MANUAL_STATUSES.includes(status)) {
        return NextResponse.json({ error: "Invalid status" }, { status: 400 });
      }
      const document = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
        const doc = await tx.salesDocument.findFirst({
          where: { id, companyId: ctx.companyId }
        });
        if (!doc) throw new Error("Document not found");
        if (doc.status === "CONVERTED") {
          throw new Error("This document is already converted to an invoice");
        }
        const updated = await tx.salesDocument.update({
          where: { id: doc.id },
          data: { status }
        });
        await writeAuditLog(tx, {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          action: "SALES_DOC_STATUS_CHANGED",
          entityType: "SalesDocument",
          entityId: doc.id,
          metadata: { from: doc.status, to: status }
        });
        return updated;
      });
      return jsonSafe({ document });
    }

    const parsed = salesDocumentInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid document" },
        { status: 400 }
      );
    }
    const ctx = await requireCompanyContext(WRITE_ROLES);
    const document = await createAndIssueSalesDocument({
      companyId: ctx.companyId,
      actorUserId: ctx.userId,
      input: parsed.data,
      existingId: id
    });
    return jsonSafe({ document });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing document id" }, { status: 400 });
    }
    await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const doc = await tx.salesDocument.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!doc) throw new Error("Document not found");
      if (doc.status === "CONVERTED") {
        throw new Error(
          "This document is already converted to an invoice and cannot be deleted"
        );
      }
      await tx.salesDocument.delete({ where: { id: doc.id } });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "SALES_DOC_DELETED",
        entityType: "SalesDocument",
        entityId: doc.id,
        metadata: { docType: doc.docType, documentNumber: doc.documentNumber }
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

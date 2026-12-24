import { NextRequest, NextResponse } from "next/server";
import type { CopyLabel } from "@/lib/pdf/invoice-template-model";
import {
  ALL_ROLES,
  jsonErrorResponse,
  requireCompanyContext,
  runTenantAction,
  WRITE_ROLES
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import {
  buildRenderModelFromInvoiceRecord,
  cancelIssuedInvoice,
  deleteDraftInvoice,
  duplicateInvoiceToDraft,
  issueDraftInvoice,
  saveDraftInvoice
} from "@/lib/services/invoice-service";
import { emailInvoicePdf, createInvoiceShareLink } from "@/lib/services/automation-service";
import { generateInvoiceIrnAndQr } from "@/lib/services/business-service";
import { invoiceInputSchema } from "@/lib/validation";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const copyParam = req.nextUrl.searchParams.get("copy");
    const copyLabel: CopyLabel =
      copyParam === "duplicate" ? "DUPLICATE FOR SUPPLIER" : "ORIGINAL FOR RECIPIENT";

    const data = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id, companyId: ctx.companyId },
        include: {
          customer: true,
          lines: { orderBy: { lineNumber: "asc" } },
          payments: { where: { isVoided: false }, orderBy: { paymentDate: "desc" } },
          creditNotes: { orderBy: { createdAt: "desc" } },
          debitNotes: { orderBy: { createdAt: "desc" } },
          emailLogs: { orderBy: { createdAt: "desc" }, take: 20 }
        }
      });
      if (!invoice) {
        throw new Error("Invoice not found");
      }
      const renderModel = await buildRenderModelFromInvoiceRecord(
        tx,
        invoice.id,
        ctx.companyId,
        copyLabel
      );
      return { invoice, renderModel };
    });

    return jsonSafe(data);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = await req.json();
    const parsed = invoiceInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid invoice payload" },
        { status: 400 }
      );
    }

    const updated = await runTenantAction(WRITE_ROLES, (ctx, tx) =>
      saveDraftInvoice(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        invoiceId: id,
        input: parsed.data
      })
    );

    return jsonSafe({ invoice: updated });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const body = (await req.json()) as {
      action:
        | "issue"
        | "duplicate"
        | "cancel"
        | "email"
        | "whatsapp"
        | "share_link"
        | "share"
        | "generate_irn"
        | "einvoice";
      reason?: string;
      recipientEmail?: string;
      toEmail?: string;
      recipientPhone?: string;
      phone?: string;
      customMessage?: string;
      expiresInDays?: number;
      allowPaymentLink?: boolean;
    };

    const ctx = await requireCompanyContext(WRITE_ROLES);
    const fwdHost = req.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
    const rawProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const isPublicHost = Boolean(
      fwdHost && !fwdHost.startsWith("localhost") && !fwdHost.startsWith("127.0.0.1")
    );
    const fwdProto = isPublicHost ? "https" : rawProto || "http";
    const origin = fwdHost ? `${fwdProto}://${fwdHost}` : req.nextUrl.origin;

    if (body.action === "issue") {
      const issued = await issueDraftInvoice({
        companyId: ctx.companyId,
        invoiceId: id,
        actorUserId: ctx.userId
      });
      return jsonSafe({ invoice: issued });
    }

    if (body.action === "duplicate") {
      const duplicated = await runTenantAction(WRITE_ROLES, (c, tx) =>
        duplicateInvoiceToDraft(tx, {
          companyId: c.companyId,
          sourceInvoiceId: id,
          actorUserId: c.userId
        })
      );
      return jsonSafe({ invoice: duplicated }, 201);
    }

    if (body.action === "cancel") {
      if (!body.reason || body.reason.trim().length < 3) {
        return NextResponse.json(
          { error: "Cancellation reason is required" },
          { status: 400 }
        );
      }
      const cancelled = await cancelIssuedInvoice({
        companyId: ctx.companyId,
        invoiceId: id,
        reason: body.reason,
        actorUserId: ctx.userId
      });
      return jsonSafe({ invoice: cancelled });
    }

    if (body.action === "email") {
      const recipientEmail = (body.recipientEmail || body.toEmail || "").trim();
      if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
        return NextResponse.json(
          { error: "Enter a valid recipient email address" },
          { status: 400 }
        );
      }
      const log = await emailInvoicePdf({
        companyId: ctx.companyId,
        invoiceId: id,
        recipientEmail,
        customMessage: body.customMessage,
        actorUserId: ctx.userId,
        baseUrl: origin,
        isPublicHost
      });
      if (log.status === "FAILED") {
        return jsonSafe(
          { error: log.errorMessage || "Email delivery failed", log },
          502
        );
      }
      return jsonSafe({ log });
    }

    if (
      body.action === "whatsapp" ||
      body.action === "share_link" ||
      body.action === "share"
    ) {
      const recipientPhone =
        body.recipientPhone !== undefined
          ? body.recipientPhone
          : body.phone !== undefined
            ? body.phone
            : undefined;
      const share = await runTenantAction(WRITE_ROLES, (c, tx) =>
        createInvoiceShareLink(tx, {
          companyId: c.companyId,
          invoiceId: id,
          actorUserId: c.userId,
          expiresInDays: body.expiresInDays ?? 30,
          allowPaymentLink: body.allowPaymentLink ?? true,
          baseUrl: origin,
          recipientPhone,
          customMessage: body.customMessage,
          channel: body.action === "whatsapp" ? "WHATSAPP" : "LINK"
        })
      );
      return jsonSafe(share);
    }

    if (body.action === "generate_irn" || body.action === "einvoice") {
      const updated = await generateInvoiceIrnAndQr({
        companyId: ctx.companyId,
        invoiceId: id,
        actorUserId: ctx.userId
      });
      return jsonSafe({ invoice: updated });
    }

    return NextResponse.json({ error: "Unknown invoice action" }, { status: 400 });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    await runTenantAction(WRITE_ROLES, (ctx, tx) =>
      deleteDraftInvoice(tx, {
        companyId: ctx.companyId,
        invoiceId: id,
        actorUserId: ctx.userId
      })
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

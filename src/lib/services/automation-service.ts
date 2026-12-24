import { Prisma } from "@prisma/client";
import QRCode from "qrcode";
import type { z } from "zod";
import { createTenantScopedToken, parseTenantScopedToken } from "../crypto";
import { prismaSystem, withCompanyRls, type TenantTx } from "../db";
import { DEMO_EMAIL } from "../demo";
import { sendSystemEmail } from "../email";
import {
  computeDueTerms,
  formatDateDdMmYyyy,
  formatIndianMoneyPaise,
  getIndianFinancialYear,
  parseDateInputToUtc,
  toIsoDateOnly
} from "../indian-format";
import { calculateInvoiceTotals } from "../invoice-math";
import { buildInvoiceRenderModel } from "../pdf/invoice-template-model";
import { renderInvoicePdfBuffer } from "../pdf/pdf-renderer";
import { getPrivateObjectBuffer, putPrivateObject } from "../storage";
import type {
  recurringScheduleInputSchema,
  salesDocumentInputSchema
} from "../validation";
import { writeAuditLog } from "../audit";
import {
  buildRenderModelFromInvoiceRecord,
  recalculateInvoiceBalanceAndStatus,
  saveDraftInvoice
} from "./invoice-service";
import { allocateNextDocumentNumber } from "./numbering";

export type SalesDocInputDto = z.infer<typeof salesDocumentInputSchema>;
export type RecurringScheduleInputDto = z.infer<typeof recurringScheduleInputSchema>;

export function normalizeWhatsappPhone(
  rawPhone?: string | null,
  country = "India"
): string {
  let digits = (rawPhone || "").replace(/[^0-9]/g, "");
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = digits.slice(1);
  }
  if (digits.length === 10 && country.toLowerCase() === "india") {
    return `91${digits}`;
  }
  return digits;
}

export async function emailInvoicePdf(params: {
  companyId: string;
  invoiceId: string;
  recipientEmail: string;
  customMessage?: string;
  actorUserId?: string;
  baseUrl?: string;
  isPublicHost?: boolean;
}) {
  const ctxData = await withCompanyRls(params.companyId, async (tx) => {
    const inv = await tx.invoice.findFirst({
      where: { id: params.invoiceId, companyId: params.companyId },
      include: { company: true, customer: true }
    });
    if (!inv) {
      throw new Error("Invoice not found");
    }
    if (inv.status === "DRAFT") {
      throw new Error("Issue the invoice before emailing it to the customer");
    }
    return inv;
  });

  let pdfBytes: Buffer | null = null;
  if (ctxData.originalPdfKey) {
    try {
      pdfBytes = await getPrivateObjectBuffer(ctxData.originalPdfKey);
    } catch {
      pdfBytes = null;
    }
  }
  if (!pdfBytes) {
    const model = await withCompanyRls(params.companyId, (tx) =>
      buildRenderModelFromInvoiceRecord(
        tx,
        ctxData.id,
        params.companyId,
        "ORIGINAL FOR RECIPIENT"
      )
    );
    pdfBytes = await renderInvoicePdfBuffer(model);
  }

  let viewUrl = "";
  if (params.baseUrl && params.actorUserId) {
    try {
      const share = await withCompanyRls(params.companyId, (tx) =>
        createInvoiceShareLink(tx, {
          companyId: params.companyId,
          invoiceId: ctxData.id,
          actorUserId: params.actorUserId!,
          expiresInDays: 30,
          allowPaymentLink: true,
          baseUrl: params.baseUrl
        })
      );
      viewUrl = share.shareUrl;
    } catch {
      viewUrl = "";
    }
  }

  const invNo = ctxData.invoiceNumber || ctxData.id;
  const totalText = formatIndianMoneyPaise(ctxData.totalPaise, {
    showCurrencySymbol: true,
    currencyCode: ctxData.currencyCode
  });
  const dueText = ctxData.dueDate ? formatDateDdMmYyyy(ctxData.dueDate) : "As per PO";
  const subject = `Invoice ${invNo} from ${ctxData.company.legalName} (${totalText})`;
  const bodyNote = params.customMessage?.trim()
    ? `<p style="margin:12px 0;">${params.customMessage.trim()}</p>`
    : "";
  const onlineLinkHtml = viewUrl
    ? `<p style="margin:16px 0;"><a href="${viewUrl}" style="display:inline-block;background:#14B39A;color:#ffffff;text-decoration:none;padding:9px 16px;border-radius:6px;font-weight:bold;font-size:13px;">View Invoice Online &amp; Download PDF</a></p>`
    : "";
  const onlineLinkText = viewUrl ? `\nView online & download PDF: ${viewUrl}\n` : "";

  // On public demo deployments, never send external email from the owner's SMTP mailbox.
  let isDemoActor = false;
  if (params.actorUserId) {
    const actor = await prismaSystem.user.findUnique({
      where: { id: params.actorUserId },
      select: { email: true }
    });
    isDemoActor = actor?.email.toLowerCase() === DEMO_EMAIL;
  }

  const sendRes = await sendSystemEmail({
    to: params.recipientEmail.trim(),
    localOutboxOnly: isDemoActor && Boolean(params.isPublicHost),
    subject,
    text: `Dear ${ctxData.customer.legalName},\n\n${params.customMessage?.trim() ? `${params.customMessage.trim()}\n\n` : ""}Please find attached Invoice ${invNo} dated ${formatDateDdMmYyyy(ctxData.invoiceDate)} for ${totalText} (Due: ${dueText}).${onlineLinkText}\nRegards,\n${ctxData.company.legalName}`,
    html: `
      <div style="font-family:Arial,sans-serif;color:#0A2540;max-width:600px;">
        <h2 style="margin-bottom:4px;">${ctxData.company.legalName}</h2>
        <p style="color:#5A6B80;margin-top:0;">Invoice ${invNo}</p>
        <hr style="border:none;border-top:2px solid #14B39A;" />
        <p>Dear ${ctxData.customer.legalName},</p>
        ${bodyNote}
        <p>Please find attached invoice <strong>${invNo}</strong> dated <strong>${formatDateDdMmYyyy(ctxData.invoiceDate)}</strong> for <strong>${totalText}</strong> (Due: <strong>${dueText}</strong>).</p>
        ${onlineLinkHtml}
        <p style="font-size:12px;color:#5A6B80;">Please quote the invoice number with your payment.</p>
      </div>
    `,
    attachments: [
      {
        filename: `${invNo.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`,
        content: pdfBytes,
        contentType: "application/pdf"
      }
    ]
  });

  return withCompanyRls(params.companyId, async (tx) => {
    const log = await tx.emailDeliveryLog.create({
      data: {
        companyId: params.companyId,
        invoiceId: ctxData.id,
        category: "INVOICE",
        recipientEmail: params.recipientEmail.trim(),
        subject,
        status: sendRes.ok ? "SENT" : "FAILED",
        providerMessageId: sendRes.messageId || null,
        errorMessage: sendRes.error || null,
        triggeredByUserId: params.actorUserId || null
      }
    });

    if (sendRes.ok && ctxData.status === "ISSUED") {
      await tx.invoice.update({
        where: { id: ctxData.id },
        data: { status: "SENT", sentAt: new Date() }
      });
    }

    await writeAuditLog(tx, {
      companyId: params.companyId,
      actorUserId: params.actorUserId ?? null,
      action: sendRes.ok ? "INVOICE_EMAIL_SENT" : "INVOICE_EMAIL_FAILED",
      entityType: "Invoice",
      entityId: ctxData.id,
      metadata: {
        recipientEmail: params.recipientEmail.trim(),
        status: log.status
      }
    });

    return log;
  });
}

export async function createInvoiceShareLink(
  tx: TenantTx,
  params: {
    companyId: string;
    invoiceId: string;
    actorUserId: string;
    expiresInDays?: number;
    allowPaymentLink?: boolean;
    baseUrl?: string;
    recipientPhone?: string;
    customMessage?: string;
    channel?: "LINK" | "WHATSAPP";
  }
) {
  const inv = await tx.invoice.findFirst({
    where: { id: params.invoiceId, companyId: params.companyId },
    include: { company: true, customer: true }
  });
  if (!inv) {
    throw new Error("Invoice not found");
  }
  if (inv.status === "DRAFT") {
    throw new Error("Issue the invoice before generating a customer share link");
  }

  const { rawToken, tokenHash } = createTenantScopedToken(params.companyId);
  const expiresAt = new Date(
    Date.now() + (params.expiresInDays ?? 14) * 24 * 60 * 60 * 1000
  );

  const link = await tx.documentShareLink.create({
    data: {
      companyId: params.companyId,
      invoiceId: inv.id,
      tokenHash,
      expiresAt,
      allowPaymentLink: Boolean(
        (params.allowPaymentLink ?? true) && inv.company.enablePaymentLink
      ),
      createdByUserId: params.actorUserId
    }
  });

  const baseUrl = (
    params.baseUrl ||
    process.env.NEXT_PUBLIC_APP_URL ||
    "http://localhost:3000"
  ).replace(/\/$/, "");
  const shareUrl = `${baseUrl}/share/${rawToken}`;

  const totalText = formatIndianMoneyPaise(inv.totalPaise, {
    showCurrencySymbol: true,
    currencyCode: inv.currencyCode
  });
  const dueText = inv.dueDate ? formatDateDdMmYyyy(inv.dueDate) : "As per PO";
  const customNote = params.customMessage?.trim()
    ? `${params.customMessage.trim()}\n\n`
    : "";
  const waText = `Hello ${inv.customer.legalName},\n${customNote}Invoice *${inv.invoiceNumber}* for *${totalText}* (Due: ${dueText}) from *${inv.company.legalName}* is ready:\n${shareUrl}`;
  const fallbackPhoneFromContact =
    inv.customer.contactEmailOrPhone && !inv.customer.contactEmailOrPhone.includes("@")
      ? inv.customer.contactEmailOrPhone
      : "";
  const chosenPhone =
    params.recipientPhone !== undefined
      ? params.recipientPhone
      : inv.customer.phone || fallbackPhoneFromContact;
  const phoneDigits = normalizeWhatsappPhone(chosenPhone, inv.customer.country);
  const whatsappUrl = phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(waText)}`
    : `https://wa.me/?text=${encodeURIComponent(waText)}`;

  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: params.channel === "WHATSAPP" ? "INVOICE_WHATSAPP_SHARED" : "SHARE_LINK_CREATED",
    entityType: "DocumentShareLink",
    entityId: link.id,
    metadata: {
      invoiceId: inv.id,
      expiresAt: expiresAt.toISOString(),
      ...(phoneDigits ? { recipientPhone: phoneDigits } : {})
    }
  });

  if (params.channel === "WHATSAPP" && inv.status === "ISSUED") {
    await tx.invoice.update({
      where: { id: inv.id },
      data: { status: "SENT", sentAt: new Date() }
    });
  }

  return {
    shareLink: link,
    rawToken,
    shareUrl,
    whatsappUrl,
    whatsappText: waText,
    normalizedPhone: phoneDigits
  };
}

export async function resolveCustomerShareToken(rawToken: string) {
  const parsed = parseTenantScopedToken(rawToken);
  if (!parsed) {
    return null;
  }

  return withCompanyRls(parsed.companyId, async (tx) => {
    const share = await tx.documentShareLink.findUnique({
      where: { tokenHash: parsed.tokenHash },
      include: {
        invoice: {
          include: {
            company: true,
            customer: true,
            lines: { orderBy: { lineNumber: "asc" } }
          }
        }
      }
    });

    if (!share || share.revokedAt || share.expiresAt.getTime() < Date.now()) {
      return null;
    }

    await tx.documentShareLink.update({
      where: { id: share.id },
      data: {
        viewCount: { increment: 1 },
        lastViewedAt: new Date()
      }
    });

    const renderModel = await buildRenderModelFromInvoiceRecord(
      tx,
      share.invoice.id,
      parsed.companyId,
      "ORIGINAL FOR RECIPIENT"
    );

    let upiUri: string | null = null;
    let upiQrDataUri: string | null = null;

    if (
      share.allowPaymentLink &&
      share.invoice.company.enablePaymentLink &&
      share.invoice.company.upiId &&
      share.invoice.balanceDuePaise > 0n &&
      share.invoice.currencyCode === "INR"
    ) {
      const amountRupees = (Number(share.invoice.balanceDuePaise) / 100).toFixed(2);
      const qs = new URLSearchParams({
        pa: share.invoice.company.upiId,
        pn: share.invoice.company.legalName.slice(0, 50),
        am: amountRupees,
        cu: "INR",
        tn: `Invoice ${share.invoice.invoiceNumber || ""}`.trim()
      });
      upiUri = `upi://pay?${qs.toString()}`;
      upiQrDataUri = await QRCode.toDataURL(upiUri, { margin: 1, width: 180 });
    }

    return {
      share,
      invoice: share.invoice,
      renderModel,
      upiUri,
      upiQrDataUri
    };
  });
}

export async function runScheduledPaymentReminders(
  companyId: string,
  asOfDate: Date = new Date()
) {
  const todayUtc = new Date(
    Date.UTC(asOfDate.getUTCFullYear(), asOfDate.getUTCMonth(), asOfDate.getUTCDate())
  );

  const candidates = await withCompanyRls(companyId, async (tx) => {
    const rules = await tx.paymentReminderRule.findMany({
      where: { companyId, isEnabled: true }
    });
    const unpaidInvoices = await tx.invoice.findMany({
      where: {
        companyId,
        status: { in: ["ISSUED", "SENT", "PARTLY_PAID", "OVERDUE"] },
        balanceDuePaise: { gt: 0n },
        dueDate: { not: null }
      },
      include: { customer: true, company: true }
    });

    const toSend: Array<{
      invoiceId: string;
      invoiceNumber: string;
      recipientEmail: string;
      customerName: string;
      companyName: string;
      balanceDuePaise: bigint;
      currencyCode: string;
      dueDate: Date;
      ruleLabel: string;
      reminderKey: string;
    }> = [];

    for (const inv of unpaidInvoices) {
      await recalculateInvoiceBalanceAndStatus(tx, inv.id, companyId, todayUtc);
      if (!inv.dueDate) continue;
      const recipient =
        inv.customer.email ||
        (inv.customer.contactEmailOrPhone?.includes("@")
          ? inv.customer.contactEmailOrPhone
          : null);
      if (!recipient) continue;

      const diffDays = Math.floor(
        (todayUtc.getTime() - inv.dueDate.getTime()) / (1000 * 60 * 60 * 24)
      );

      for (const rule of rules) {
        if (diffDays === rule.daysOffset) {
          const reminderKey = `${inv.id}:offset:${rule.daysOffset}:${toIsoDateOnly(todayUtc)}`;
          const alreadySent = await tx.emailDeliveryLog.findFirst({
            where: {
              companyId,
              invoiceId: inv.id,
              reminderKey,
              status: "SENT"
            }
          });
          if (!alreadySent) {
            toSend.push({
              invoiceId: inv.id,
              invoiceNumber: inv.invoiceNumber || inv.id,
              recipientEmail: recipient,
              customerName: inv.customer.legalName,
              companyName: inv.company.legalName,
              balanceDuePaise: inv.balanceDuePaise,
              currencyCode: inv.currencyCode,
              dueDate: inv.dueDate,
              ruleLabel: rule.label,
              reminderKey
            });
          }
        }
      }
    }

    return toSend;
  });

  let sentCount = 0;
  for (const item of candidates) {
    const dueFormatted = formatDateDdMmYyyy(item.dueDate);
    const balFormatted = formatIndianMoneyPaise(item.balanceDuePaise, {
      showCurrencySymbol: true,
      currencyCode: item.currencyCode
    });
    const subject = `Payment Reminder (${item.ruleLabel}): Invoice ${item.invoiceNumber} – ${balFormatted}`;
    const res = await sendSystemEmail({
      to: item.recipientEmail,
      subject,
      text: `Dear ${item.customerName},\n\nFriendly reminder regarding Invoice ${item.invoiceNumber} with balance ${balFormatted} (Due date: ${dueFormatted}).\n\nThank you,\n${item.companyName}`,
      html: `<p>Dear ${item.customerName},</p><p>Friendly reminder regarding Invoice <strong>${item.invoiceNumber}</strong> with outstanding balance <strong>${balFormatted}</strong> (Due date: <strong>${dueFormatted}</strong>).</p><p>Thank you,<br/>${item.companyName}</p>`
    });

    await withCompanyRls(companyId, async (tx) => {
      await tx.emailDeliveryLog.create({
        data: {
          companyId,
          invoiceId: item.invoiceId,
          category: "REMINDER",
          recipientEmail: item.recipientEmail,
          subject,
          status: res.ok ? "SENT" : "FAILED",
          providerMessageId: res.messageId || null,
          errorMessage: res.error || null,
          reminderKey: item.reminderKey
        }
      });
    });

    if (res.ok) sentCount += 1;
  }

  return { evaluated: candidates.length, sentCount };
}

function advanceDateByFrequency(
  date: Date,
  frequency: "WEEKLY" | "MONTHLY" | "QUARTERLY" | "YEARLY"
): Date {
  const d = new Date(date.getTime());
  if (frequency === "WEEKLY") {
    d.setUTCDate(d.getUTCDate() + 7);
  } else if (frequency === "MONTHLY") {
    d.setUTCMonth(d.getUTCMonth() + 1);
  } else if (frequency === "QUARTERLY") {
    d.setUTCMonth(d.getUTCMonth() + 3);
  } else {
    d.setUTCFullYear(d.getUTCFullYear() + 1);
  }
  return d;
}

export async function createRecurringSchedule(
  tx: TenantTx,
  params: {
    companyId: string;
    actorUserId: string;
    input: RecurringScheduleInputDto;
  }
) {
  const schedule = await tx.recurringInvoiceSchedule.create({
    data: {
      companyId: params.companyId,
      customerId: params.input.customerId,
      name: params.input.name,
      frequency: params.input.frequency,
      nextRunDate: parseDateInputToUtc(params.input.nextRunDate),
      endDate: params.input.endDate ? parseDateInputToUtc(params.input.endDate) : null,
      dueDays: params.input.dueDays,
      projectName: params.input.projectName || null,
      poNumber: params.input.poNumber || null,
      gstRateBps: Math.round(params.input.gstRatePct * 100),
      linesTemplate: params.input.lines as unknown as Prisma.InputJsonValue,
      createdByUserId: params.actorUserId
    },
    include: { customer: true }
  });

  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: "RECURRING_SCHEDULE_CREATED",
    entityType: "RecurringInvoiceSchedule",
    entityId: schedule.id
  });

  return schedule;
}

export async function generateDueRecurringDrafts(
  tx: TenantTx,
  params: { companyId: string; actorUserId: string; asOfDate?: Date }
) {
  const ref = params.asOfDate || new Date();
  const todayUtc = new Date(
    Date.UTC(ref.getUTCFullYear(), ref.getUTCMonth(), ref.getUTCDate())
  );

  const dueSchedules = await tx.recurringInvoiceSchedule.findMany({
    where: {
      companyId: params.companyId,
      isActive: true,
      nextRunDate: { lte: todayUtc }
    },
    include: { customer: true }
  });

  const createdDraftIds: string[] = [];

  for (const sched of dueSchedules) {
    if (sched.endDate && sched.nextRunDate.getTime() > sched.endDate.getTime()) {
      await tx.recurringInvoiceSchedule.update({
        where: { id: sched.id },
        data: { isActive: false }
      });
      continue;
    }

    const lines = sched.linesTemplate as Array<{
      itemType?: "SERVICE" | "GOODS";
      description: string;
      sacOrHsnCode: string;
      quantity: number;
      unitRateRupees: number;
      discountRupees?: number;
    }>;

    const draft = await saveDraftInvoice(tx, {
      companyId: params.companyId,
      actorUserId: params.actorUserId,
      input: {
        customerId: sched.customerId,
        invoiceDate: toIsoDateOnly(sched.nextRunDate),
        dueDays: sched.dueDays,
        referenceLabel: "PO / WO no.",
        poNumber: sched.poNumber,
        poDate: null,
        projectName: sched.projectName || sched.name,
        reverseCharge: false,
        placeOfSupplyCode: sched.customer.defaultPlaceOfSupplyCode,
        gstRatePct: sched.gstRateBps / 100,
        isExportLut: false,
        lutNumber: null,
        currencyCode: "INR",
        exchangeRateInr: 1,
        allowMoreThan8Lines: lines.length > 8,
        tdsNote: undefined,
        otherNotes: `Auto-generated draft from recurring schedule: ${sched.name}`,
        lines: lines.map((l) => ({
          itemType: l.itemType || "SERVICE",
          description: l.description,
          sacOrHsnCode: l.sacOrHsnCode,
          quantity: l.quantity,
          unitRateRupees: l.unitRateRupees,
          discountRupees: l.discountRupees || 0
        }))
      }
    });

    await tx.invoice.update({
      where: { id: draft.id },
      data: { recurringScheduleId: sched.id }
    });

    const nextDate = advanceDateByFrequency(sched.nextRunDate, sched.frequency);
    await tx.recurringInvoiceSchedule.update({
      where: { id: sched.id },
      data: {
        nextRunDate: nextDate,
        lastGeneratedAt: new Date(),
        generatedCount: { increment: 1 }
      }
    });

    createdDraftIds.push(draft.id);
  }

  return { generatedCount: createdDraftIds.length, draftIds: createdDraftIds };
}

export async function createAndIssueSalesDocument(params: {
  companyId: string;
  actorUserId: string;
  input: SalesDocInputDto;
  existingId?: string;
}) {
  const created = await withCompanyRls(params.companyId, async (tx) => {
    const company = await tx.company.findUniqueOrThrow({
      where: { id: params.companyId }
    });
    const customer = await tx.customer.findFirst({
      where: { id: params.input.customerId, companyId: params.companyId }
    });
    if (!customer) throw new Error("Customer not found");

    const posRow = await tx.gstState.findUnique({
      where: { code: params.input.placeOfSupplyCode }
    });
    const posState = posRow?.name || customer.defaultPlaceOfSupplyState;

    const issueDate = parseDateInputToUtc(params.input.issueDate);
    const validUntil = params.input.validUntilDate
      ? parseDateInputToUtc(params.input.validUntilDate)
      : computeDueTerms(issueDate, 15).dueDate;
    const fy = getIndianFinancialYear(issueDate);
    const gstRateBps = Math.round(params.input.gstRatePct * 100);

    const calc = calculateInvoiceTotals({
      isGstRegistered: company.isGstRegistered,
      companyStateCode: company.stateCode,
      placeOfSupplyCode: params.input.placeOfSupplyCode,
      gstRateBps,
      currencyCode: params.input.currencyCode,
      lines: params.input.lines.map((l) => ({
        itemType: l.itemType,
        description: l.description,
        sacOrHsnCode: l.sacOrHsnCode,
        quantity: l.quantity,
        unitRatePaise: BigInt(Math.round(l.unitRateRupees * 100)),
        discountPaise: BigInt(Math.round((l.discountRupees || 0) * 100))
      }))
    });

    const existing = params.existingId
      ? await tx.salesDocument.findFirst({
          where: { id: params.existingId, companyId: params.companyId }
        })
      : null;
    if (params.existingId) {
      if (!existing) throw new Error("Document not found");
      if (existing.status === "CONVERTED") {
        throw new Error(
          "This document is already converted to an invoice and cannot be edited"
        );
      }
      if (existing.docType !== params.input.docType) {
        throw new Error("Document type cannot be changed while editing");
      }
      await tx.salesDocumentLine.deleteMany({
        where: { salesDocumentId: existing.id }
      });
    }

    const docNumber =
      existing?.documentNumber ??
      (await allocateNextDocumentNumber(tx, {
        companyId: params.companyId,
        docType: params.input.docType,
        financialYear: fy
      }));

    const headerData = {
      customerId: customer.id,
      issueDate,
      validUntilDate: validUntil,
      projectName: params.input.projectName || null,
      poNumber: params.input.poNumber || null,
      placeOfSupplyState: posState,
      placeOfSupplyCode: params.input.placeOfSupplyCode,
      taxRegime: calc.taxRegime,
      gstRateBps,
      currencyCode: params.input.currencyCode,
      notes: params.input.notes || null,
      taxableValuePaise: calc.taxableValuePaise,
      cgstPaise: calc.cgstPaise,
      sgstPaise: calc.sgstPaise,
      igstPaise: calc.igstPaise,
      roundOffPaise: calc.roundOffPaise,
      totalPaise: calc.totalPaise,
      amountInWords: calc.amountInWords
    };
    const lineRows = calc.lines.map((l) => ({
      companyId: params.companyId,
      lineNumber: l.lineNumber,
      itemType: l.itemType,
      description: l.description,
      sacOrHsnCode: l.sacOrHsnCode,
      quantity: new Prisma.Decimal(l.quantity.toString()),
      unitRatePaise: l.unitRatePaise,
      discountPaise: l.discountPaise,
      lineAmountPaise: l.lineAmountPaise,
      taxRateBps: l.taxRateBps
    }));

    const doc = existing
      ? await tx.salesDocument.update({
          where: { id: existing.id },
          data: { ...headerData, lines: { create: lineRows } },
          include: { lines: true, customer: true, company: true }
        })
      : await tx.salesDocument.create({
          data: {
            ...headerData,
            companyId: params.companyId,
            docType: params.input.docType,
            status: "ISSUED",
            financialYear: fy,
            documentNumber: docNumber,
            createdByUserId: params.actorUserId,
            lines: { create: lineRows }
          },
          include: { lines: true, customer: true, company: true }
        });

    await writeAuditLog(tx, {
      companyId: params.companyId,
      actorUserId: params.actorUserId,
      action: existing
        ? `${params.input.docType}_UPDATED`
        : `${params.input.docType}_ISSUED`,
      entityType: "SalesDocument",
      entityId: doc.id,
      metadata: { documentNumber: docNumber, totalPaise: doc.totalPaise }
    });

    return { doc, calc };
  });

  // Render PDF for Quotation / Proforma
  let logoDataUri: string | null = null;
  if (created.doc.company.logoStorageKey) {
    try {
      const buf = await getPrivateObjectBuffer(created.doc.company.logoStorageKey);
      logoDataUri = `data:image/png;base64,${buf.toString("base64")}`;
    } catch {
      logoDataUri = null;
    }
  }

  const renderModel = buildInvoiceRenderModel({
    customTitle: created.doc.docType === "QUOTATION" ? "QUOTATION" : "PROFORMA INVOICE",
    copyLabel: "CUSTOMER COPY",
    invoiceNumber: created.doc.documentNumber,
    status: "ISSUED",
    invoiceDate: created.doc.issueDate,
    dueDays: 15,
    referenceLabel: "PO / Ref.",
    poNumber: created.doc.poNumber,
    poDate: null,
    projectName: created.doc.projectName,
    reverseCharge: false,
    placeOfSupplyState: created.doc.placeOfSupplyState,
    placeOfSupplyCode: created.doc.placeOfSupplyCode,
    gstRateBps: created.doc.gstRateBps,
    currencyCode: created.doc.currencyCode,
    tdsNote: created.doc.company.defaultTdsNote,
    otherNotes: created.doc.notes,
    issuer: {
      legalName: created.doc.company.legalName,
      addressLine1: created.doc.company.addressLine1,
      addressLine2: created.doc.company.addressLine2,
      stateName: created.doc.company.stateName,
      stateCode: created.doc.company.stateCode,
      isGstRegistered: created.doc.company.isGstRegistered,
      gstin: created.doc.company.gstin,
      pan: created.doc.company.pan,
      cin: created.doc.company.cin,
      udyamNumber: created.doc.company.udyamNumber,
      email: created.doc.company.email,
      website: created.doc.company.website,
      phone: created.doc.company.phone,
      signingForText: created.doc.company.signingForText,
      signatoryName: created.doc.company.signatoryName,
      signatoryDesignation: created.doc.company.signatoryDesignation,
      logoStorageKey: created.doc.company.logoStorageKey,
      signatureStorageKey: created.doc.company.signatureStorageKey
    },
    bank: {
      bankAccountName: created.doc.company.bankAccountName,
      bankName: created.doc.company.bankName,
      bankAccountNumber: created.doc.company.bankAccountNumber,
      bankIfsc: created.doc.company.bankIfsc,
      bankBranch: created.doc.company.bankBranch
    },
    customer: {
      legalName: created.doc.customer.legalName,
      addressLine1: created.doc.customer.addressLine1,
      addressLine2: created.doc.customer.addressLine2,
      addressLine3: created.doc.customer.addressLine3,
      stateName: created.doc.customer.stateName,
      stateCode: created.doc.customer.stateCode,
      gstin: created.doc.customer.gstin,
      pan: created.doc.customer.pan,
      contactPerson: created.doc.customer.contactPerson,
      contactEmailOrPhone: created.doc.customer.contactEmailOrPhone
    },
    logoDataUri,
    lines: created.calc.lines.map((l) => ({
      itemType: l.itemType,
      description: l.description,
      sacOrHsnCode: l.sacOrHsnCode,
      quantity: l.quantity.toString(),
      unitRatePaise: l.unitRatePaise,
      discountPaise: l.discountPaise,
      taxRateBps: l.taxRateBps
    }))
  });

  const pdfBytes = await renderInvoicePdfBuffer(renderModel);
  const pdfKey = await putPrivateObject({
    key: `companies/${params.companyId}/sales-docs/${created.doc.id}.pdf`,
    body: pdfBytes,
    contentType: "application/pdf"
  });

  return withCompanyRls(params.companyId, (tx) =>
    tx.salesDocument.update({
      where: { id: created.doc.id },
      data: { pdfStorageKey: pdfKey },
      include: { lines: true, customer: true }
    })
  );
}

export async function convertSalesDocumentToDraftInvoice(
  tx: TenantTx,
  params: {
    companyId: string;
    salesDocumentId: string;
    actorUserId: string;
  }
) {
  const doc = await tx.salesDocument.findFirst({
    where: { id: params.salesDocumentId, companyId: params.companyId },
    include: { lines: { orderBy: { lineNumber: "asc" } }, company: true }
  });
  if (!doc) throw new Error("Document not found");

  const todayIso = toIsoDateOnly(new Date());
  const draft = await saveDraftInvoice(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    input: {
      customerId: doc.customerId,
      invoiceDate: todayIso,
      dueDays: doc.company.defaultDueDays ?? 15,
      referenceLabel: "Ref. Quote/PI",
      poNumber: doc.documentNumber || doc.poNumber,
      poDate: toIsoDateOnly(doc.issueDate),
      projectName: doc.projectName,
      reverseCharge: false,
      placeOfSupplyCode: doc.placeOfSupplyCode,
      gstRatePct: doc.gstRateBps / 100,
      isExportLut: doc.taxRegime === "EXPORT_LUT",
      lutNumber: null,
      currencyCode: doc.currencyCode,
      exchangeRateInr: 1,
      allowMoreThan8Lines: doc.lines.length > 8,
      tdsNote: doc.company.defaultTdsNote,
      otherNotes: doc.notes,
      lines: doc.lines.map((l) => ({
        itemType: l.itemType,
        description: l.description,
        sacOrHsnCode: l.sacOrHsnCode,
        quantity: Number(l.quantity),
        unitRateRupees: Number(l.unitRatePaise) / 100,
        discountRupees: Number(l.discountPaise) / 100,
        taxRatePct: l.taxRateBps / 100
      }))
    }
  });

  await tx.salesDocument.update({
    where: { id: doc.id },
    data: { status: "CONVERTED", convertedInvoiceId: draft.id }
  });

  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: "SALES_DOC_CONVERTED_TO_INVOICE",
    entityType: "SalesDocument",
    entityId: doc.id,
    metadata: { convertedInvoiceId: draft.id }
  });

  return draft;
}

export async function emailSalesDocumentPdf(params: {
  companyId: string;
  salesDocumentId: string;
  recipientEmail: string;
  customMessage?: string;
  actorUserId?: string;
  isPublicHost?: boolean;
}) {
  const doc = await withCompanyRls(params.companyId, async (tx) => {
    const found = await tx.salesDocument.findFirst({
      where: { id: params.salesDocumentId, companyId: params.companyId },
      include: {
        company: true,
        customer: true,
        lines: { orderBy: { lineNumber: "asc" } }
      }
    });
    if (!found) throw new Error("Document not found");
    return found;
  });

  let pdfBytes: Buffer | null = null;
  if (doc.pdfStorageKey) {
    try {
      pdfBytes = await getPrivateObjectBuffer(doc.pdfStorageKey);
    } catch {
      pdfBytes = null;
    }
  }

  if (!pdfBytes) {
    let logoDataUri: string | null = null;
    if (doc.company.logoStorageKey) {
      try {
        const buf = await getPrivateObjectBuffer(doc.company.logoStorageKey);
        logoDataUri = `data:image/png;base64,${buf.toString("base64")}`;
      } catch {
        logoDataUri = null;
      }
    }
    const renderModel = buildInvoiceRenderModel({
      customTitle: doc.docType === "QUOTATION" ? "QUOTATION" : "PROFORMA INVOICE",
      copyLabel: "ORIGINAL FOR RECIPIENT",
      invoiceNumber: doc.documentNumber,
      status: "ISSUED",
      invoiceDate: doc.issueDate,
      dueDays: 15,
      referenceLabel: "PO / Ref.",
      poNumber: doc.poNumber,
      poDate: null,
      projectName: doc.projectName,
      reverseCharge: false,
      placeOfSupplyState: doc.placeOfSupplyState,
      placeOfSupplyCode: doc.placeOfSupplyCode,
      gstRateBps: doc.gstRateBps,
      currencyCode: doc.currencyCode,
      tdsNote: doc.company.defaultTdsNote,
      otherNotes: doc.notes,
      issuer: {
        legalName: doc.company.legalName,
        addressLine1: doc.company.addressLine1,
        addressLine2: doc.company.addressLine2,
        stateName: doc.company.stateName,
        stateCode: doc.company.stateCode,
        isGstRegistered: doc.company.isGstRegistered,
        gstin: doc.company.gstin,
        pan: doc.company.pan,
        cin: doc.company.cin,
        udyamNumber: doc.company.udyamNumber,
        email: doc.company.email,
        website: doc.company.website,
        phone: doc.company.phone,
        signingForText: doc.company.signingForText,
        signatoryName: doc.company.signatoryName,
        signatoryDesignation: doc.company.signatoryDesignation,
        logoStorageKey: doc.company.logoStorageKey,
        signatureStorageKey: doc.company.signatureStorageKey
      },
      bank: {
        bankAccountName: doc.company.bankAccountName,
        bankName: doc.company.bankName,
        bankAccountNumber: doc.company.bankAccountNumber,
        bankIfsc: doc.company.bankIfsc,
        bankBranch: doc.company.bankBranch
      },
      customer: {
        legalName: doc.customer.legalName,
        addressLine1: doc.customer.addressLine1,
        addressLine2: doc.customer.addressLine2,
        addressLine3: doc.customer.addressLine3,
        stateName: doc.customer.stateName,
        stateCode: doc.customer.stateCode,
        gstin: doc.customer.gstin,
        pan: doc.customer.pan,
        contactPerson: doc.customer.contactPerson,
        contactEmailOrPhone: doc.customer.contactEmailOrPhone
      },
      logoDataUri,
      lines: doc.lines.map((l) => ({
        itemType: l.itemType,
        description: l.description,
        sacOrHsnCode: l.sacOrHsnCode,
        quantity: l.quantity.toString(),
        unitRatePaise: l.unitRatePaise,
        discountPaise: l.discountPaise,
        taxRateBps: l.taxRateBps
      }))
    });
    pdfBytes = await renderInvoicePdfBuffer(renderModel);
  }

  const label = doc.docType === "QUOTATION" ? "Quotation" : "Proforma Invoice";
  const docNo = doc.documentNumber || label;
  const totalText = formatIndianMoneyPaise(doc.totalPaise, {
    showCurrencySymbol: true,
    currencyCode: doc.currencyCode
  });
  const validText = doc.validUntilDate
    ? formatDateDdMmYyyy(doc.validUntilDate)
    : "15 days from issue";
  const subject = `${label} ${docNo} from ${doc.company.legalName} (${totalText})`;
  const bodyNote = params.customMessage?.trim()
    ? `<p style="margin:12px 0;">${params.customMessage.trim()}</p>`
    : "";

  let isDemoActor = false;
  if (params.actorUserId) {
    const actor = await prismaSystem.user.findUnique({
      where: { id: params.actorUserId },
      select: { email: true }
    });
    isDemoActor = actor?.email.toLowerCase() === DEMO_EMAIL;
  }

  const sendRes = await sendSystemEmail({
    to: params.recipientEmail.trim(),
    localOutboxOnly: isDemoActor && Boolean(params.isPublicHost),
    subject,
    text: `Dear ${doc.customer.legalName},\n\n${params.customMessage?.trim() ? `${params.customMessage.trim()}\n\n` : ""}Please find attached ${label} ${docNo} dated ${formatDateDdMmYyyy(doc.issueDate)} for ${totalText} (Valid until: ${validText}).\n\nRegards,\n${doc.company.legalName}`,
    html: `
      <div style="font-family:Arial,sans-serif;color:#0A2540;max-width:600px;">
        <h2 style="margin-bottom:4px;">${doc.company.legalName}</h2>
        <p style="color:#5A6B80;margin-top:0;">${label} ${docNo}</p>
        <hr style="border:none;border-top:2px solid #14B39A;" />
        <p>Dear ${doc.customer.legalName},</p>
        ${bodyNote}
        <p>Please find attached <strong>${label} ${docNo}</strong> dated <strong>${formatDateDdMmYyyy(doc.issueDate)}</strong> for <strong>${totalText}</strong> (Valid until: <strong>${validText}</strong>).</p>
      </div>
    `,
    attachments: [
      {
        filename: `${docNo.replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`,
        content: pdfBytes,
        contentType: "application/pdf"
      }
    ]
  });

  return withCompanyRls(params.companyId, async (tx) => {
    const log = await tx.emailDeliveryLog.create({
      data: {
        companyId: params.companyId,
        category: "QUOTE",
        recipientEmail: params.recipientEmail.trim(),
        subject,
        status: sendRes.ok ? "SENT" : "FAILED",
        providerMessageId: sendRes.messageId || null,
        errorMessage: sendRes.error || null,
        triggeredByUserId: params.actorUserId || null
      }
    });

    if (sendRes.ok && doc.status === "ISSUED") {
      await tx.salesDocument.update({
        where: { id: doc.id },
        data: { status: "SENT" }
      });
    }

    await writeAuditLog(tx, {
      companyId: params.companyId,
      actorUserId: params.actorUserId ?? null,
      action: sendRes.ok ? "SALES_DOC_EMAIL_SENT" : "SALES_DOC_EMAIL_FAILED",
      entityType: "SalesDocument",
      entityId: doc.id,
      metadata: { recipientEmail: params.recipientEmail.trim(), status: log.status }
    });

    return log;
  });
}

export async function shareSalesDocumentWhatsapp(
  tx: TenantTx,
  params: {
    companyId: string;
    salesDocumentId: string;
    actorUserId: string;
    recipientPhone?: string;
    customMessage?: string;
  }
) {
  const doc = await tx.salesDocument.findFirst({
    where: { id: params.salesDocumentId, companyId: params.companyId },
    include: {
      company: true,
      customer: true,
      lines: { orderBy: { lineNumber: "asc" } }
    }
  });
  if (!doc) throw new Error("Document not found");

  const label = doc.docType === "QUOTATION" ? "Quotation" : "Proforma Invoice";
  const docNo = doc.documentNumber || label;
  const totalText = formatIndianMoneyPaise(doc.totalPaise, {
    showCurrencySymbol: true,
    currencyCode: doc.currencyCode
  });
  const validText = doc.validUntilDate
    ? formatDateDdMmYyyy(doc.validUntilDate)
    : "15 days from issue";
  const customNote = params.customMessage?.trim()
    ? `${params.customMessage.trim()}\n\n`
    : "";
  const itemsSummary = doc.lines
    .slice(0, 3)
    .map((l) => `• ${l.description}`)
    .join("\n");
  const waText = `Hello ${doc.customer.legalName},\n${customNote}*${label} ${docNo}* from *${doc.company.legalName}*\nAmount: *${totalText}* (incl. GST)\nValid until: ${validText}${doc.projectName ? `\nProject: ${doc.projectName}` : ""}${itemsSummary ? `\n\n${itemsSummary}` : ""}`;
  const chosenPhone =
    params.recipientPhone !== undefined ? params.recipientPhone : doc.customer.phone;
  const phoneDigits = normalizeWhatsappPhone(chosenPhone, doc.customer.country);
  const whatsappUrl = phoneDigits
    ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(waText)}`
    : `https://wa.me/?text=${encodeURIComponent(waText)}`;

  if (doc.status === "ISSUED") {
    await tx.salesDocument.update({
      where: { id: doc.id },
      data: { status: "SENT" }
    });
  }

  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: "SALES_DOC_WHATSAPP_SHARED",
    entityType: "SalesDocument",
    entityId: doc.id,
    metadata: {
      docType: doc.docType,
      documentNumber: doc.documentNumber,
      ...(phoneDigits ? { recipientPhone: phoneDigits } : {})
    }
  });

  return { whatsappUrl, whatsappText: waText, normalizedPhone: phoneDigits };
}

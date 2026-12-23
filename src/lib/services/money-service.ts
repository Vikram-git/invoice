import { Prisma } from "@prisma/client";
import type { z } from "zod";
import { withCompanyRls, type TenantTx } from "../db";
import {
  formatDateDdMmYyyy,
  getIndianFinancialYear,
  parseDateInputToUtc
} from "../indian-format";
import { calculateInvoiceTotals } from "../invoice-math";
import {
  buildInvoiceRenderModel,
  type BankSnapshotData,
  type CustomerSnapshotData,
  type IssuerSnapshotData
} from "../pdf/invoice-template-model";
import { renderInvoicePdfBuffer } from "../pdf/pdf-renderer";
import { getPrivateObjectBuffer, putPrivateObject } from "../storage";
import type { noteInputSchema, paymentInputSchema } from "../validation";
import { writeAuditLog } from "../audit";
import { allocateNextDocumentNumber } from "./numbering";
import { recalculateInvoiceBalanceAndStatus } from "./invoice-service";

export type PaymentInputDto = z.infer<typeof paymentInputSchema>;
export type NoteInputDto = z.infer<typeof noteInputSchema>;

export async function recordPaymentOnInvoice(
  tx: TenantTx,
  params: {
    companyId: string;
    actorUserId: string;
    input: PaymentInputDto;
  }
) {
  const inv = await tx.invoice.findFirst({
    where: { id: params.input.invoiceId, companyId: params.companyId }
  });
  if (!inv) {
    throw new Error("Invoice not found");
  }
  if (inv.status === "DRAFT" || inv.status === "CANCELLED") {
    throw new Error("Payments can only be recorded against an issued active invoice");
  }

  const receivedPaise = BigInt(Math.round(params.input.amountReceivedRupees * 100));
  const tdsPaise = BigInt(Math.round((params.input.tdsDeductedRupees || 0) * 100));
  if (receivedPaise + tdsPaise <= 0n) {
    throw new Error("Payment + TDS must be greater than zero");
  }
  if (receivedPaise + tdsPaise > inv.balanceDuePaise) {
    throw new Error("Payment + TDS cannot exceed outstanding balance due");
  }

  const payment = await tx.payment.create({
    data: {
      companyId: params.companyId,
      invoiceId: inv.id,
      paymentDate: parseDateInputToUtc(params.input.paymentDate),
      amountReceivedPaise: receivedPaise,
      tdsDeductedPaise: tdsPaise,
      method: params.input.method,
      referenceNumber: params.input.referenceNumber?.trim() || null,
      notes: params.input.notes?.trim() || null,
      recordedByUserId: params.actorUserId
    }
  });

  const updatedInv = await recalculateInvoiceBalanceAndStatus(
    tx,
    inv.id,
    params.companyId
  );

  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: "PAYMENT_RECORDED",
    entityType: "Payment",
    entityId: payment.id,
    metadata: {
      invoiceId: inv.id,
      invoiceNumber: inv.invoiceNumber,
      amountReceivedPaise: receivedPaise,
      tdsDeductedPaise: tdsPaise
    }
  });

  return { payment, invoice: updatedInv };
}

export async function voidPayment(
  tx: TenantTx,
  params: {
    companyId: string;
    paymentId: string;
    reason: string;
    actorUserId: string;
  }
) {
  const payment = await tx.payment.findFirst({
    where: { id: params.paymentId, companyId: params.companyId }
  });
  if (!payment) {
    throw new Error("Payment not found");
  }
  await tx.payment.update({
    where: { id: payment.id },
    data: { isVoided: true, voidReason: params.reason.trim() }
  });
  const updatedInv = await recalculateInvoiceBalanceAndStatus(
    tx,
    payment.invoiceId,
    params.companyId
  );
  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: "PAYMENT_VOIDED",
    entityType: "Payment",
    entityId: payment.id,
    metadata: { reason: params.reason.trim() }
  });
  return updatedInv;
}

export async function createAndIssueCreditOrDebitNote(params: {
  companyId: string;
  actorUserId: string;
  input: NoteInputDto;
}) {
  const result = await withCompanyRls(params.companyId, async (tx) => {
    const inv = await tx.invoice.findFirst({
      where: { id: params.input.invoiceId, companyId: params.companyId },
      include: { company: true, customer: true }
    });
    if (!inv) {
      throw new Error("Parent invoice not found");
    }
    if (inv.status === "DRAFT") {
      throw new Error("Cannot issue a credit/debit note against a draft invoice");
    }
    if (inv.status === "CANCELLED") {
      throw new Error("Cannot issue a credit/debit note against a cancelled invoice");
    }

    const issueDate = parseDateInputToUtc(params.input.issueDate);
    if (issueDate < inv.invoiceDate) {
      throw new Error("Note date cannot be earlier than the original invoice date");
    }
    const fy = getIndianFinancialYear(issueDate);

    // Sec 34(2) CGST Act: GST on a credit note can only be reduced if it is issued
    // by 30 November following the end of the invoice's financial year.
    if (params.input.noteType === "CREDIT" && params.input.adjustGst) {
      const invFyStartYear = 2000 + Number(inv.financialYear.slice(0, 2));
      const sec34Deadline = new Date(Date.UTC(invFyStartYear + 1, 10, 30));
      if (issueDate > sec34Deadline) {
        throw new Error(
          `Credit note with GST adjustment must be issued by 30-11-${invFyStartYear + 1} (Sec 34, CGST Act). Issue it without GST adjustment instead.`
        );
      }
    }
    const effectiveRateBps = params.input.adjustGst ? inv.gstRateBps : 0;

    const calc = calculateInvoiceTotals({
      isGstRegistered: params.input.adjustGst && inv.company.isGstRegistered,
      companyStateCode: inv.company.stateCode,
      placeOfSupplyCode: inv.placeOfSupplyCode,
      gstRateBps: effectiveRateBps,
      isExportLut: inv.taxRegime === "EXPORT_LUT",
      reverseCharge: inv.reverseCharge,
      currencyCode: inv.currencyCode,
      lines: params.input.lines.map((l) => ({
        description: l.description,
        sacOrHsnCode: l.sacOrHsnCode,
        quantity: l.quantity,
        unitRatePaise: BigInt(Math.round(l.unitRateRupees * 100))
      }))
    });

    if (
      params.input.noteType === "CREDIT" &&
      calc.totalPaise + inv.creditedPaise > inv.totalPaise + inv.debitedPaise
    ) {
      throw new Error(
        "Total credit notes cannot exceed the invoice value (including any debit notes)"
      );
    }

    const number = await allocateNextDocumentNumber(tx, {
      companyId: params.companyId,
      docType: params.input.noteType === "CREDIT" ? "CREDIT_NOTE" : "DEBIT_NOTE",
      financialYear: fy
    });

    const issuer: IssuerSnapshotData = (inv.issuerSnapshot as unknown as IssuerSnapshotData) || {
      legalName: inv.company.legalName,
      addressLine1: inv.company.addressLine1,
      addressLine2: inv.company.addressLine2,
      stateName: inv.company.stateName,
      stateCode: inv.company.stateCode,
      isGstRegistered: inv.company.isGstRegistered,
      gstin: inv.company.gstin,
      pan: inv.company.pan,
      cin: inv.company.cin,
      udyamNumber: inv.company.udyamNumber,
      email: inv.company.email,
      website: inv.company.website,
      phone: inv.company.phone,
      signingForText: inv.company.signingForText,
      signatoryName: inv.company.signatoryName,
      signatoryDesignation: inv.company.signatoryDesignation,
      logoStorageKey: inv.company.logoStorageKey,
      signatureStorageKey: inv.company.signatureStorageKey
    };

    const bank: BankSnapshotData = (inv.bankSnapshot as unknown as BankSnapshotData) || {
      bankAccountName: inv.company.bankAccountName,
      bankName: inv.company.bankName,
      bankAccountNumber: inv.company.bankAccountNumber,
      bankIfsc: inv.company.bankIfsc,
      bankBranch: inv.company.bankBranch
    };

    const customer: CustomerSnapshotData =
      (inv.customerSnapshot as unknown as CustomerSnapshotData) || {
        legalName: inv.customer.legalName,
        addressLine1: inv.customer.addressLine1,
        addressLine2: inv.customer.addressLine2,
        addressLine3: inv.customer.addressLine3,
        stateName: inv.customer.stateName,
        stateCode: inv.customer.stateCode,
        gstin: inv.customer.gstin,
        pan: inv.customer.pan,
        contactPerson: inv.customer.contactPerson,
        contactEmailOrPhone: inv.customer.contactEmailOrPhone
      };

    const snapshot = {
      parentInvoiceNumber: inv.invoiceNumber,
      parentInvoiceDate: formatDateDdMmYyyy(inv.invoiceDate),
      issuer,
      bank,
      customer
    };

    if (params.input.noteType === "CREDIT") {
      const cn = await tx.creditNote.create({
        data: {
          companyId: params.companyId,
          invoiceId: inv.id,
          customerId: inv.customerId,
          status: "ISSUED",
          financialYear: fy,
          creditNoteNumber: number,
          issueDate,
          reason: params.input.reason,
          adjustGst: params.input.adjustGst,
          taxRegime: calc.taxRegime,
          gstRateBps: effectiveRateBps,
          taxableValuePaise: calc.taxableValuePaise,
          cgstPaise: calc.cgstPaise,
          sgstPaise: calc.sgstPaise,
          igstPaise: calc.igstPaise,
          roundOffPaise: calc.roundOffPaise,
          totalPaise: calc.totalPaise,
          amountInWords: calc.amountInWords,
          snapshot: snapshot as unknown as Prisma.InputJsonValue,
          issuedAt: new Date(),
          issuedByUserId: params.actorUserId,
          lines: {
            create: calc.lines.map((l) => ({
              companyId: params.companyId,
              lineNumber: l.lineNumber,
              description: l.description,
              sacOrHsnCode: l.sacOrHsnCode,
              quantity: new Prisma.Decimal(l.quantity.toString()),
              unitRatePaise: l.unitRatePaise,
              lineAmountPaise: l.lineAmountPaise,
              taxRateBps: l.taxRateBps
            }))
          }
        },
        include: { lines: true }
      });

      await recalculateInvoiceBalanceAndStatus(tx, inv.id, params.companyId);
      await writeAuditLog(tx, {
        companyId: params.companyId,
        actorUserId: params.actorUserId,
        action: "CREDIT_NOTE_ISSUED",
        entityType: "CreditNote",
        entityId: cn.id,
        metadata: { creditNoteNumber: number, totalPaise: cn.totalPaise }
      });

      return { kind: "CREDIT" as const, note: cn, inv, issuer, bank, customer, calc };
    }

    const dn = await tx.debitNote.create({
      data: {
        companyId: params.companyId,
        invoiceId: inv.id,
        customerId: inv.customerId,
        status: "ISSUED",
        financialYear: fy,
        debitNoteNumber: number,
        issueDate,
        reason: params.input.reason,
        adjustGst: params.input.adjustGst,
        taxRegime: calc.taxRegime,
        gstRateBps: effectiveRateBps,
        taxableValuePaise: calc.taxableValuePaise,
        cgstPaise: calc.cgstPaise,
        sgstPaise: calc.sgstPaise,
        igstPaise: calc.igstPaise,
        roundOffPaise: calc.roundOffPaise,
        totalPaise: calc.totalPaise,
        amountInWords: calc.amountInWords,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        issuedAt: new Date(),
        issuedByUserId: params.actorUserId,
        lines: {
          create: calc.lines.map((l) => ({
            companyId: params.companyId,
            lineNumber: l.lineNumber,
            description: l.description,
            sacOrHsnCode: l.sacOrHsnCode,
            quantity: new Prisma.Decimal(l.quantity.toString()),
            unitRatePaise: l.unitRatePaise,
            lineAmountPaise: l.lineAmountPaise,
            taxRateBps: l.taxRateBps
          }))
        }
      },
      include: { lines: true }
    });

    await recalculateInvoiceBalanceAndStatus(tx, inv.id, params.companyId);
    await writeAuditLog(tx, {
      companyId: params.companyId,
      actorUserId: params.actorUserId,
      action: "DEBIT_NOTE_ISSUED",
      entityType: "DebitNote",
      entityId: dn.id,
      metadata: { debitNoteNumber: number, totalPaise: dn.totalPaise }
    });

    return { kind: "DEBIT" as const, note: dn, inv, issuer, bank, customer, calc };
  });

  // Render and store frozen PDF for the Credit/Debit Note
  let logoDataUri: string | null = null;
  if (result.issuer.logoStorageKey) {
    try {
      const b = await getPrivateObjectBuffer(result.issuer.logoStorageKey);
      logoDataUri = `data:image/png;base64,${b.toString("base64")}`;
    } catch {
      logoDataUri = null;
    }
  }

  const docNum =
    result.kind === "CREDIT"
      ? result.note.creditNoteNumber
      : result.note.debitNoteNumber;

  const model = buildInvoiceRenderModel({
    customTitle: result.kind === "CREDIT" ? "CREDIT NOTE" : "DEBIT NOTE",
    copyLabel: "ORIGINAL FOR RECIPIENT",
    invoiceNumber: docNum,
    status: "ISSUED",
    invoiceDate: result.note.issueDate,
    dueDays: 0,
    referenceLabel: "Against Inv.",
    poNumber: result.inv.invoiceNumber,
    poDate: result.inv.invoiceDate,
    projectName: result.inv.projectName,
    reverseCharge: result.inv.reverseCharge,
    placeOfSupplyState: result.inv.placeOfSupplyState,
    placeOfSupplyCode: result.inv.placeOfSupplyCode,
    gstRateBps: result.note.gstRateBps,
    currencyCode: result.inv.currencyCode,
    tdsNote: `Reason: ${result.note.reason}`,
    otherNotes: null,
    issuer: result.issuer,
    bank: result.bank,
    customer: result.customer,
    logoDataUri,
    lines: result.calc.lines.map((l) => ({
      description: l.description,
      sacOrHsnCode: l.sacOrHsnCode,
      quantity: l.quantity.toString(),
      unitRatePaise: l.unitRatePaise,
      taxRateBps: l.taxRateBps
    }))
  });

  const pdfBytes = await renderInvoicePdfBuffer(model);
  const key = await putPrivateObject({
    key: `companies/${params.companyId}/notes/${result.kind.toLowerCase()}-${result.note.id}.pdf`,
    body: pdfBytes,
    contentType: "application/pdf"
  });

  await withCompanyRls(params.companyId, async (tx) => {
    if (result.kind === "CREDIT") {
      await tx.creditNote.update({
        where: { id: result.note.id },
        data: { pdfStorageKey: key }
      });
    } else {
      await tx.debitNote.update({
        where: { id: result.note.id },
        data: { pdfStorageKey: key }
      });
    }
  });

  return { ...result.note, pdfStorageKey: key };
}

export async function getMoneyDashboardMetrics(
  tx: TenantTx,
  companyId: string,
  asOfDate: Date = new Date()
) {
  const invoices = await tx.invoice.findMany({
    where: {
      companyId,
      status: { notIn: ["DRAFT", "CANCELLED"] }
    },
    include: { customer: { select: { id: true, legalName: true } } },
    orderBy: { invoiceDate: "desc" }
  });

  const todayUtc = new Date(
    Date.UTC(asOfDate.getUTCFullYear(), asOfDate.getUTCMonth(), asOfDate.getUTCDate())
  );

  let totalBilledPaise = 0n;
  let totalReceivedPaise = 0n;
  let totalTdsPaise = 0n;
  let totalCreditedPaise = 0n;
  let totalOutstandingPaise = 0n;
  let totalOverduePaise = 0n;

  const ageing = {
    currentPaise: 0n,
    days1To30Paise: 0n,
    days31To60Paise: 0n,
    days61To90Paise: 0n,
    daysOver90Paise: 0n
  };

  for (const inv of invoices) {
    totalBilledPaise += inv.totalInrPaise || inv.totalPaise;
    totalReceivedPaise += inv.amountReceivedPaise;
    totalTdsPaise += inv.tdsDeductedPaise;
    totalCreditedPaise += inv.creditedPaise;
    totalOutstandingPaise += inv.balanceDuePaise;

    if (inv.balanceDuePaise > 0n) {
      const refDue = inv.dueDate ?? inv.invoiceDate;
      const diffDays = Math.floor(
        (todayUtc.getTime() - refDue.getTime()) / (1000 * 60 * 60 * 24)
      );
      if (diffDays <= 0) {
        ageing.currentPaise += inv.balanceDuePaise;
      } else {
        totalOverduePaise += inv.balanceDuePaise;
        if (diffDays <= 30) ageing.days1To30Paise += inv.balanceDuePaise;
        else if (diffDays <= 60) ageing.days31To60Paise += inv.balanceDuePaise;
        else if (diffDays <= 90) ageing.days61To90Paise += inv.balanceDuePaise;
        else ageing.daysOver90Paise += inv.balanceDuePaise;
      }
    }
  }

  return {
    invoiceCount: invoices.length,
    totalBilledPaise,
    totalReceivedPaise,
    totalTdsPaise,
    totalCreditedPaise,
    totalOutstandingPaise,
    totalOverduePaise,
    ageing
  };
}

export interface StatementLedgerEntry {
  date: Date;
  type: "INVOICE" | "PAYMENT" | "TDS" | "CREDIT_NOTE" | "DEBIT_NOTE";
  reference: string;
  description: string;
  debitPaise: bigint;
  creditPaise: bigint;
  runningBalancePaise: bigint;
}

export async function getCustomerStatementLedger(
  tx: TenantTx,
  params: {
    companyId: string;
    customerId: string;
    fromDate?: Date;
    toDate?: Date;
  }
) {
  const customer = await tx.customer.findFirst({
    where: { id: params.customerId, companyId: params.companyId }
  });
  if (!customer) {
    throw new Error("Customer not found");
  }

  const [invoices, payments, creditNotes, debitNotes] = await Promise.all([
    tx.invoice.findMany({
      where: {
        companyId: params.companyId,
        customerId: customer.id,
        status: { notIn: ["DRAFT", "CANCELLED"] }
      }
    }),
    tx.payment.findMany({
      where: {
        companyId: params.companyId,
        isVoided: false,
        invoice: { customerId: customer.id, status: { notIn: ["DRAFT", "CANCELLED"] } }
      },
      include: { invoice: { select: { invoiceNumber: true } } }
    }),
    tx.creditNote.findMany({
      where: {
        companyId: params.companyId,
        customerId: customer.id,
        status: "ISSUED"
      },
      include: { invoice: { select: { invoiceNumber: true } } }
    }),
    tx.debitNote.findMany({
      where: {
        companyId: params.companyId,
        customerId: customer.id,
        status: "ISSUED"
      },
      include: { invoice: { select: { invoiceNumber: true } } }
    })
  ]);

  const rawEvents: Array<Omit<StatementLedgerEntry, "runningBalancePaise">> = [];

  for (const inv of invoices) {
    rawEvents.push({
      date: inv.invoiceDate,
      type: "INVOICE",
      reference: inv.invoiceNumber || inv.id,
      description: inv.projectName ? `Invoice – ${inv.projectName}` : "Tax Invoice",
      debitPaise: inv.totalPaise,
      creditPaise: 0n
    });
  }

  for (const dn of debitNotes) {
    rawEvents.push({
      date: dn.issueDate,
      type: "DEBIT_NOTE",
      reference: dn.debitNoteNumber || dn.id,
      description: `Debit Note against ${dn.invoice.invoiceNumber} (${dn.reason})`,
      debitPaise: dn.totalPaise,
      creditPaise: 0n
    });
  }

  for (const cn of creditNotes) {
    rawEvents.push({
      date: cn.issueDate,
      type: "CREDIT_NOTE",
      reference: cn.creditNoteNumber || cn.id,
      description: `Credit Note against ${cn.invoice.invoiceNumber} (${cn.reason})`,
      debitPaise: 0n,
      creditPaise: cn.totalPaise
    });
  }

  for (const p of payments) {
    if (p.amountReceivedPaise > 0n) {
      rawEvents.push({
        date: p.paymentDate,
        type: "PAYMENT",
        reference: p.referenceNumber || p.method,
        description: `Payment (${p.method}) against ${p.invoice.invoiceNumber}`,
        debitPaise: 0n,
        creditPaise: p.amountReceivedPaise
      });
    }
    if (p.tdsDeductedPaise > 0n) {
      rawEvents.push({
        date: p.paymentDate,
        type: "TDS",
        reference: p.invoice.invoiceNumber || "",
        description: `TDS deducted against ${p.invoice.invoiceNumber}`,
        debitPaise: 0n,
        creditPaise: p.tdsDeductedPaise
      });
    }
  }

  rawEvents.sort((a, b) => a.date.getTime() - b.date.getTime());

  let openingBalancePaise = 0n;
  let running = 0n;
  const entries: StatementLedgerEntry[] = [];

  for (const ev of rawEvents) {
    const nextRunning = running + ev.debitPaise - ev.creditPaise;
    if (params.fromDate && ev.date.getTime() < params.fromDate.getTime()) {
      openingBalancePaise = nextRunning;
      running = nextRunning;
      continue;
    }
    if (params.toDate && ev.date.getTime() > params.toDate.getTime()) {
      continue;
    }
    running = nextRunning;
    entries.push({ ...ev, runningBalancePaise: running });
  }

  return {
    customer,
    openingBalancePaise,
    closingBalancePaise: running,
    entries
  };
}

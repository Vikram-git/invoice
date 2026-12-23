import { Prisma, type InvoiceStatus } from "@prisma/client";
import QRCode from "qrcode";
import type { z } from "zod";
import { withCompanyRls, type TenantTx } from "../db";
import {
  buildMsmedClause,
  computeDueTerms,
  formatDateDdMmYyyy,
  getIndianFinancialYear,
  parseDateInputToUtc
} from "../indian-format";
import { calculateInvoiceTotals } from "../invoice-math";
import {
  buildInvoiceRenderModel,
  type BankSnapshotData,
  type CopyLabel,
  type CustomerSnapshotData,
  type InvoiceRenderModel,
  type IssuerSnapshotData
} from "../pdf/invoice-template-model";
import { buildUpiUri, normalizePaymentMethods } from "../payment-methods";
import { renderInvoicePdfBuffer } from "../pdf/pdf-renderer";
import { getPrivateObjectBuffer, putPrivateObject } from "../storage";
import type { invoiceInputSchema } from "../validation";
import { writeAuditLog } from "../audit";
import { allocateNextDocumentNumber } from "./numbering";

export type InvoiceInputDto = z.infer<typeof invoiceInputSchema>;

async function loadImageDataUri(storageKey: string | null | undefined): Promise<string | null> {
  if (!storageKey) return null;
  try {
    const buf = await getPrivateObjectBuffer(storageKey);
    const mime =
      buf[0] === 0xff && buf[1] === 0xd8 ? "image/jpeg" : "image/png";
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

export async function saveDraftInvoice(
  tx: TenantTx,
  params: {
    companyId: string;
    actorUserId: string;
    invoiceId?: string;
    input: InvoiceInputDto;
  }
) {
  const company = await tx.company.findUniqueOrThrow({
    where: { id: params.companyId }
  });

  const customer = await tx.customer.findFirst({
    where: { id: params.input.customerId, companyId: params.companyId }
  });
  if (!customer) {
    throw new Error("Customer not found in active company");
  }

  const posStateRow = await tx.gstState.findUnique({
    where: { code: params.input.placeOfSupplyCode }
  });
  const placeOfSupplyState = posStateRow?.name || customer.defaultPlaceOfSupplyState;

  const invoiceDate = parseDateInputToUtc(params.input.invoiceDate);
  const poDate =
    params.input.poDate && params.input.poDate.trim() !== ""
      ? parseDateInputToUtc(params.input.poDate)
      : null;

  const financialYear = getIndianFinancialYear(invoiceDate);
  const dueTerms = computeDueTerms(invoiceDate, params.input.dueDays ?? null);
  const gstRateBps = Math.round(params.input.gstRatePct * 100);

  const calc = calculateInvoiceTotals({
    isGstRegistered: company.isGstRegistered,
    companyStateCode: company.stateCode,
    placeOfSupplyCode: params.input.placeOfSupplyCode,
    gstRateBps,
    isExportLut: params.input.isExportLut,
    reverseCharge: params.input.reverseCharge,
    currencyCode: params.input.currencyCode,
    exchangeRateInr: params.input.exchangeRateInr,
    lines: params.input.lines.map((l) => ({
      itemType: l.itemType,
      description: l.description,
      sacOrHsnCode: l.sacOrHsnCode,
      unit: l.unit ?? null,
      quantity: l.quantity,
      unitRatePaise: BigInt(Math.round(l.unitRateRupees * 100)),
      discountPaise: BigInt(Math.round((l.discountRupees || 0) * 100)),
      ...(l.taxRatePct !== undefined
        ? { taxRateBps: Math.round(l.taxRatePct * 100) }
        : {})
    }))
  });

  const lineCreates = calc.lines.map((l, idx) => ({
    companyId: params.companyId,
    serviceItemId: params.input.lines[idx]?.serviceItemId || null,
    lineNumber: l.lineNumber,
    itemType: l.itemType,
    description: l.description,
    sacOrHsnCode: l.sacOrHsnCode,
    unit: l.unit,
    quantity: new Prisma.Decimal(l.quantity.toString()),
    unitRatePaise: l.unitRatePaise,
    grossPaise: l.grossPaise,
    discountPaise: l.discountPaise,
    lineAmountPaise: l.lineAmountPaise,
    taxRateBps: l.taxRateBps,
    cgstPaise: l.cgstPaise,
    sgstPaise: l.sgstPaise,
    igstPaise: l.igstPaise
  }));

  const commonFields = {
    customerId: customer.id,
    financialYear,
    invoiceDate,
    dueDays: params.input.dueDays ?? null,
    dueDate: dueTerms.dueDate,
    paymentTermsLineBox: dueTerms.paymentTermsLineBox,
    paymentTermsSentence: dueTerms.paymentTermsSentence,
    referenceLabel: params.input.referenceLabel,
    poNumber: params.input.poNumber?.trim() || null,
    poDate,
    projectName: params.input.projectName?.trim() || null,
    reverseCharge: params.input.reverseCharge,
    placeOfSupplyState,
    placeOfSupplyCode: params.input.placeOfSupplyCode,
    taxRegime: calc.taxRegime,
    gstRateBps,
    hasMixedTaxRates: calc.hasMixedTaxRates,
    hasLineDiscounts: calc.hasLineDiscounts,
    currencyCode: params.input.currencyCode.toUpperCase(),
    exchangeRateInr: new Prisma.Decimal(String(params.input.exchangeRateInr || 1)),
    lutNumber: params.input.lutNumber?.trim() || company.lutNumber || null,
    tdsNote:
      params.input.tdsNote !== undefined
        ? params.input.tdsNote?.trim() || null
        : company.defaultTdsNote,
    otherNotes: params.input.otherNotes?.trim() || null,
    paymentMethods: (params.input.paymentMethods
      ? normalizePaymentMethods(params.input.paymentMethods)
      : normalizePaymentMethods(company.paymentMethods)) as unknown as Prisma.InputJsonValue,
    subtotalGrossPaise: calc.subtotalGrossPaise,
    discountTotalPaise: calc.discountTotalPaise,
    taxableValuePaise: calc.taxableValuePaise,
    cgstPaise: calc.cgstPaise,
    sgstPaise: calc.sgstPaise,
    igstPaise: calc.igstPaise,
    roundOffPaise: calc.roundOffPaise,
    totalPaise: calc.totalPaise,
    totalInrPaise: calc.totalInrPaise,
    amountInWords: calc.amountInWords,
    balanceDuePaise: calc.totalPaise
  };

  if (params.invoiceId) {
    const existing = await tx.invoice.findFirst({
      where: { id: params.invoiceId, companyId: params.companyId }
    });
    if (!existing) {
      throw new Error("Invoice not found");
    }
    if (existing.status !== "DRAFT") {
      throw new Error(
        "Issued invoices are locked and cannot be edited. Cancel or issue a credit note instead."
      );
    }

    await tx.invoiceLine.deleteMany({
      where: { invoiceId: existing.id, companyId: params.companyId }
    });

    const updated = await tx.invoice.update({
      where: { id: existing.id },
      data: {
        ...commonFields,
        lines: { create: lineCreates }
      },
      include: { lines: { orderBy: { lineNumber: "asc" } }, customer: true }
    });

    await writeAuditLog(tx, {
      companyId: params.companyId,
      actorUserId: params.actorUserId,
      action: "INVOICE_DRAFT_UPDATED",
      entityType: "Invoice",
      entityId: updated.id,
      metadata: { totalPaise: updated.totalPaise }
    });

    return updated;
  }

  const created = await tx.invoice.create({
    data: {
      companyId: params.companyId,
      status: "DRAFT",
      createdByUserId: params.actorUserId,
      ...commonFields,
      lines: { create: lineCreates }
    },
    include: { lines: { orderBy: { lineNumber: "asc" } }, customer: true }
  });

  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: "INVOICE_DRAFT_CREATED",
    entityType: "Invoice",
    entityId: created.id,
    metadata: { totalPaise: created.totalPaise }
  });

  return created;
}

export async function deleteDraftInvoice(
  tx: TenantTx,
  params: { companyId: string; invoiceId: string; actorUserId: string }
): Promise<void> {
  const existing = await tx.invoice.findFirst({
    where: { id: params.invoiceId, companyId: params.companyId }
  });
  if (!existing) {
    throw new Error("Invoice not found");
  }
  if (existing.status !== "DRAFT") {
    throw new Error("Issued invoices cannot be deleted");
  }
  await tx.invoice.delete({ where: { id: existing.id } });
  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: "INVOICE_DRAFT_DELETED",
    entityType: "Invoice",
    entityId: existing.id
  });
}

export async function duplicateInvoiceToDraft(
  tx: TenantTx,
  params: { companyId: string; sourceInvoiceId: string; actorUserId: string }
) {
  const src = await tx.invoice.findFirst({
    where: { id: params.sourceInvoiceId, companyId: params.companyId },
    include: { lines: { orderBy: { lineNumber: "asc" } } }
  });
  if (!src) {
    throw new Error("Source invoice not found");
  }

  const today = new Date();
  const todayUtc = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  );
  const fy = getIndianFinancialYear(todayUtc);
  const dueTerms = computeDueTerms(todayUtc, src.dueDays);

  const dup = await tx.invoice.create({
    data: {
      companyId: params.companyId,
      customerId: src.customerId,
      status: "DRAFT",
      financialYear: fy,
      invoiceNumber: null,
      invoiceDate: todayUtc,
      dueDays: src.dueDays,
      dueDate: dueTerms.dueDate,
      paymentTermsLineBox: dueTerms.paymentTermsLineBox,
      paymentTermsSentence: dueTerms.paymentTermsSentence,
      referenceLabel: src.referenceLabel,
      poNumber: src.poNumber,
      poDate: src.poDate,
      projectName: src.projectName,
      reverseCharge: src.reverseCharge,
      placeOfSupplyState: src.placeOfSupplyState,
      placeOfSupplyCode: src.placeOfSupplyCode,
      taxRegime: src.taxRegime,
      gstRateBps: src.gstRateBps,
      hasMixedTaxRates: src.hasMixedTaxRates,
      hasLineDiscounts: src.hasLineDiscounts,
      currencyCode: src.currencyCode,
      exchangeRateInr: src.exchangeRateInr,
      lutNumber: src.lutNumber,
      tdsNote: src.tdsNote,
      otherNotes: src.otherNotes,
      paymentMethods: (src.paymentMethods ?? undefined) as Prisma.InputJsonValue | undefined,
      subtotalGrossPaise: src.subtotalGrossPaise,
      discountTotalPaise: src.discountTotalPaise,
      taxableValuePaise: src.taxableValuePaise,
      cgstPaise: src.cgstPaise,
      sgstPaise: src.sgstPaise,
      igstPaise: src.igstPaise,
      roundOffPaise: src.roundOffPaise,
      totalPaise: src.totalPaise,
      totalInrPaise: src.totalInrPaise,
      amountInWords: src.amountInWords,
      balanceDuePaise: src.totalPaise,
      duplicatedFromId: src.id,
      createdByUserId: params.actorUserId,
      lines: {
        create: src.lines.map((l) => ({
          companyId: params.companyId,
          serviceItemId: l.serviceItemId,
          lineNumber: l.lineNumber,
          itemType: l.itemType,
          description: l.description,
          sacOrHsnCode: l.sacOrHsnCode,
          unit: l.unit,
          quantity: l.quantity,
          unitRatePaise: l.unitRatePaise,
          grossPaise: l.grossPaise,
          discountPaise: l.discountPaise,
          lineAmountPaise: l.lineAmountPaise,
          taxRateBps: l.taxRateBps,
          cgstPaise: l.cgstPaise,
          sgstPaise: l.sgstPaise,
          igstPaise: l.igstPaise
        }))
      }
    },
    include: { lines: { orderBy: { lineNumber: "asc" } }, customer: true }
  });

  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: "INVOICE_DUPLICATED",
    entityType: "Invoice",
    entityId: dup.id,
    metadata: { duplicatedFromId: src.id }
  });

  return dup;
}

export async function buildRenderModelFromInvoiceRecord(
  tx: TenantTx,
  invoiceId: string,
  companyId: string,
  copyLabel: CopyLabel = "ORIGINAL FOR RECIPIENT"
): Promise<InvoiceRenderModel> {
  const inv = await tx.invoice.findFirst({
    where: { id: invoiceId, companyId },
    include: {
      lines: { orderBy: { lineNumber: "asc" } },
      customer: true,
      company: true
    }
  });
  if (!inv) {
    throw new Error("Invoice not found");
  }

  // Use immutable snapshots when issued/cancelled; live company/customer only while DRAFT
  const issuer: IssuerSnapshotData =
    inv.status !== "DRAFT" && inv.issuerSnapshot
      ? (inv.issuerSnapshot as unknown as IssuerSnapshotData)
      : {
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
          signatureStorageKey: inv.company.signatureStorageKey,
          lutNumber: inv.company.lutNumber
        };

  const bank: BankSnapshotData =
    inv.status !== "DRAFT" && inv.bankSnapshot
      ? (inv.bankSnapshot as unknown as BankSnapshotData)
      : {
          bankAccountName: inv.company.bankAccountName,
          bankName: inv.company.bankName,
          bankAccountNumber: inv.company.bankAccountNumber,
          bankIfsc: inv.company.bankIfsc,
          bankBranch: inv.company.bankBranch,
          swiftCode: inv.company.swiftCode,
          upiId: inv.company.upiId,
          paymentMethods: normalizePaymentMethods(
            inv.paymentMethods ?? inv.company.paymentMethods
          )
        };

  const customer: CustomerSnapshotData =
    inv.status !== "DRAFT" && inv.customerSnapshot
      ? (inv.customerSnapshot as unknown as CustomerSnapshotData)
      : {
          legalName: inv.customer.legalName,
          addressLine1: inv.customer.addressLine1,
          addressLine2: inv.customer.addressLine2,
          addressLine3: inv.customer.addressLine3,
          country: inv.customer.country,
          stateName: inv.customer.stateName,
          stateCode: inv.customer.stateCode,
          gstin: inv.customer.gstin,
          pan: inv.customer.pan,
          contactPerson: inv.customer.contactPerson,
          contactEmailOrPhone: inv.customer.contactEmailOrPhone
        };

  const [logoDataUri, signatureDataUri] = await Promise.all([
    loadImageDataUri(issuer.logoStorageKey),
    loadImageDataUri(issuer.signatureStorageKey)
  ]);

  let qrDataUri: string | null = null;
  if (inv.irn && inv.signedQrPayload) {
    qrDataUri = await QRCode.toDataURL(inv.signedQrPayload, {
      margin: 1,
      width: 160
    });
  }

  let paymentQrDataUri: string | null = null;
  if (bank.paymentMethods?.qrCode && bank.upiId && inv.currencyCode === "INR") {
    const uri = buildUpiUri({
      vpa: bank.upiId,
      payeeName: issuer.legalName,
      amountRupees: Number(inv.balanceDuePaise > BigInt(0) ? inv.balanceDuePaise : inv.totalPaise) / 100,
      note: inv.invoiceNumber ? `Invoice ${inv.invoiceNumber}` : undefined
    });
    paymentQrDataUri = await QRCode.toDataURL(uri, { margin: 1, width: 200 });
  }

  return buildInvoiceRenderModel({
    copyLabel,
    invoiceNumber: inv.invoiceNumber,
    status: inv.status,
    invoiceDate: inv.invoiceDate,
    dueDays: inv.dueDays,
    referenceLabel: inv.referenceLabel,
    poNumber: inv.poNumber,
    poDate: inv.poDate,
    projectName: inv.projectName,
    reverseCharge: inv.reverseCharge,
    placeOfSupplyState: inv.placeOfSupplyState,
    placeOfSupplyCode: inv.placeOfSupplyCode,
    gstRateBps: inv.gstRateBps,
    isExportLut: inv.taxRegime === "EXPORT_LUT",
    lutNumber: inv.lutNumber,
    currencyCode: inv.currencyCode,
    exchangeRateInr: inv.exchangeRateInr.toString(),
    tdsNote: inv.tdsNote,
    otherNotes: inv.otherNotes,
    issuer,
    bank,
    paymentQrDataUri,
    customer,
    logoDataUri,
    signatureDataUri,
    eInvoice:
      inv.irn && inv.ackNo && inv.ackDate
        ? {
            irn: inv.irn,
            ackNo: inv.ackNo,
            ackDate: inv.ackDate,
            qrDataUri
          }
        : null,
    lines: inv.lines.map((l) => ({
      itemType: l.itemType,
      description: l.description,
      sacOrHsnCode: l.sacOrHsnCode,
      unit: l.unit,
      quantity: l.quantity.toString(),
      unitRatePaise: l.unitRatePaise,
      discountPaise: l.discountPaise,
      taxRateBps: l.taxRateBps
    }))
  });
}

/**
 * Atomically issues a DRAFT invoice:
 *   1. Row-locks Invoice & NumberSeries inside PostgreSQL RLS transaction
 *   2. Allocates unique per-FY invoice number (<= 16 chars)
 *   3. Freezes company, bank, customer, and terms snapshots
 *   4. Renders & stores both ORIGINAL FOR RECIPIENT and DUPLICATE FOR SUPPLIER PDFs in private S3
 */
export async function issueDraftInvoice(params: {
  companyId: string;
  invoiceId: string;
  actorUserId: string;
}) {
  // Step 1: Allocate number + snapshot inside atomic DB transaction
  const issued = await withCompanyRls(
    params.companyId,
    async (tx) => {
      const lockedInv = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT "id", "status"::text AS "status"
        FROM "Invoice"
        WHERE "id" = ${params.invoiceId}::uuid
          AND "companyId" = ${params.companyId}::uuid
        FOR UPDATE
      `;
      if (!lockedInv[0]) {
        throw new Error("Invoice not found");
      }
      if (lockedInv[0].status !== "DRAFT") {
        throw new Error("Invoice has already been issued");
      }

      const inv = await tx.invoice.findUniqueOrThrow({
        where: { id: params.invoiceId },
        include: {
          lines: { orderBy: { lineNumber: "asc" } },
          customer: true,
          company: true
        }
      });

      if (inv.lines.length === 0) {
        throw new Error("Cannot issue an invoice with zero line items");
      }

      // Copy frozen snapshot of current company logo so future company logo replacements
      // never alter already-issued historical invoices
      let frozenLogoKey = inv.company.logoStorageKey;
      if (inv.company.logoStorageKey) {
        try {
          const logoBytes = await getPrivateObjectBuffer(inv.company.logoStorageKey);
          frozenLogoKey = await putPrivateObject({
            key: `companies/${params.companyId}/invoices/${inv.id}/frozen-logo.png`,
            body: logoBytes,
            contentType: "image/png"
          });
        } catch {
          frozenLogoKey = inv.company.logoStorageKey;
        }
      }

      const fy = getIndianFinancialYear(inv.invoiceDate);

      const nowIst = new Date(Date.now() + 330 * 60 * 1000);
      const todayIstUtc = new Date(
        Date.UTC(nowIst.getUTCFullYear(), nowIst.getUTCMonth(), nowIst.getUTCDate())
      );
      if (inv.invoiceDate > todayIstUtc) {
        throw new Error("Invoice date cannot be in the future. Issue it on or after that date.");
      }

      // Sequential numbers must follow chronological dates within a financial year.
      const latestIssued = await tx.invoice.findFirst({
        where: {
          companyId: params.companyId,
          financialYear: fy,
          status: { not: "DRAFT" },
          invoiceNumber: { not: null }
        },
        orderBy: { invoiceDate: "desc" },
        select: { invoiceDate: true, invoiceNumber: true }
      });
      if (latestIssued && inv.invoiceDate < latestIssued.invoiceDate) {
        throw new Error(
          `Invoice date cannot be earlier than the last issued invoice ${latestIssued.invoiceNumber} (${formatDateDdMmYyyy(latestIssued.invoiceDate)}). Change the date to keep numbering in date order.`
        );
      }

      const allocatedNumber = await allocateNextDocumentNumber(tx, {
        companyId: params.companyId,
        docType: "INVOICE",
        financialYear: fy
      });

      const issuerSnapshot: IssuerSnapshotData = {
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
        logoStorageKey: frozenLogoKey,
        signatureStorageKey: inv.company.signatureStorageKey,
        lutNumber: inv.company.lutNumber
      };

      const bankSnapshot: BankSnapshotData = {
        bankAccountName: inv.company.bankAccountName,
        bankName: inv.company.bankName,
        bankAccountNumber: inv.company.bankAccountNumber,
        bankIfsc: inv.company.bankIfsc,
        bankBranch: inv.company.bankBranch,
        swiftCode: inv.company.swiftCode,
        upiId: inv.company.upiId,
        paymentMethods: normalizePaymentMethods(
          inv.paymentMethods ?? inv.company.paymentMethods
        )
      };

      const customerSnapshot: CustomerSnapshotData = {
        legalName: inv.customer.legalName,
        addressLine1: inv.customer.addressLine1,
        addressLine2: inv.customer.addressLine2,
        addressLine3: inv.customer.addressLine3,
        country: inv.customer.country,
        stateName: inv.customer.stateName,
        stateCode: inv.customer.stateCode,
        gstin: inv.customer.gstin,
        pan: inv.customer.pan,
        contactPerson: inv.customer.contactPerson,
        contactEmailOrPhone: inv.customer.contactEmailOrPhone
      };

      const termsSnapshot = {
        paymentTermsLineBox: inv.paymentTermsLineBox,
        paymentTermsSentence: inv.paymentTermsSentence,
        msmedClause: buildMsmedClause(inv.company.udyamNumber),
        tdsNote: inv.tdsNote,
        otherNotes: inv.otherNotes
      };

      const updated = await tx.invoice.update({
        where: { id: inv.id },
        data: {
          status: "ISSUED",
          financialYear: fy,
          invoiceNumber: allocatedNumber,
          issuedAt: new Date(),
          issuedByUserId: params.actorUserId,
          balanceDuePaise: inv.totalPaise,
          issuerSnapshot: issuerSnapshot as unknown as Prisma.InputJsonValue,
          bankSnapshot: bankSnapshot as unknown as Prisma.InputJsonValue,
          customerSnapshot: customerSnapshot as unknown as Prisma.InputJsonValue,
          termsSnapshot: termsSnapshot as unknown as Prisma.InputJsonValue
        }
      });

      await writeAuditLog(tx, {
        companyId: params.companyId,
        actorUserId: params.actorUserId,
        action: "INVOICE_ISSUED",
        entityType: "Invoice",
        entityId: updated.id,
        metadata: {
          invoiceNumber: allocatedNumber,
          financialYear: fy,
          totalPaise: updated.totalPaise
        }
      });

      return updated;
    },
    { timeout: 30000 }
  );

  // Step 2: Render & store immutable ORIGINAL and DUPLICATE PDFs in private S3
  await regenerateAndStoreFrozenPdfs(params.companyId, issued.id);

  return withCompanyRls(params.companyId, (tx) =>
    tx.invoice.findUniqueOrThrow({
      where: { id: issued.id },
      include: { lines: { orderBy: { lineNumber: "asc" } }, customer: true }
    })
  );
}

export async function regenerateAndStoreFrozenPdfs(
  companyId: string,
  invoiceId: string
): Promise<{ originalPdfKey: string; duplicatePdfKey: string }> {
  const [origModel, dupModel] = await withCompanyRls(companyId, async (tx) => [
    await buildRenderModelFromInvoiceRecord(
      tx,
      invoiceId,
      companyId,
      "ORIGINAL FOR RECIPIENT"
    ),
    await buildRenderModelFromInvoiceRecord(
      tx,
      invoiceId,
      companyId,
      "DUPLICATE FOR SUPPLIER"
    )
  ]);

  const [origPdf, dupPdf] = await Promise.all([
    renderInvoicePdfBuffer(origModel),
    renderInvoicePdfBuffer(dupModel)
  ]);

  const [originalPdfKey, duplicatePdfKey] = await Promise.all([
    putPrivateObject({
      key: `companies/${companyId}/invoices/${invoiceId}/original-for-recipient.pdf`,
      body: origPdf,
      contentType: "application/pdf"
    }),
    putPrivateObject({
      key: `companies/${companyId}/invoices/${invoiceId}/duplicate-for-supplier.pdf`,
      body: dupPdf,
      contentType: "application/pdf"
    })
  ]);

  await withCompanyRls(companyId, (tx) =>
    tx.invoice.update({
      where: { id: invoiceId },
      data: { originalPdfKey, duplicatePdfKey }
    })
  );

  return { originalPdfKey, duplicatePdfKey };
}

export async function cancelIssuedInvoice(params: {
  companyId: string;
  invoiceId: string;
  reason: string;
  actorUserId: string;
}) {
  const cancelled = await withCompanyRls(params.companyId, async (tx) => {
    const inv = await tx.invoice.findFirst({
      where: { id: params.invoiceId, companyId: params.companyId },
      include: {
        payments: { where: { isVoided: false } }
      }
    });
    if (!inv) {
      throw new Error("Invoice not found");
    }
    if (inv.status === "DRAFT") {
      throw new Error("Draft invoices should be deleted rather than cancelled");
    }
    if (inv.status === "CANCELLED") {
      throw new Error("Invoice is already cancelled");
    }
    if (inv.payments.length > 0) {
      throw new Error(
        "Void recorded payments or issue a Credit Note instead of cancelling a paid/partly-paid invoice"
      );
    }

    const updated = await tx.invoice.update({
      where: { id: inv.id },
      data: {
        status: "CANCELLED",
        cancelledAt: new Date(),
        cancelledByUserId: params.actorUserId,
        cancellationReason: params.reason.trim(),
        balanceDuePaise: 0n
      }
    });

    await writeAuditLog(tx, {
      companyId: params.companyId,
      actorUserId: params.actorUserId,
      action: "INVOICE_CANCELLED",
      entityType: "Invoice",
      entityId: updated.id,
      metadata: { invoiceNumber: updated.invoiceNumber, reason: params.reason.trim() }
    });

    return updated;
  });

  await regenerateAndStoreFrozenPdfs(params.companyId, cancelled.id);
  return cancelled;
}

export async function recalculateInvoiceBalanceAndStatus(
  tx: TenantTx,
  invoiceId: string,
  companyId: string,
  asOfDate: Date = new Date()
) {
  const inv = await tx.invoice.findFirst({
    where: { id: invoiceId, companyId },
    include: {
      payments: { where: { isVoided: false } },
      creditNotes: { where: { status: "ISSUED" } },
      debitNotes: { where: { status: "ISSUED" } }
    }
  });
  if (!inv || inv.status === "DRAFT" || inv.status === "CANCELLED") {
    return inv;
  }

  const amountReceivedPaise = inv.payments.reduce(
    (s, p) => s + p.amountReceivedPaise,
    0n
  );
  const tdsDeductedPaise = inv.payments.reduce((s, p) => s + p.tdsDeductedPaise, 0n);
  const creditedPaise = inv.creditNotes.reduce((s, c) => s + c.totalPaise, 0n);
  const debitedPaise = inv.debitNotes.reduce((s, d) => s + d.totalPaise, 0n);

  const netPayable = inv.totalPaise + debitedPaise - creditedPaise;
  const totalSettled = amountReceivedPaise + tdsDeductedPaise;
  const balanceDuePaise = netPayable > totalSettled ? netPayable - totalSettled : 0n;

  const todayUtc = new Date(
    Date.UTC(asOfDate.getUTCFullYear(), asOfDate.getUTCMonth(), asOfDate.getUTCDate())
  );

  let nextStatus: InvoiceStatus;
  if (balanceDuePaise === 0n && netPayable >= 0n) {
    nextStatus = "PAID";
  } else if (totalSettled > 0n) {
    nextStatus = "PARTLY_PAID";
  } else if (inv.dueDate && inv.dueDate.getTime() < todayUtc.getTime()) {
    nextStatus = "OVERDUE";
  } else if (inv.sentAt) {
    nextStatus = "SENT";
  } else {
    nextStatus = "ISSUED";
  }

  return tx.invoice.update({
    where: { id: inv.id },
    data: {
      amountReceivedPaise,
      tdsDeductedPaise,
      creditedPaise,
      debitedPaise,
      balanceDuePaise,
      status: nextStatus
    }
  });
}

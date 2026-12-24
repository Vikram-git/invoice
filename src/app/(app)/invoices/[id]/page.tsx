import { notFound } from "next/navigation";
import QRCode from "qrcode";
import { ALL_ROLES, runTenantAction } from "@/lib/rbac";
import { getPrivateObjectBuffer } from "@/lib/storage";
import {
  buildInvoiceRenderModel,
  type BankSnapshotData,
  type CustomerSnapshotData,
  type IssuerSnapshotData
} from "@/lib/pdf/invoice-template-model";
import { InvoiceDetailClient } from "@/components/invoice-detail-client";
import { buildUpiUri, normalizePaymentMethods } from "@/lib/payment-methods";

export const dynamic = "force-dynamic";

export default async function InvoiceDetailPage({
  params
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const data = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
    const [company, invoice] = await Promise.all([
      tx.company.findUniqueOrThrow({ where: { id: ctx.companyId } }),
      tx.invoice.findFirst({
        where: { id, companyId: ctx.companyId },
        include: {
          customer: true,
          lines: { orderBy: { lineNumber: "asc" } },
          payments: { orderBy: { paymentDate: "desc" } },
          creditNotes: { orderBy: { issueDate: "desc" } },
          debitNotes: { orderBy: { issueDate: "desc" } },
          emailLogs: { orderBy: { createdAt: "desc" }, take: 10 }
        }
      })
    ]);
    return { company, invoice };
  });

  if (!data.invoice) {
    notFound();
  }

  const { company, invoice } = data;
  const isDraft = invoice.status === "DRAFT";

  const issuer: IssuerSnapshotData = isDraft
    ? {
        legalName: company.legalName,
        addressLine1: company.addressLine1,
        addressLine2: company.addressLine2,
        stateName: company.stateName,
        stateCode: company.stateCode,
        isGstRegistered: company.isGstRegistered,
        gstin: company.gstin,
        pan: company.pan,
        cin: company.cin,
        udyamNumber: company.udyamNumber,
        email: company.email,
        website: company.website,
        phone: company.phone,
        signingForText: company.signingForText,
        signatoryName: company.signatoryName,
        signatoryDesignation: company.signatoryDesignation,
        logoStorageKey: company.logoStorageKey,
        signatureStorageKey: company.signatureStorageKey,
        lutNumber: company.lutNumber
      }
    : (invoice.issuerSnapshot as unknown as IssuerSnapshotData);

  const bank: BankSnapshotData = isDraft
    ? {
        bankAccountName: company.bankAccountName,
        bankName: company.bankName,
        bankAccountNumber: company.bankAccountNumber,
        bankIfsc: company.bankIfsc,
        bankBranch: company.bankBranch,
        swiftCode: company.swiftCode,
        upiId: company.upiId,
        paymentMethods: normalizePaymentMethods(
          invoice.paymentMethods ?? company.paymentMethods
        )
      }
    : (invoice.bankSnapshot as unknown as BankSnapshotData);

  let paymentQrDataUri: string | null = null;
  if (bank.paymentMethods?.qrCode && bank.upiId && invoice.currencyCode === "INR") {
    const outstanding =
      invoice.balanceDuePaise > BigInt(0) ? invoice.balanceDuePaise : invoice.totalPaise;
    paymentQrDataUri = await QRCode.toDataURL(
      buildUpiUri({
        vpa: bank.upiId,
        payeeName: issuer.legalName,
        amountRupees: Number(outstanding) / 100,
        note: invoice.invoiceNumber ? `Invoice ${invoice.invoiceNumber}` : undefined
      }),
      { margin: 1, width: 200 }
    );
  }

  const customer: CustomerSnapshotData = isDraft
    ? {
        legalName: invoice.customer.legalName,
        addressLine1: invoice.customer.addressLine1,
        addressLine2: invoice.customer.addressLine2,
        addressLine3: invoice.customer.addressLine3,
        country: invoice.customer.country,
        stateName: invoice.customer.stateName,
        stateCode: invoice.customer.stateCode,
        gstin: invoice.customer.gstin,
        pan: invoice.customer.pan,
        contactPerson: invoice.customer.contactPerson,
        contactEmailOrPhone: invoice.customer.contactEmailOrPhone
      }
    : (invoice.customerSnapshot as unknown as CustomerSnapshotData);

  let logoDataUri: string | null = null;
  if (issuer.logoStorageKey) {
    try {
      const b = await getPrivateObjectBuffer(issuer.logoStorageKey);
      logoDataUri = `data:image/png;base64,${b.toString("base64")}`;
    } catch {
      logoDataUri = null;
    }
  }

  let signatureDataUri: string | null = null;
  if (issuer.signatureStorageKey) {
    try {
      const b = await getPrivateObjectBuffer(issuer.signatureStorageKey);
      signatureDataUri = `data:image/png;base64,${b.toString("base64")}`;
    } catch {
      signatureDataUri = null;
    }
  }

  let einvoiceQrDataUri: string | null = null;
  if (invoice.signedQrPayload) {
    einvoiceQrDataUri = await QRCode.toDataURL(invoice.signedQrPayload, {
      margin: 1,
      width: 140
    });
  }

  const baseParams = {
    invoiceNumber: invoice.invoiceNumber,
    status: invoice.status,
    invoiceDate: invoice.invoiceDate,
    dueDays: invoice.dueDays,
    referenceLabel: invoice.referenceLabel,
    poNumber: invoice.poNumber,
    poDate: invoice.poDate,
    projectName: invoice.projectName,
    reverseCharge: invoice.reverseCharge,
    placeOfSupplyState: invoice.placeOfSupplyState,
    placeOfSupplyCode: invoice.placeOfSupplyCode,
    gstRateBps: invoice.gstRateBps,
    isExportLut: invoice.taxRegime === "EXPORT_LUT",
    lutNumber: invoice.lutNumber,
    currencyCode: invoice.currencyCode,
    exchangeRateInr: Number(invoice.exchangeRateInr),
    tdsNote: invoice.tdsNote,
    otherNotes: invoice.otherNotes,
    eInvoice:
      invoice.irn && invoice.ackNo && invoice.ackDate
        ? {
            irn: invoice.irn,
            ackNo: invoice.ackNo,
            ackDate: invoice.ackDate,
            qrDataUri: einvoiceQrDataUri
          }
        : null,
    issuer,
    bank,
    paymentQrDataUri,
    customer,
    logoDataUri,
    signatureDataUri,
    lines: invoice.lines.map((l) => ({
      itemType: l.itemType,
      description: l.description,
      sacOrHsnCode: l.sacOrHsnCode,
      unit: l.unit,
      quantity: Number(l.quantity),
      unitRatePaise: l.unitRatePaise,
      discountPaise: l.discountPaise,
      taxRateBps: l.taxRateBps
    }))
  };

  const modelOriginal = buildInvoiceRenderModel({
    ...baseParams,
    copyLabel: "ORIGINAL FOR RECIPIENT"
  });
  const modelDuplicate = buildInvoiceRenderModel({
    ...baseParams,
    copyLabel: "DUPLICATE FOR SUPPLIER"
  });

  const maybeEmail =
    invoice.customer.email?.trim() ||
    (invoice.customer.contactEmailOrPhone?.includes("@")
      ? invoice.customer.contactEmailOrPhone.split(/[,\s]+/).find((s) => s.includes("@")) || ""
      : "");
  const maybePhone =
    invoice.customer.phone?.trim() ||
    (invoice.customer.contactEmailOrPhone && !invoice.customer.contactEmailOrPhone.includes("@")
      ? invoice.customer.contactEmailOrPhone.trim()
      : "");

  return (
    <InvoiceDetailClient
      invoiceId={invoice.id}
      invoiceNumber={invoice.invoiceNumber}
      status={invoice.status}
      currencyCode={invoice.currencyCode}
      totalPaise={invoice.totalPaise.toString()}
      balanceDuePaise={invoice.balanceDuePaise.toString()}
      customerEmail={maybeEmail}
      customerPhone={maybePhone}
      irn={invoice.irn}
      eInvoice={{
        ackNo: invoice.ackNo,
        ackDate: invoice.ackDate ? invoice.ackDate.toISOString() : null,
        qrDataUri: einvoiceQrDataUri,
        isGenerated: Boolean(invoice.irn),
        eligibilityIssue: !company.isGstRegistered || !company.gstin
          ? "Your company must be GST registered with a valid GSTIN (Settings)."
          : !invoice.customer.gstin && invoice.taxRegime !== "EXPORT_LUT"
            ? "E-invoicing applies to B2B invoices only. Add the customer's GSTIN (Customers) or use an export (LUT) invoice."
            : null
      }}
      modelOriginal={modelOriginal}
      modelDuplicate={modelDuplicate}
      payments={invoice.payments.map((p) => ({
        id: p.id,
        paymentDate: p.paymentDate.toISOString(),
        amountReceivedPaise: p.amountReceivedPaise.toString(),
        tdsDeductedPaise: p.tdsDeductedPaise.toString(),
        paymentMode: p.method,
        referenceNumber: p.referenceNumber,
        isVoided: p.isVoided
      }))}
      creditNotes={invoice.creditNotes.map((cn) => ({
        id: cn.id,
        noteNumber: cn.creditNoteNumber || "DRAFT",
        noteDate: cn.issueDate.toISOString(),
        reason: cn.reason,
        totalPaise: cn.totalPaise.toString()
      }))}
      debitNotes={invoice.debitNotes.map((dn) => ({
        id: dn.id,
        noteNumber: dn.debitNoteNumber || "DRAFT",
        noteDate: dn.issueDate.toISOString(),
        reason: dn.reason,
        totalPaise: dn.totalPaise.toString()
      }))}
      emailLogs={invoice.emailLogs.map((l) => ({
        id: l.id,
        toEmail: l.recipientEmail,
        subject: l.subject,
        status: l.status,
        sentAt: l.createdAt.toISOString()
      }))}
      linesForNote={invoice.lines.map((l) => ({
        description: l.description,
        sacOrHsnCode: l.sacOrHsnCode,
        quantity: Number(l.quantity),
        unitRateRupees: Number(l.unitRatePaise) / 100
      }))}
    />
  );
}

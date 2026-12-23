import { notFound, redirect } from "next/navigation";
import { prismaSystem } from "@/lib/db";
import { toIsoDateOnly } from "@/lib/indian-format";
import { ALL_ROLES, runTenantAction } from "@/lib/rbac";
import { getPrivateObjectBuffer } from "@/lib/storage";
import { InvoiceStudio } from "@/components/invoice-studio";
import { normalizePaymentMethods } from "@/lib/payment-methods";

export const dynamic = "force-dynamic";

export default async function EditDraftInvoicePage({
  params
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [refStates, refSacs, workspace] = await Promise.all([
    prismaSystem.gstState.findMany({ orderBy: { code: "asc" } }),
    prismaSystem.sacCode.findMany({ orderBy: { code: "asc" } }),
    runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const [company, invoice, customers, serviceItems] = await Promise.all([
        tx.company.findUniqueOrThrow({ where: { id: ctx.companyId } }),
        tx.invoice.findFirst({
          where: { id, companyId: ctx.companyId },
          include: { lines: { orderBy: { lineNumber: "asc" } } }
        }),
        tx.customer.findMany({
          where: { companyId: ctx.companyId, isArchived: false },
          orderBy: { legalName: "asc" }
        }),
        tx.serviceItem.findMany({
          where: { companyId: ctx.companyId, isArchived: false },
          orderBy: { name: "asc" }
        })
      ]);
      return { company, invoice, customers, serviceItems };
    })
  ]);

  if (!workspace.invoice) {
    notFound();
  }
  if (workspace.invoice.status !== "DRAFT") {
    redirect(`/invoices/${workspace.invoice.id}`);
  }

  const { company, invoice, customers, serviceItems } = workspace;

  let logoDataUri: string | null = null;
  if (company.logoStorageKey) {
    try {
      const b = await getPrivateObjectBuffer(company.logoStorageKey);
      logoDataUri = `data:image/png;base64,${b.toString("base64")}`;
    } catch {
      logoDataUri = null;
    }
  }

  let signatureDataUri: string | null = null;
  if (company.signatureStorageKey) {
    try {
      const b = await getPrivateObjectBuffer(company.signatureStorageKey);
      signatureDataUri = `data:image/png;base64,${b.toString("base64")}`;
    } catch {
      signatureDataUri = null;
    }
  }

  return (
    <InvoiceStudio
      issuer={{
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
      }}
      bank={{
        bankAccountName: company.bankAccountName,
        bankName: company.bankName,
        bankAccountNumber: company.bankAccountNumber,
        bankIfsc: company.bankIfsc,
        bankBranch: company.bankBranch,
        swiftCode: company.swiftCode,
        upiId: company.upiId
      }}
      logoDataUri={logoDataUri}
      signatureDataUri={signatureDataUri}
      customers={customers}
      serviceItems={serviceItems.map((s) => ({
        id: s.id,
        itemType: s.itemType,
        name: s.name,
        description: s.description,
        sacOrHsnCode: s.sacOrHsnCode,
        defaultRatePaise: s.defaultRatePaise.toString(),
        defaultQty: s.defaultQty.toString(),
        unit: s.unit,
        taxRateBps: s.taxRateBps
      }))}
      states={refStates}
      sacCodes={refSacs}
      initial={{
        id: invoice.id,
        customerId: invoice.customerId,
        invoiceDate: toIsoDateOnly(invoice.invoiceDate),
        dueDays: invoice.dueDays !== null ? String(invoice.dueDays) : "",
        referenceLabel: invoice.referenceLabel,
        poNumber: invoice.poNumber || "",
        poDate: invoice.poDate ? toIsoDateOnly(invoice.poDate) : "",
        projectName: invoice.projectName || "",
        reverseCharge: invoice.reverseCharge,
        placeOfSupplyCode: invoice.placeOfSupplyCode,
        gstRatePct: invoice.gstRateBps / 100,
        isExportLut: invoice.taxRegime === "EXPORT_LUT",
        lutNumber: invoice.lutNumber || "",
        currencyCode: invoice.currencyCode,
        exchangeRateInr: Number(invoice.exchangeRateInr),
        allowMoreThan8Lines: invoice.lines.length > 8,
        tdsNote: invoice.tdsNote || "",
        otherNotes: invoice.otherNotes || "",
        paymentMethods: normalizePaymentMethods(
          invoice.paymentMethods ?? company.paymentMethods
        ),
        lines: invoice.lines.map((l) => ({
          serviceItemId: l.serviceItemId,
          itemType: l.itemType,
          description: l.description,
          sacOrHsnCode: l.sacOrHsnCode,
          unit: l.unit,
          quantity: Number(l.quantity),
          unitRateRupees: Number(l.unitRatePaise) / 100,
          discountRupees: Number(l.discountPaise) / 100,
          taxRatePct: l.taxRateBps / 100
        }))
      }}
    />
  );
}

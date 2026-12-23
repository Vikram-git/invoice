import Link from "next/link";
import { prismaSystem } from "@/lib/db";
import { toIsoDateOnly } from "@/lib/indian-format";
import { ALL_ROLES, runTenantAction } from "@/lib/rbac";
import { getPrivateObjectBuffer } from "@/lib/storage";
import { InvoiceStudio } from "@/components/invoice-studio";
import { normalizePaymentMethods } from "@/lib/payment-methods";
import { Card } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

export default async function NewInvoicePage() {
  const [refStates, refSacs, workspace] = await Promise.all([
    prismaSystem.gstState.findMany({ orderBy: { code: "asc" } }),
    prismaSystem.sacCode.findMany({ orderBy: { code: "asc" } }),
    runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const [company, customers, serviceItems] = await Promise.all([
        tx.company.findUniqueOrThrow({ where: { id: ctx.companyId } }),
        tx.customer.findMany({
          where: { companyId: ctx.companyId, isArchived: false },
          orderBy: { legalName: "asc" }
        }),
        tx.serviceItem.findMany({
          where: { companyId: ctx.companyId, isArchived: false },
          orderBy: { name: "asc" }
        })
      ]);
      return { company, customers, serviceItems };
    })
  ]);

  const { company, customers, serviceItems } = workspace;

  if (customers.length === 0) {
    return (
      <Card className="p-8 text-center max-w-lg mx-auto">
        <h1 className="text-lg font-bold text-[#0A2540]">Add a customer first</h1>
        <p className="text-xs text-[#5A6B80] mt-2">
          Create or import at least one customer in your company workspace before creating an invoice.
        </p>
        <Link
          href="/customers"
          className="mt-4 inline-block rounded-md bg-[#14B39A] px-4 py-2 text-xs font-semibold text-white"
        >
          Go to Customers
        </Link>
      </Card>
    );
  }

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

  const firstCustomer = customers[0]!;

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
        customerId: firstCustomer.id,
        invoiceDate: toIsoDateOnly(new Date()),
        dueDays:
          company.defaultDueDays !== null && company.defaultDueDays !== undefined
            ? String(company.defaultDueDays)
            : "15",
        referenceLabel: company.defaultReferenceLabel,
        poNumber: "",
        poDate: "",
        projectName: "",
        reverseCharge: false,
        placeOfSupplyCode: firstCustomer.defaultPlaceOfSupplyCode,
        gstRatePct: company.defaultGstRateBps / 100,
        isExportLut: false,
        lutNumber: company.lutNumber || "",
        currencyCode: "INR",
        exchangeRateInr: 1,
        allowMoreThan8Lines: false,
        tdsNote: company.defaultTdsNote,
        otherNotes: "",
        paymentMethods: normalizePaymentMethods(company.paymentMethods),
        lines: [
          {
            itemType: "SERVICE",
            description: serviceItems[0]?.description || "",
            sacOrHsnCode: serviceItems[0]?.sacOrHsnCode || "998314",
            quantity: serviceItems[0] ? Number(serviceItems[0].defaultQty) : 1,
            unitRateRupees: serviceItems[0]
              ? Number(serviceItems[0].defaultRatePaise) / 100
              : 0,
            discountRupees: 0,
            taxRatePct: company.defaultGstRateBps / 100
          }
        ]
      }}
    />
  );
}

import { beforeAll, describe, expect, it } from "vitest";
import { prismaSystem, withCompanyRls } from "@/lib/db";
import {
  convertSalesDocumentToDraftInvoice,
  createAndIssueSalesDocument,
  createInvoiceShareLink,
  createRecurringSchedule,
  emailInvoicePdf,
  generateDueRecurringDrafts,
  resolveCustomerShareToken
} from "@/lib/services/automation-service";
import {
  createAndIssueCreditOrDebitNote,
  getCustomerStatementLedger
} from "@/lib/services/money-service";
import {
  buildRenderModelFromInvoiceRecord,
  issueDraftInvoice,
  saveDraftInvoice
} from "@/lib/services/invoice-service";
import { generateInvoiceIrnAndQr } from "@/lib/services/business-service";

describe("Phase 3, 4 & 5 End-to-End Domain Workflows", () => {
  let companyId = "";
  let userId = "";
  let customerId = "";

  beforeAll(async () => {
    process.env.ALLOW_STRUCTURAL_PDF_FALLBACK = "true";
    const suffix = Date.now().toString(36);

    const user = await prismaSystem.user.create({
      data: {
        email: `p345-${suffix}@example.in`,
        name: "Phase Tester",
        passwordHash: "hash"
      }
    });
    userId = user.id;

    const newId = crypto.randomUUID();
    await withCompanyRls(newId, async (tx) => {
      await tx.company.create({
        data: {
          id: newId,
          slug: `phase345-${suffix}`,
          legalName: "Phase 345 Systems Pvt Ltd",
          addressLine1: "BKC, Mumbai",
          addressLine2: "Bandra East, Mumbai 400051",
          stateName: "Maharashtra",
          stateCode: "27",
          isGstRegistered: true,
          gstin: "27AABCP1234R1Z5",
          pan: "AABCP1234R",
          email: `billing-${suffix}@phase345.in`,
          bankAccountName: "Phase 345 Systems Pvt Ltd",
          bankName: "HDFC Bank",
          bankAccountNumber: "12345678901234",
          bankIfsc: "HDFC0000240",
          bankBranch: "BKC, Mumbai",
          signingForText: "For Phase 345 Systems Pvt Ltd",
          invoicePrefix: "PHS",
          lutNumber: "AD270426009911Z"
        }
      });
      const cust = await tx.customer.create({
        data: {
          companyId: newId,
          legalName: "Global Client Corp",
          addressLine1: "MG Road, Bengaluru",
          addressLine2: "Bengaluru 560001",
          stateName: "Karnataka",
          stateCode: "29",
          defaultPlaceOfSupplyState: "Karnataka",
          defaultPlaceOfSupplyCode: "29",
          gstin: "29AABCG5566M1Z1",
          pan: "AABCG5566M"
        }
      });
      customerId = cust.id;
    });
    await prismaSystem.membership.create({
      data: { userId, companyId: newId, role: "OWNER" }
    });
    companyId = newId;
  });

  it("creates a Quotation with frozen PDF and converts it into a Draft Invoice", async () => {
    const quote = await createAndIssueSalesDocument({
      companyId,
      actorUserId: userId,
      input: {
        docType: "QUOTATION",
        customerId,
        issueDate: "2026-05-10",
        projectName: "GenAI Copilot Rollout",
        placeOfSupplyCode: "29",
        gstRatePct: 18,
        currencyCode: "INR",
        lines: [
          {
            itemType: "SERVICE",
            description: "Architecture & Pilot",
            sacOrHsnCode: "998314",
            quantity: 1,
            unitRateRupees: 200000,
            discountRupees: 0
          }
        ]
      }
    });

    expect(quote.documentNumber).toBe("PHS-QT/26-27/001");
    expect(quote.pdfStorageKey).toBeTruthy();

    const draft = await withCompanyRls(companyId, (tx) =>
      convertSalesDocumentToDraftInvoice(tx, {
        companyId,
        actorUserId: userId,
        salesDocumentId: quote.id
      })
    );
    expect(draft.status).toBe("DRAFT");
    expect(draft.totalPaise).toBe(23600000n);
  });

  it("generates Draft invoices from due Recurring Retainer schedules without silently issuing numbers", async () => {
    await withCompanyRls(companyId, (tx) =>
      createRecurringSchedule(tx, {
        companyId,
        actorUserId: userId,
        input: {
          customerId,
          name: "Monthly Retainer",
          frequency: "MONTHLY",
          nextRunDate: "2026-04-01",
          dueDays: 15,
          gstRatePct: 18,
          lines: [
            {
              itemType: "SERVICE",
              description: "Monthly MLOps Retainer",
              sacOrHsnCode: "998313",
              quantity: 1,
              unitRateRupees: 100000,
              discountRupees: 0
            }
          ]
        }
      })
    );

    const result = await withCompanyRls(companyId, (tx) =>
      generateDueRecurringDrafts(tx, {
        companyId,
        actorUserId: userId,
        asOfDate: new Date(Date.UTC(2026, 4, 15))
      })
    );

    expect(result.generatedCount).toBeGreaterThanOrEqual(1);
    const createdInv = await withCompanyRls(companyId, (tx) =>
      tx.invoice.findUniqueOrThrow({ where: { id: result.draftIds[0]! } })
    );
    expect(createdInv.status).toBe("DRAFT");
    expect(createdInv.invoiceNumber).toBeNull();
  });

  it("supports Phase 5 >8 lines, Goods/HSN, per-line discounts, mixed GST rates, LUT Exports in USD, and expiring share links", async () => {
    // 1. 10-line mixed-rate discounted invoice
    const tenLines = Array.from({ length: 10 }, (_, idx) => ({
      itemType: idx % 2 === 0 ? ("SERVICE" as const) : ("GOODS" as const),
      description: `Deliverable module #${idx + 1}`,
      sacOrHsnCode: idx % 2 === 0 ? "998314" : "84713010",
      quantity: 2,
      unitRateRupees: 10000,
      discountRupees: 1000,
      taxRatePct: idx % 2 === 0 ? 18 : 12
    }));

    const multiDraft = await withCompanyRls(companyId, (tx) =>
      saveDraftInvoice(tx, {
        companyId,
        actorUserId: userId,
        input: {
          customerId,
          invoiceDate: "2026-06-01",
          dueDays: 30,
          referenceLabel: "PO / WO no.",
          reverseCharge: false,
          placeOfSupplyCode: "29",
          gstRatePct: 18,
          isExportLut: false,
          currencyCode: "INR",
          exchangeRateInr: 1,
          allowMoreThan8Lines: true,
          lines: tenLines
        }
      })
    );

    expect(multiDraft.hasMixedTaxRates).toBe(true);
    expect(multiDraft.hasLineDiscounts).toBe(true);
    const issuedMulti = await issueDraftInvoice({
      companyId,
      actorUserId: userId,
      invoiceId: multiDraft.id
    });
    expect(issuedMulti.invoiceNumber).toBe("PHS/26-27/001");

    // 2. Expiring public share link (UPI off by default)
    const shared = await withCompanyRls(companyId, (tx) =>
      createInvoiceShareLink(tx, {
        companyId,
        actorUserId: userId,
        invoiceId: issuedMulti.id,
        expiresInDays: 7
      })
    );
    const resolved = await resolveCustomerShareToken(shared.rawToken);
    expect(resolved?.invoice.invoiceNumber).toBe("PHS/26-27/001");
    expect(resolved?.upiUri).toBeNull();

    // 3. Zero-rated LUT Export in USD
    const exportDraft = await withCompanyRls(companyId, (tx) =>
      saveDraftInvoice(tx, {
        companyId,
        actorUserId: userId,
        input: {
          customerId,
          invoiceDate: "2026-06-05",
          dueDays: 15,
          referenceLabel: "PO / WO no.",
          reverseCharge: false,
          placeOfSupplyCode: "96",
          isExportLut: true,
          lutNumber: "AD270426009911Z",
          currencyCode: "USD",
          exchangeRateInr: 84.5,
          gstRatePct: 18,
          allowMoreThan8Lines: false,
          lines: [
            {
              itemType: "SERVICE",
              description: "Global LLM fine-tuning engagement",
              sacOrHsnCode: "998314",
              quantity: 1,
              unitRateRupees: 5000,
              discountRupees: 0
            }
          ]
        }
      })
    );

    expect(exportDraft.taxRegime).toBe("EXPORT_LUT");
    expect(exportDraft.igstPaise).toBe(0n);
    expect(exportDraft.totalPaise).toBe(500000n); // $5,000.00
    expect(exportDraft.totalInrPaise).toBe(42250000n); // ₹4,22,500.00

    // 4. Customer statement ledger check
    const statement = await withCompanyRls(companyId, (tx) =>
      getCustomerStatementLedger(tx, { companyId, customerId })
    );
    expect(statement.entries.length).toBeGreaterThanOrEqual(1);
  });

  it("freezes accepted payment methods + UPI QR on issue and generates IRN & Signed QR that render on the invoice", async () => {
    await withCompanyRls(companyId, (tx) =>
      tx.company.update({
        where: { id: companyId },
        data: { upiId: "billing@okhdfc" }
      })
    );

    const draft = await withCompanyRls(companyId, (tx) =>
      saveDraftInvoice(tx, {
        companyId,
        actorUserId: userId,
        input: {
          customerId,
          invoiceDate: "2026-07-01",
          dueDays: 15,
          referenceLabel: "PO / WO no.",
          reverseCharge: false,
          placeOfSupplyCode: "29",
          isExportLut: false,
          currencyCode: "INR",
          exchangeRateInr: 1,
          gstRatePct: 18,
          allowMoreThan8Lines: false,
          paymentMethods: { qrCode: true, methods: ["UPI", "BANK_TRANSFER", "WISE"] },
          lines: [
            {
              itemType: "SERVICE",
              description: "Platform engineering retainer",
              sacOrHsnCode: "998314",
              quantity: 1,
              unitRateRupees: 100000,
              discountRupees: 0
            }
          ]
        }
      })
    );

    const issued = await issueDraftInvoice({
      companyId,
      actorUserId: userId,
      invoiceId: draft.id
    });

    const withIrn = await generateInvoiceIrnAndQr({
      companyId,
      invoiceId: issued.id,
      actorUserId: userId
    });
    expect(withIrn.irn).toMatch(/^[0-9a-f]{64}$/);
    expect(withIrn.eInvoiceStatus).toBe("GENERATED");
    expect(withIrn.signedQrPayload).toBeTruthy();

    // Idempotent: a second call returns the same IRN
    const again = await generateInvoiceIrnAndQr({
      companyId,
      invoiceId: issued.id,
      actorUserId: userId
    });
    expect(again.irn).toBe(withIrn.irn);

    const model = await withCompanyRls(companyId, (tx) =>
      buildRenderModelFromInvoiceRecord(tx, issued.id, companyId)
    );
    expect(model.eInvoice?.irn).toBe(withIrn.irn);
    expect(model.eInvoice?.qrDataUri).toMatch(/^data:image\/png;base64,/);
    expect(model.acceptedMethodsLine).toBe("UPI  ·  Bank Transfer  ·  Wise");
    expect(model.paymentQrDataUri).toMatch(/^data:image\/png;base64,/);
  });

  it("blocks back-dated issuing and credit notes that exceed the invoice value", async () => {
    const backDated = await withCompanyRls(companyId, (tx) =>
      saveDraftInvoice(tx, {
        companyId,
        actorUserId: userId,
        input: {
          customerId,
          invoiceDate: "2026-05-01",
          dueDays: 15,
          referenceLabel: "PO / WO no.",
          reverseCharge: false,
          placeOfSupplyCode: "29",
          isExportLut: false,
          currencyCode: "INR",
          exchangeRateInr: 1,
          gstRatePct: 18,
          allowMoreThan8Lines: false,
          lines: [
            {
              itemType: "SERVICE",
              description: "Back-dated work",
              sacOrHsnCode: "998314",
              quantity: 1,
              unitRateRupees: 1000,
              discountRupees: 0
            }
          ]
        }
      })
    );
    await expect(
      issueDraftInvoice({ companyId, actorUserId: userId, invoiceId: backDated.id })
    ).rejects.toThrow(/cannot be earlier than the last issued invoice/);

    const parent = await prismaSystem.invoice.findFirstOrThrow({
      where: { companyId, status: "ISSUED" },
      orderBy: { invoiceDate: "desc" }
    });
    await expect(
      createAndIssueCreditOrDebitNote({
        companyId,
        actorUserId: userId,
        input: {
          invoiceId: parent.id,
          noteType: "CREDIT",
          issueDate: "2026-12-01",
          reason: "Over-credit attempt",
          adjustGst: true,
          lines: [
            {
              description: "Excess credit",
              sacOrHsnCode: "998314",
              quantity: 1,
              unitRateRupees: Number(parent.totalPaise) / 100 + 1000
            }
          ]
        }
      })
    ).rejects.toThrow(/cannot exceed the invoice value/);
  });

  it("sends invoice PDF by email (marking status SENT) and generates expiring share + WhatsApp links on the active origin", async () => {
    await withCompanyRls(companyId, async (tx) => {
      await tx.company.update({
        where: { id: companyId },
        data: { upiId: "billing@okhdfc", enablePaymentLink: true }
      });
      await tx.customer.update({
        where: { id: customerId },
        data: { phone: "9820144510", email: "ap@globalclient.in" }
      });
    });

    const draft = await withCompanyRls(companyId, (tx) =>
      saveDraftInvoice(tx, {
        companyId,
        actorUserId: userId,
        input: {
          customerId,
          invoiceDate: "2026-08-01",
          dueDays: 15,
          referenceLabel: "PO / WO no.",
          reverseCharge: false,
          placeOfSupplyCode: "29",
          isExportLut: false,
          currencyCode: "INR",
          exchangeRateInr: 1,
          gstRatePct: 18,
          allowMoreThan8Lines: false,
          lines: [
            {
              itemType: "SERVICE",
              description: "Monthly analytics advisory",
              sacOrHsnCode: "998314",
              quantity: 1,
              unitRateRupees: 25000,
              discountRupees: 0
            }
          ]
        }
      })
    );

    const issued = await issueDraftInvoice({
      companyId,
      actorUserId: userId,
      invoiceId: draft.id
    });
    expect(issued.status).toBe("ISSUED");

    const log = await emailInvoicePdf({
      companyId,
      invoiceId: issued.id,
      recipientEmail: "ap@globalclient.in",
      customMessage: "Thank you for your business.",
      actorUserId: userId
    });
    expect(log.status).toBe("SENT");

    const afterEmail = await prismaSystem.invoice.findUniqueOrThrow({
      where: { id: issued.id }
    });
    expect(afterEmail.status).toBe("SENT");
    expect(afterEmail.sentAt).not.toBeNull();

    const share = await withCompanyRls(companyId, (tx) =>
      createInvoiceShareLink(tx, {
        companyId,
        actorUserId: userId,
        invoiceId: issued.id,
        expiresInDays: 30,
        allowPaymentLink: true,
        baseUrl: "http://localhost:3020"
      })
    );
    expect(share.shareUrl.startsWith("http://localhost:3020/share/")).toBe(true);
    expect(share.whatsappUrl.startsWith("https://wa.me/919820144510?text=")).toBe(true);

    const resolved = await resolveCustomerShareToken(share.rawToken);
    expect(resolved?.upiUri).toContain("upi://pay?pa=billing%40okhdfc");
    expect(resolved?.upiQrDataUri).toMatch(/^data:image\/png;base64,/);
  });
});

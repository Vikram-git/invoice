import { beforeAll, describe, expect, it } from "vitest";
import crypto from "crypto";
import { hash } from "@node-rs/argon2";
import { prismaSystem, withCompanyRls } from "../../src/lib/db";
import {
  buildRenderModelFromInvoiceRecord,
  cancelIssuedInvoice,
  deleteDraftInvoice,
  issueDraftInvoice,
  saveDraftInvoice
} from "../../src/lib/services/invoice-service";
import {
  createAndIssueCreditOrDebitNote,
  getCustomerStatementLedger,
  getMoneyDashboardMetrics,
  recordPaymentOnInvoice
} from "../../src/lib/services/money-service";
import {
  generateGstr1WorkbookBuffer,
  generateInvoiceIrnAndQr
} from "../../src/lib/services/business-service";

process.env.ALLOW_STRUCTURAL_PDF_FALLBACK = "true";

describe("PostgreSQL RLS Isolation, Concurrency Numbering, Snapshot Immutability & Lifecycle", () => {
  const companyAId = crypto.randomUUID();
  const companyBId = crypto.randomUUID();
  let userAId = "";
  let userBId = "";
  let customerAId = "";
  let customerBId = "";

  beforeAll(async () => {
    const pw = await hash("TestPassword123!");
    const userA = await prismaSystem.user.create({
      data: {
        email: `owner-a-${Date.now()}@tenant-a.in`,
        name: "Owner A",
        passwordHash: pw,
        emailVerifiedAt: new Date()
      }
    });
    const userB = await prismaSystem.user.create({
      data: {
        email: `owner-b-${Date.now()}@tenant-b.in`,
        name: "Owner B",
        passwordHash: pw,
        emailVerifiedAt: new Date()
      }
    });
    userAId = userA.id;
    userBId = userB.id;

    await withCompanyRls(companyAId, async (tx) => {
      await tx.company.create({
        data: {
          id: companyAId,
          slug: `tenant-a-${Date.now()}`,
          legalName: "Alpha Analytics Pvt Ltd",
          addressLine1: "100 Nariman Point",
          addressLine2: "Mumbai 400021",
          stateName: "Maharashtra",
          stateCode: "27",
          isGstRegistered: true,
          gstin: "27AAAAA0000A1Z5",
          pan: "AAAAA0000A",
          email: "billing@tenant-a.in",
          signingForText: "For Alpha Analytics Pvt Ltd",
          bankAccountName: "Alpha Analytics Pvt Ltd",
          bankName: "HDFC Bank",
          bankAccountNumber: "50200011112222",
          bankIfsc: "HDFC0000001",
          bankBranch: "Nariman Point",
          invoicePrefix: "ALP",
          defaultGstRateBps: 1800,
          defaultDueDays: 15
        }
      });
      await tx.numberSeries.create({
        data: {
          companyId: companyAId,
          docType: "INVOICE",
          financialYear: "25-26",
          prefix: "ALP",
          startingNumber: 10,
          nextNumber: 10
        }
      });
      const cA = await tx.customer.create({
        data: {
          companyId: companyAId,
          legalName: "Alpha Client Ltd",
          addressLine1: "BKC, Mumbai",
          stateName: "Maharashtra",
          stateCode: "27",
          defaultPlaceOfSupplyState: "Maharashtra",
          defaultPlaceOfSupplyCode: "27",
          gstin: "27BBBBB1111B1Z6"
        }
      });
      customerAId = cA.id;
    });

    await withCompanyRls(companyBId, async (tx) => {
      await tx.company.create({
        data: {
          id: companyBId,
          slug: `tenant-b-${Date.now()}`,
          legalName: "Beta Systems LLP",
          addressLine1: "Indiranagar",
          addressLine2: "Bengaluru 560038",
          stateName: "Karnataka",
          stateCode: "29",
          isGstRegistered: true,
          gstin: "29CCCCC2222C1Z7",
          pan: "CCCCC2222C",
          email: "billing@tenant-b.in",
          signingForText: "For Beta Systems LLP",
          bankAccountName: "Beta Systems LLP",
          bankName: "ICICI Bank",
          bankAccountNumber: "000205009988",
          bankIfsc: "ICIC0000002",
          bankBranch: "Indiranagar",
          invoicePrefix: "BET",
          defaultGstRateBps: 1800,
          defaultDueDays: 15
        }
      });
      const cB = await tx.customer.create({
        data: {
          companyId: companyBId,
          legalName: "Beta Secret Client",
          addressLine1: "Whitefield, Bengaluru",
          stateName: "Karnataka",
          stateCode: "29",
          defaultPlaceOfSupplyState: "Karnataka",
          defaultPlaceOfSupplyCode: "29"
        }
      });
      customerBId = cB.id;
    });

    await prismaSystem.membership.createMany({
      data: [
        { companyId: companyAId, userId: userAId, role: "OWNER" },
        { companyId: companyBId, userId: userBId, role: "OWNER" }
      ]
    });
  });

  it("enforces PostgreSQL RLS: Company A cannot see or mutate Company B's rows even without WHERE filters", async () => {
    await withCompanyRls(companyAId, async (tx) => {
      // Unfiltered findMany MUST only return Company A's customer due to PostgreSQL FORCE RLS
      const allVisibleCustomers = await tx.customer.findMany();
      expect(allVisibleCustomers.every((c) => c.companyId === companyAId)).toBe(true);
      expect(allVisibleCustomers.some((c) => c.id === customerBId)).toBe(false);

      // Direct lookup by Company B's customer ID returns null
      const tamperedLookup = await tx.customer.findUnique({
        where: { id: customerBId }
      });
      expect(tamperedLookup).toBeNull();

      // Attempting to insert a row claiming Company B's companyId under Company A's RLS context fails WITH CHECK
      await expect(
        tx.serviceItem.create({
          data: {
            companyId: companyBId,
            name: "Cross-tenant injection",
            description: "Should be blocked by PostgreSQL RLS WITH CHECK",
            sacOrHsnCode: "998314",
            defaultRatePaise: 10000n
          }
        })
      ).rejects.toThrow();
    });
  });

  it("allocates strictly sequential unique numbers when two users issue at the exact same moment & rolls over FY", async () => {
    const [draft1, draft2, draftNextFy] = await withCompanyRls(companyAId, async (tx) => {
      const baseInput = {
        customerId: customerAId,
        invoiceDate: "2025-12-22",
        dueDays: 15,
        referenceLabel: "PO / WO no.",
        poNumber: "PO-101",
        poDate: "2025-12-15",
        projectName: "Concurrent Issue Test",
        reverseCharge: false,
        placeOfSupplyCode: "27",
        gstRatePct: 18,
        isExportLut: false,
        lutNumber: null,
        currencyCode: "INR",
        exchangeRateInr: 1,
        allowMoreThan8Lines: false,
        tdsNote: "Please share Form 16A.",
        otherNotes: null,
        lines: [
          {
            itemType: "SERVICE" as const,
            description: "Platform engineering",
            sacOrHsnCode: "998314",
            quantity: 1,
            unitRateRupees: 100000,
            discountRupees: 0
          }
        ]
      };
      const d1 = await saveDraftInvoice(tx, {
        companyId: companyAId,
        actorUserId: userAId,
        input: baseInput
      });
      const d2 = await saveDraftInvoice(tx, {
        companyId: companyAId,
        actorUserId: userAId,
        input: baseInput
      });
      const d3 = await saveDraftInvoice(tx, {
        companyId: companyAId,
        actorUserId: userAId,
        input: { ...baseInput, invoiceDate: "2026-04-02" } // Next FY 26-27!
      });
      return [d1, d2, d3];
    });

    // Issue d1 and d2 concurrently at the exact same moment
    const [issued1, issued2] = await Promise.all([
      issueDraftInvoice({
        companyId: companyAId,
        invoiceId: draft1.id,
        actorUserId: userAId
      }),
      issueDraftInvoice({
        companyId: companyAId,
        invoiceId: draft2.id,
        actorUserId: userAId
      })
    ]);

    const numbers = [issued1.invoiceNumber, issued2.invoiceNumber].sort();
    expect(numbers).toEqual(["ALP/25-26/010", "ALP/25-26/011"]);

    // Issue April 2, 2026 invoice -> automatically rolls over to ALP/26-27/001
    const issuedNextFy = await issueDraftInvoice({
      companyId: companyAId,
      invoiceId: draftNextFy.id,
      actorUserId: userAId
    });
    expect(issuedNextFy.invoiceNumber).toBe("ALP/26-27/001");
  });

  it("freezes snapshots & blocks editing/deleting issued invoices, while supporting payments, TDS, Credit Notes, GSTR-1 & IRN", async () => {
    const draft = await withCompanyRls(companyAId, (tx) =>
      saveDraftInvoice(tx, {
        companyId: companyAId,
        actorUserId: userAId,
        input: {
          customerId: customerAId,
          invoiceDate: "2025-12-23",
          dueDays: 15,
          referenceLabel: "PO / WO no.",
          poNumber: "PO-999",
          poDate: null,
          projectName: "Snapshot & Money Lifecycle",
          reverseCharge: false,
          placeOfSupplyCode: "27",
          gstRatePct: 18,
          isExportLut: false,
          lutNumber: null,
          currencyCode: "INR",
          exchangeRateInr: 1,
          allowMoreThan8Lines: false,
          tdsNote: null,
          otherNotes: null,
          lines: [
            {
              itemType: "SERVICE",
              description: "AI Pilot",
              sacOrHsnCode: "998314",
              quantity: 1,
              unitRateRupees: 200000,
              discountRupees: 0
            }
          ]
        }
      })
    );

    const issued = await issueDraftInvoice({
      companyId: companyAId,
      invoiceId: draft.id,
      actorUserId: userAId
    });
    expect(issued.totalPaise).toBe(23600000n); // ₹2,36,000.00
    expect(issued.originalPdfKey).toBeTruthy();
    expect(issued.duplicatePdfKey).toBeTruthy();

    // Mutate Company A bank & Customer A address AFTER issue
    await withCompanyRls(companyAId, async (tx) => {
      await tx.company.update({
        where: { id: companyAId },
        data: { bankName: "Changed Future Bank", addressLine1: "999 New Tower" }
      });
      await tx.customer.update({
        where: { id: customerAId },
        data: { legalName: "Renamed Future Client Ltd" }
      });

      // Verify rendered model of old issued invoice STILL reflects frozen snapshots
      const frozenModel = await buildRenderModelFromInvoiceRecord(
        tx,
        issued.id,
        companyAId
      );
      expect(frozenModel.bank.bankName).toBe("HDFC Bank");
      expect(frozenModel.issuer.addressLine1).toBe("100 Nariman Point");
      expect(frozenModel.customer.legalName).toBe("Alpha Client Ltd");

      // Verify deleting an issued invoice is rejected
      await expect(
        deleteDraftInvoice(tx, {
          companyId: companyAId,
          invoiceId: issued.id,
          actorUserId: userAId
        })
      ).rejects.toThrow();

      // Verify DB-level PostgreSQL trigger blocks direct SQL tampering of totalPaise
      await expect(
        tx.invoice.update({
          where: { id: issued.id },
          data: { totalPaise: 100n }
        })
      ).rejects.toThrow();
    });

    // Record part payment (₹1,00,000 cash + ₹20,000 TDS = ₹1,20,000 settled -> PARTLY_PAID)
    await withCompanyRls(companyAId, async (tx) => {
      const { invoice: afterPart } = await recordPaymentOnInvoice(tx, {
        companyId: companyAId,
        actorUserId: userAId,
        input: {
          invoiceId: issued.id,
          paymentDate: "2025-12-24",
          amountReceivedRupees: 100000,
          tdsDeductedRupees: 20000,
          method: "NEFT",
          referenceNumber: "UTR12345"
        }
      });
      expect(afterPart?.status).toBe("PARTLY_PAID");
      expect(afterPart?.balanceDuePaise).toBe(11600000n); // ₹1,16,000 remaining
    });

    // Issue Credit Note for ₹50,000 + 18% GST = ₹59,000 -> reduces balance to ₹57,000
    const cn = await createAndIssueCreditOrDebitNote({
      companyId: companyAId,
      actorUserId: userAId,
      input: {
        invoiceId: issued.id,
        noteType: "CREDIT",
        issueDate: "2025-12-25",
        reason: "Scope reduction on pilot milestone",
        adjustGst: true,
        lines: [
          {
            description: "Scope credit",
            sacOrHsnCode: "998314",
            quantity: 1,
            unitRateRupees: 50000
          }
        ]
      }
    });
    expect(cn.totalPaise).toBe(5900000n);

    // Record final payment of ₹57,000 -> transitions invoice to PAID (balance 0)
    await withCompanyRls(companyAId, async (tx) => {
      const { invoice: afterFull } = await recordPaymentOnInvoice(tx, {
        companyId: companyAId,
        actorUserId: userAId,
        input: {
          invoiceId: issued.id,
          paymentDate: "2025-12-26",
          amountReceivedRupees: 57000,
          tdsDeductedRupees: 0,
          method: "RTGS",
          referenceNumber: "UTR99999"
        }
      });
      expect(afterFull?.status).toBe("PAID");
      expect(afterFull?.balanceDuePaise).toBe(0n);

      // Verify Dashboard & Customer Statement Ledger
      const dash = await getMoneyDashboardMetrics(tx, companyAId);
      expect(dash.totalReceivedPaise).toBe(15700000n);
      expect(dash.totalTdsPaise).toBe(2000000n);

      const stmt = await getCustomerStatementLedger(tx, {
        companyId: companyAId,
        customerId: customerAId
      });
      expect(stmt.entries.length).toBeGreaterThanOrEqual(4);

      // Verify GSTR-1 & Sales Register Excel workbook generation
      const xlsxBuf = await generateGstr1WorkbookBuffer(tx, {
        companyId: companyAId,
        fromDate: new Date("2025-04-01T00:00:00Z"),
        toDate: new Date("2025-03-31T00:00:00Z")
      });
      expect(xlsxBuf.length).toBeGreaterThan(2000);
    });

    // Phase 5: Generate E-Invoice IRN & Signed QR
    const eInv = await generateInvoiceIrnAndQr({
      companyId: companyAId,
      invoiceId: issued.id,
      actorUserId: userAId
    });
    expect(eInv.eInvoiceStatus).toBe("GENERATED");
    expect(eInv.irn).toHaveLength(64);

    // Cancel an unpaid issued invoice and ensure invoice number is preserved
    const toCancelDraft = await withCompanyRls(companyAId, (tx) =>
      saveDraftInvoice(tx, {
        companyId: companyAId,
        actorUserId: userAId,
        input: {
          customerId: customerAId,
          invoiceDate: "2025-12-27",
          dueDays: null,
          referenceLabel: "Reference",
          poNumber: null,
          poDate: null,
          projectName: "To Cancel",
          reverseCharge: false,
          placeOfSupplyCode: "27",
          gstRatePct: 18,
          isExportLut: false,
          lutNumber: null,
          currencyCode: "INR",
          exchangeRateInr: 1,
          allowMoreThan8Lines: false,
          tdsNote: null,
          otherNotes: null,
          lines: [
            {
              itemType: "SERVICE",
              description: "Cancelled task",
              sacOrHsnCode: "998314",
              quantity: 1,
              unitRateRupees: 10000,
              discountRupees: 0
            }
          ]
        }
      })
    );
    const issuedToCancel = await issueDraftInvoice({
      companyId: companyAId,
      invoiceId: toCancelDraft.id,
      actorUserId: userAId
    });
    const preservedNum = issuedToCancel.invoiceNumber;
    const cancelled = await cancelIssuedInvoice({
      companyId: companyAId,
      invoiceId: issuedToCancel.id,
      reason: "Customer PO revised",
      actorUserId: userAId
    });
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.invoiceNumber).toBe(preservedNum);
  });
});

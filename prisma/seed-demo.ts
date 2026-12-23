import { hash } from "@node-rs/argon2";
import { prismaSystem, withCompanyRls } from "../src/lib/db";
import { DEMO_EMAIL, DEMO_PASSWORD } from "../src/lib/demo";
import {
  createAndIssueSalesDocument,
  createRecurringSchedule
} from "../src/lib/services/automation-service";
import { recordCompanyExpense } from "../src/lib/services/business-service";
import {
  issueDraftInvoice,
  regenerateAndStoreFrozenPdfs,
  saveDraftInvoice
} from "../src/lib/services/invoice-service";
import { recordPaymentOnInvoice } from "../src/lib/services/money-service";

const FALLBACK_COMPANY_ID = "11111111-2222-4333-8444-555555555555";

async function main() {
  const passwordHash = await hash(DEMO_PASSWORD);
  const user = await prismaSystem.user.upsert({
    where: { email: DEMO_EMAIL },
    update: { passwordHash, emailVerifiedAt: new Date() },
    create: {
      email: DEMO_EMAIL,
      name: "Demo User",
      passwordHash,
      emailVerifiedAt: new Date()
    },
    include: { memberships: { where: { isActive: true } } }
  });

  let companyId = user.memberships[0]?.companyId;
  if (!companyId) {
    const seeded = await prismaSystem.company.findUnique({
      where: { id: FALLBACK_COMPANY_ID }
    });
    if (!seeded) {
      throw new Error("No demo workspace found. Run `pnpm db:seed` first.");
    }
    companyId = seeded.id;
    await prismaSystem.membership.upsert({
      where: { companyId_userId: { companyId, userId: user.id } },
      update: { role: "OWNER", isActive: true },
      create: { companyId, userId: user.id, role: "OWNER", isActive: true }
    });
  }

  // Ensure customers, catalogue items, quotes, recurring schedule, expenses, and open receivable exist
  const { primaryCustId, secondCustId, issuedIds } = await withCompanyRls(
    companyId,
    async (tx) => {
      const existingCustomers = await tx.customer.findMany({
        where: { companyId, isArchived: false },
        orderBy: { createdAt: "asc" }
      });

      let cust1 = existingCustomers[0];
      if (!cust1) {
        cust1 = await tx.customer.create({
          data: {
            companyId,
            legalName: "Acme Retail India Pvt Ltd",
            addressLine1: "4th Floor, Peninsula Corporate Park",
            addressLine2: "Lower Parel, Mumbai - 400013",
            stateName: "Maharashtra",
            stateCode: "27",
            defaultPlaceOfSupplyState: "Maharashtra",
            defaultPlaceOfSupplyCode: "27",
            email: "accounts@acmeretail.in",
            phone: "+919820112233",
            contactPerson: "Priya Deshmukh",
            contactEmailOrPhone: "accounts@acmeretail.in",
            defaultDueDays: 15
          }
        });
      } else if (!cust1.phone || !cust1.email) {
        cust1 = await tx.customer.update({
          where: { id: cust1.id },
          data: {
            email: cust1.email || "accounts@acmeretail.in",
            phone: cust1.phone || "+919820112233",
            contactPerson: cust1.contactPerson || "Priya Deshmukh"
          }
        });
      }

      let cust2 = existingCustomers.find((c) => c.stateCode === "29");
      if (!cust2) {
        cust2 = await tx.customer.create({
          data: {
            companyId,
            legalName: "Bengaluru FinTech Labs Pvt Ltd",
            addressLine1: "Tower B, Prestige Tech Park",
            addressLine2: "Outer Ring Road, Marathahalli, Bengaluru - 560103",
            stateName: "Karnataka",
            stateCode: "29",
            defaultPlaceOfSupplyState: "Karnataka",
            defaultPlaceOfSupplyCode: "29",
            email: "ap@bengalurufintech.in",
            phone: "+919845098765",
            contactPerson: "Karthik Rao",
            contactEmailOrPhone: "ap@bengalurufintech.in",
            defaultDueDays: 15
          }
        });
      }

      const itemCount = await tx.serviceItem.count({ where: { companyId } });
      if (itemCount === 0) {
        const catalogue = [
          {
            itemType: "SERVICE" as const,
            name: "AI Strategy & LLM Integration Retainer",
            description:
              "AI Strategy & Enterprise RAG / Agentic Workflow Engineering – Monthly Retainer",
            sacOrHsnCode: "998314",
            defaultQty: 1,
            defaultRatePaise: 18500000n,
            taxRateBps: 1800
          },
          {
            itemType: "SERVICE" as const,
            name: "Cloud Architecture & DevSecOps Audit",
            description:
              "AWS Mumbai (ap-south-1) Security Posture, IAM & Kubernetes Hardening Assessment",
            sacOrHsnCode: "998313",
            defaultQty: 1,
            defaultRatePaise: 9500000n,
            taxRateBps: 1800
          },
          {
            itemType: "SERVICE" as const,
            name: "Custom GST ERP Connector & Webhook Setup",
            description:
              "ERP / Tally / Webhook API Integration & Automated Reconciliation Setup",
            sacOrHsnCode: "998314",
            defaultQty: 1,
            defaultRatePaise: 6000000n,
            taxRateBps: 1800
          },
          {
            itemType: "GOODS" as const,
            name: "Edge Telemetry Gateway Appliance",
            description:
              "Pre-configured Industrial IoT / Edge Gateway Unit (HSN 8517)",
            sacOrHsnCode: "851762",
            unit: "NOS",
            defaultQty: 2,
            defaultRatePaise: 4250000n,
            taxRateBps: 1800
          }
        ];
        for (const it of catalogue) {
          await tx.serviceItem.create({ data: { companyId, ...it } });
        }
      }

      const recRows = await tx.recurringInvoiceSchedule.findMany({ where: { companyId } });
      for (const r of recRows) {
        if (JSON.stringify(r.linesTemplate).includes("rateRupees")) {
          await tx.recurringInvoiceSchedule.delete({ where: { id: r.id } });
        }
      }
      const recCount = await tx.recurringInvoiceSchedule.count({ where: { companyId } });
      if (recCount === 0) {
        await createRecurringSchedule(tx, {
          companyId,
          actorUserId: user.id,
          input: {
            customerId: cust1.id,
            name: "Monthly AI Platform Engineering Retainer",
            frequency: "MONTHLY",
            nextRunDate: "2027-01-01",
            endDate: null,
            dueDays: 15,
            projectName: "Enterprise GenAI Copilot",
            poNumber: "PO-ACME-2026-88",
            gstRatePct: 18,
            lines: [
              {
                itemType: "SERVICE",
                description:
                  "AI Strategy & Enterprise RAG / Agentic Workflow Engineering – Monthly Retainer",
                sacOrHsnCode: "998314",
                quantity: 1,
                unitRateRupees: 185000,
                discountRupees: 0,
                taxRatePct: 18
              }
            ]
          }
        });
      }

      const expCount = await tx.expense.count({ where: { companyId } });
      if (expCount === 0) {
        await recordCompanyExpense(tx, {
          companyId,
          actorUserId: user.id,
          input: {
            expenseDate: "2026-12-10",
            vendorName: "Amazon Internet Services Pvt Ltd",
            vendorGstin: null,
            category: "Cloud & Hosting",
            description: "AWS ap-south-1 Production Compute, RDS & S3 Storage (Dec 2026)",
            sacOrHsnCode: "998315",
            taxableAmountRupees: 48000,
            gstRatePct: 18,
            itcEligible: true,
            paymentMethod: "NEFT",
            referenceNumber: "AWS-IN-2026-12904"
          }
        });
        await recordCompanyExpense(tx, {
          companyId,
          actorUserId: user.id,
          input: {
            expenseDate: "2026-12-18",
            vendorName: "WeWork India Management Pvt Ltd",
            vendorGstin: null,
            category: "Office & Co-working",
            description: "BKC Mumbai Team Desk Membership (Dec 2026)",
            sacOrHsnCode: "997212",
            taxableAmountRupees: 65000,
            gstRatePct: 18,
            itcEligible: true,
            paymentMethod: "RTGS",
            referenceNumber: "WW-BKC-99412"
          }
        });
      }

      const invoices = await tx.invoice.findMany({
        where: { companyId, status: { not: "DRAFT" } },
        select: { id: true }
      });

      return {
        primaryCustId: cust1.id,
        secondCustId: cust2.id,
        issuedIds: invoices.map((i) => i.id)
      };
    }
  );

  // Add Quotation & Proforma if empty
  const existingQuotes = await withCompanyRls(companyId, (tx) =>
    tx.salesDocument.count({ where: { companyId } })
  );
  if (existingQuotes === 0) {
    await createAndIssueSalesDocument({
      companyId,
      actorUserId: user.id,
      input: {
        docType: "QUOTATION",
        customerId: secondCustId,
        issueDate: "2026-12-20",
        validUntilDate: "2027-01-20",
        projectName: "FinTech Risk Scoring Engine",
        poNumber: "RFQ-BLR-441",
        placeOfSupplyCode: "29",
        gstRatePct: 18,
        currencyCode: "INR",
        notes: "Includes 30-day post-deployment hypercare & SOC2 documentation.",
        lines: [
          {
            itemType: "SERVICE",
            description: "Real-Time UPI Fraud & Risk Scoring ML Pipeline Setup",
            sacOrHsnCode: "998314",
            quantity: 1,
                unitRateRupees: 240000,
            discountRupees: 0,
            taxRatePct: 18
          },
          {
            itemType: "SERVICE",
            description: "Cloud Architecture & DevSecOps Security Hardening",
            sacOrHsnCode: "998313",
            quantity: 1,
            unitRateRupees: 95000,
            discountRupees: 0,
            taxRatePct: 18
          }
        ]
      }
    });

    await createAndIssueSalesDocument({
      companyId,
      actorUserId: user.id,
      input: {
        docType: "PROFORMA",
        customerId: primaryCustId,
        issueDate: "2026-12-22",
        validUntilDate: "2027-01-06",
        projectName: "Q4 Omnichannel Analytics Phase 2",
        poNumber: "PO-ACME-2026-94",
        placeOfSupplyCode: "27",
        gstRatePct: 18,
        currencyCode: "INR",
        notes: "50% mobilization advance against Proforma Invoice.",
        lines: [
          {
            itemType: "SERVICE",
            description: "Omnichannel Inventory Forecasting Dashboard – Phase 2",
            sacOrHsnCode: "998314",
            quantity: 1,
            unitRateRupees: 150000,
            discountRupees: 0,
            taxRatePct: 18
          }
        ]
      }
    });
  }

  // Ensure an open part-paid invoice + a ready-to-issue draft exist so Dashboard & Ageing show live balances
  let openInvoice = await withCompanyRls(companyId, (tx) =>
    tx.invoice.findFirst({
      where: { companyId, status: { notIn: ["DRAFT", "CANCELLED"] }, balanceDuePaise: { gt: 0n } },
      include: { payments: true }
    })
  );
  if (!openInvoice) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const draftForIssue = await withCompanyRls(companyId, (tx) =>
      saveDraftInvoice(tx, {
        companyId,
        actorUserId: user.id,
        input: {
          customerId: secondCustId,
          invoiceDate: todayIso,
          dueDays: 15,
          referenceLabel: "PO / WO no.",
          projectName: "FinTech Risk Scoring Phase 1",
          poNumber: "PO-BLR-2026-512",
          placeOfSupplyCode: "29",
          gstRatePct: 18,
          reverseCharge: false,
          isExportLut: false,
          currencyCode: "INR",
          exchangeRateInr: 1,
          allowMoreThan8Lines: false,
          lines: [
            {
              itemType: "SERVICE",
              description: "AI Strategy & LLM Integration Retainer – Milestone 1",
              sacOrHsnCode: "998314",
              quantity: 1,
              unitRateRupees: 185000,
              discountRupees: 0,
              taxRatePct: 18
            },
            {
              itemType: "SERVICE",
              description: "Cloud Architecture & DevSecOps Audit",
              sacOrHsnCode: "998313",
              quantity: 1,
              unitRateRupees: 95000,
              discountRupees: 0,
              taxRatePct: 18
            }
          ]
        }
      })
    );
    const issued = await issueDraftInvoice({
      companyId,
      invoiceId: draftForIssue.id,
      actorUserId: user.id
    });
    issuedIds.push(issued.id);
    openInvoice = await withCompanyRls(companyId, (tx) =>
      tx.invoice.findFirst({
        where: { id: issued.id, companyId },
        include: { payments: true }
      })
    );
  }

  if (openInvoice && openInvoice.payments.length === 0 && openInvoice.balanceDuePaise > 17000000n) {
    const todayIso = new Date().toISOString().slice(0, 10);
    await withCompanyRls(companyId, (tx) =>
      recordPaymentOnInvoice(tx, {
        companyId,
        actorUserId: user.id,
        input: {
          invoiceId: openInvoice.id,
          paymentDate: todayIso,
          amountReceivedRupees: 150000,
          tdsDeductedRupees: 15000,
          method: "NEFT",
          referenceNumber: "HDFCN52026122399812",
          notes: "50% mobilization tranche received (10% TDS u/s 194J)"
        }
      })
    );
  }

  const draftCount = await withCompanyRls(companyId, (tx) =>
    tx.invoice.count({ where: { companyId, status: "DRAFT" } })
  );
  if (draftCount === 0) {
    const todayIso = new Date().toISOString().slice(0, 10);
    await withCompanyRls(companyId, (tx) =>
      saveDraftInvoice(tx, {
        companyId,
        actorUserId: user.id,
        input: {
          customerId: primaryCustId,
          invoiceDate: todayIso,
          dueDays: 15,
          referenceLabel: "PO / WO no.",
          projectName: "January 2027 Support Sprint",
          poNumber: "PO-ACME-2027-01",
          placeOfSupplyCode: "27",
          gstRatePct: 18,
          reverseCharge: false,
          isExportLut: false,
          currencyCode: "INR",
          exchangeRateInr: 1,
          allowMoreThan8Lines: false,
          lines: [
            {
              itemType: "SERVICE",
              description: "Custom GST ERP Connector & Webhook Setup",
              sacOrHsnCode: "998314",
              quantity: 1,
              unitRateRupees: 60000,
              discountRupees: 0,
              taxRatePct: 18
            }
          ]
        }
      })
    );
  }

  // Regenerate crisp Chromium PDFs for all issued demo invoices
  for (const invId of issuedIds) {
    await regenerateAndStoreFrozenPdfs(companyId, invId);
  }

  process.stdout.write(
    `Demo workspace populated (${issuedIds.length} issued invoices rendered to Chromium PDF): ${DEMO_EMAIL}\n`
  );
  await prismaSystem.$disconnect();
  process.exit(0);
}

main().catch((err) => {
  process.stderr.write(
    `Demo seed failed: ${err instanceof Error ? err.stack || err.message : String(err)}\n`
  );
  process.exit(1);
});

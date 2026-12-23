import path from "path";
import fs from "fs";
import { hash } from "@node-rs/argon2";
import { prismaSystem, withCompanyRls } from "../src/lib/db";
import { putPrivateObject } from "../src/lib/storage";
import { parseXlsxWorkbook } from "../src/lib/xlsx-reader";

function cellString(
  sheet: Map<string, { value: string; formula?: string }>,
  addr: string
): string {
  return (sheet.get(addr)?.value || "").trim();
}

function cellNumber(
  sheet: Map<string, { value: string; formula?: string }>,
  addr: string
): number | null {
  const raw = cellString(sheet, addr);
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

const UNION_TERRITORY_CODES = new Set(["01", "04", "07", "26", "31", "34", "35", "38"]);

export async function runWorkbookSeed(): Promise<void> {
  const workbookPath = path.resolve(
    process.cwd(),
    process.env.WORKBOOK_SEED_PATH || "./reference/ExlAthena-Invoice-Template.xlsx"
  );

  if (!fs.existsSync(workbookPath)) {
    throw new Error(`Reference workbook not found at ${workbookPath}`);
  }

  const parsed = parseXlsxWorkbook(workbookPath);
  const listsSheet = parsed.sheets.get("Lists");
  const detailsSheet = parsed.sheets.get("Enter details");

  if (!listsSheet || !detailsSheet) {
    throw new Error("Expected sheets 'Lists' and 'Enter details' in reference workbook");
  }

  // 1. Seed 36 GST States/UTs from Lists!D2:E37 + Export pseudo-states
  const stateMap = new Map<string, string>();
  for (let row = 2; row <= 37; row++) {
    const name = cellString(listsSheet, `D${row}`);
    const rawCode = cellString(listsSheet, `E${row}`);
    if (!name || !rawCode) continue;
    const code = rawCode.padStart(2, "0");
    stateMap.set(name, code);
    await prismaSystem.gstState.upsert({
      where: { code },
      update: {
        name,
        isUnionTerritory: UNION_TERRITORY_CODES.has(code),
        isExportPseudo: false
      },
      create: {
        code,
        name,
        isUnionTerritory: UNION_TERRITORY_CODES.has(code),
        isExportPseudo: false
      }
    });
  }

  for (const extra of [
    { code: "96", name: "Foreign Country", isUnionTerritory: false, isExportPseudo: true },
    { code: "97", name: "Other Territory", isUnionTerritory: true, isExportPseudo: true }
  ]) {
    await prismaSystem.gstState.upsert({
      where: { code: extra.code },
      update: extra,
      create: extra
    });
  }

  // 2. Seed SAC codes from Lists!G2:I7 + HSN codes for Phase 5 Goods
  for (let row = 2; row <= 7; row++) {
    const code = cellString(listsSheet, `G${row}`);
    const description = cellString(listsSheet, `H${row}`);
    const useFor = cellString(listsSheet, `I${row}`);
    if (!code || !description) continue;
    await prismaSystem.sacCode.upsert({
      where: { code },
      update: {
        itemType: "SERVICE",
        description,
        useFor: useFor || null,
        defaultGstRateBps: 1800
      },
      create: {
        code,
        itemType: "SERVICE",
        description,
        useFor: useFor || null,
        defaultGstRateBps: 1800
      }
    });
  }

  for (const hsn of [
    {
      code: "84713010",
      description: "Portable automatic data processing machines (laptops/edge devices)",
      useFor: "Hardware / IoT edge compute appliances supplied with engagements",
      defaultGstRateBps: 1800
    },
    {
      code: "85238020",
      description: "Information technology software on physical media",
      useFor: "Packaged software appliances",
      defaultGstRateBps: 1800
    }
  ]) {
    await prismaSystem.sacCode.upsert({
      where: { code: hsn.code },
      update: { itemType: "GOODS", ...hsn },
      create: { itemType: "GOODS", ...hsn }
    });
  }

  // 3. Extract ExlAthena profile dynamically from 'Enter details' (no bank numbers hardcoded)
  const legalName = cellString(detailsSheet, "B6");
  const addressLine1 = cellString(detailsSheet, "B7");
  const addressLine2 = cellString(detailsSheet, "B8");
  const stateName = cellString(detailsSheet, "B9");
  const stateCode = stateMap.get(stateName) || "27";
  const isGstRegistered = cellString(detailsSheet, "B11").toLowerCase() === "yes";
  const gstin = cellString(detailsSheet, "B12") || null;
  const pan = cellString(detailsSheet, "B13");
  const cin = cellString(detailsSheet, "B14") || null;
  const udyamNumber = cellString(detailsSheet, "B15") || null;
  const email = cellString(detailsSheet, "B16");
  const website = cellString(detailsSheet, "B17") || null;
  const phone = cellString(detailsSheet, "B18") || null;
  const signingForText = cellString(detailsSheet, "B19") || `For ${legalName}`;
  const signatoryName = cellString(detailsSheet, "B20") || null;
  const signatoryDesignation = cellString(detailsSheet, "B21") || null;

  const bankAccountName = cellString(detailsSheet, "B24");
  const bankName = cellString(detailsSheet, "B25");
  const bankAccountNumber = cellString(detailsSheet, "B26");
  const bankIfsc = cellString(detailsSheet, "B27");
  const bankBranch = cellString(detailsSheet, "B28");

  const sampleInvNo = cellString(detailsSheet, "B31"); // EXA/26-27/002
  const invParts = sampleInvNo.split("/");
  const invoicePrefix = invParts[0] || "EXA";
  const seedFy = invParts[1] || "26-27";
  const seedSeq = Number(invParts[2] || "1") || 1;
  const defaultDueDays = cellNumber(detailsSheet, "B33") ?? 15;
  const defaultReferenceLabel = cellString(detailsSheet, "B35") || "PO / WO no.";
  const defaultGstRate = cellNumber(detailsSheet, "B77") ?? 0.18;
  const defaultGstRateBps = Math.round(defaultGstRate * 10000);
  const defaultTdsNote =
    cellString(detailsSheet, "B79") ||
    "If TDS is deducted, please share Form 16A against our PAN.";

  const adminEmail = (process.env.SEED_ADMIN_EMAIL || email).toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "ExlAthena@2026!Secure";
  const passwordHash = await hash(adminPassword);

  const ownerUser = await prismaSystem.user.upsert({
    where: { email: adminEmail },
    update: {
      name: signatoryName || "ExlAthena Founder",
      emailVerifiedAt: new Date()
    },
    create: {
      email: adminEmail,
      name: signatoryName || "ExlAthena Founder",
      passwordHash,
      emailVerifiedAt: new Date()
    }
  });

  const exlCompanyId = "11111111-2222-4333-8444-555555555555";

  // Extract original embedded PNG (xl/media/image1.png: 1146 x 240 RGBA transparent)
  const logoBuffer = parsed.media.get("xl/media/image1.png");
  let logoStorageKey: string | null = null;
  if (logoBuffer && logoBuffer.length > 0) {
    logoStorageKey = await putPrivateObject({
      key: `companies/${exlCompanyId}/branding/exlathena-logo.png`,
      body: logoBuffer,
      contentType: "image/png"
    });
  }

  await withCompanyRls(exlCompanyId, async (tx) => {
    await tx.company.upsert({
      where: { id: exlCompanyId },
      update: {
        legalName,
        addressLine1,
        addressLine2,
        stateName,
        stateCode,
        isGstRegistered,
        gstin,
        pan,
        cin,
        udyamNumber,
        email,
        website,
        phone,
        signingForText,
        signatoryName,
        signatoryDesignation,
        ...(logoStorageKey ? { logoStorageKey } : {}),
        bankAccountName,
        bankName,
        bankAccountNumber,
        bankIfsc,
        bankBranch,
        invoicePrefix,
        defaultGstRateBps,
        defaultDueDays,
        defaultReferenceLabel,
        defaultTdsNote,
        eInvoiceNoticeAckAt: new Date(),
        onboardingCompletedAt: new Date()
      },
      create: {
        id: exlCompanyId,
        slug: "exlathena",
        legalName,
        addressLine1,
        addressLine2,
        stateName,
        stateCode,
        isGstRegistered,
        gstin,
        pan,
        cin,
        udyamNumber,
        email,
        website,
        phone,
        signingForText,
        signatoryName,
        signatoryDesignation,
        logoStorageKey,
        bankAccountName,
        bankName,
        bankAccountNumber,
        bankIfsc,
        bankBranch,
        invoicePrefix,
        defaultGstRateBps,
        defaultDueDays,
        defaultReferenceLabel,
        defaultTdsNote,
        eInvoiceNoticeAckAt: new Date(),
        onboardingCompletedAt: new Date()
      }
    });

    const seriesDefaults: Array<{
      docType: "INVOICE" | "CREDIT_NOTE" | "DEBIT_NOTE" | "QUOTATION" | "PROFORMA";
      prefix: string;
      start: number;
    }> = [
      { docType: "INVOICE", prefix: invoicePrefix, start: seedSeq },
      { docType: "CREDIT_NOTE", prefix: `${invoicePrefix}-CN`, start: 1 },
      { docType: "DEBIT_NOTE", prefix: `${invoicePrefix}-DN`, start: 1 },
      { docType: "QUOTATION", prefix: `${invoicePrefix}-QT`, start: 1 },
      { docType: "PROFORMA", prefix: `${invoicePrefix}-PI`, start: 1 }
    ];

    for (const s of seriesDefaults) {
      await tx.numberSeries.upsert({
        where: {
          companyId_docType_financialYear: {
            companyId: exlCompanyId,
            docType: s.docType,
            financialYear: seedFy
          }
        },
        update: {},
        create: {
          companyId: exlCompanyId,
          docType: s.docType,
          financialYear: seedFy,
          prefix: s.prefix,
          separator: "/",
          paddingDigits: 3,
          startingNumber: s.start,
          nextNumber: s.start
        }
      });
    }

    for (const rule of [
      { label: "3 days before due date", daysOffset: -3 },
      { label: "On due date", daysOffset: 0 },
      { label: "7 days overdue", daysOffset: 7 },
      { label: "15 days overdue", daysOffset: 15 }
    ]) {
      await tx.paymentReminderRule.upsert({
        where: {
          companyId_daysOffset: {
            companyId: exlCompanyId,
            daysOffset: rule.daysOffset
          }
        },
        update: { label: rule.label },
        create: {
          companyId: exlCompanyId,
          label: rule.label,
          daysOffset: rule.daysOffset,
          isEnabled: true
        }
      });
    }

    const now = new Date();
    const yearAhead = new Date(now);
    yearAhead.setFullYear(yearAhead.getFullYear() + 1);
    await tx.companySubscription.upsert({
      where: { companyId: exlCompanyId },
      update: {},
      create: {
        companyId: exlCompanyId,
        plan: "GROWTH",
        status: "ACTIVE",
        billingCycle: "ANNUAL",
        pricePaise: 1199900n,
        seatLimit: 15,
        invoicesPerMonthLimit: 1000,
        currentPeriodStart: now,
        currentPeriodEnd: yearAhead,
        billingHistory: [
          {
            date: now.toISOString(),
            plan: "GROWTH",
            amountPaise: "1199900",
            note: "Founding tenant subscription"
          }
        ]
      }
    });

    const allowSample =
      process.env.NODE_ENV !== "production" && process.env.SEED_SAMPLE_DATA !== "false";

    if (allowSample) {
      const sampleCustId = "22222222-3333-4444-8555-666666666666";
      const custState = cellString(detailsSheet, "B46") || "Maharashtra";
      const custStateCode = stateMap.get(custState) || "27";
      const posState = cellString(detailsSheet, "B52") || custState;
      const posCode = stateMap.get(posState) || custStateCode;

      await tx.customer.upsert({
        where: { id: sampleCustId },
        update: {},
        create: {
          id: sampleCustId,
          companyId: exlCompanyId,
          legalName: cellString(detailsSheet, "B42"),
          addressLine1: cellString(detailsSheet, "B43"),
          addressLine2: cellString(detailsSheet, "B44") || null,
          addressLine3: cellString(detailsSheet, "B45") || null,
          stateName: custState,
          stateCode: custStateCode,
          defaultPlaceOfSupplyState: posState,
          defaultPlaceOfSupplyCode: posCode,
          gstin: cellString(detailsSheet, "B48") || null,
          pan: cellString(detailsSheet, "B49") || null,
          contactPerson: cellString(detailsSheet, "B50") || null,
          contactEmailOrPhone: cellString(detailsSheet, "B51") || null,
          email: cellString(detailsSheet, "B51").includes("@")
            ? cellString(detailsSheet, "B51")
            : null,
          defaultDueDays: 15
        }
      });

      for (let idx = 0; idx < 4; idx++) {
        const rowNum = 57 + idx;
        const desc = cellString(detailsSheet, `B${rowNum}`);
        const sac = cellString(detailsSheet, `C${rowNum}`);
        const qty = cellNumber(detailsSheet, `D${rowNum}`) ?? 1;
        const rateRupees = cellNumber(detailsSheet, `E${rowNum}`) ?? 0;
        if (!desc) continue;

        const itemId = `33333333-4444-4555-8666-77777777770${idx + 1}`;
        await tx.serviceItem.upsert({
          where: { id: itemId },
          update: {},
          create: {
            id: itemId,
            companyId: exlCompanyId,
            itemType: "SERVICE",
            name: desc.split("–")[0]?.trim() || desc.slice(0, 80),
            description: desc,
            sacOrHsnCode: sac || "998314",
            defaultQty: qty,
            defaultRatePaise: BigInt(Math.round(rateRupees * 100)),
            taxRateBps: 1800
          }
        });
      }
    }
  });

  await prismaSystem.membership.upsert({
    where: {
      companyId_userId: {
        companyId: exlCompanyId,
        userId: ownerUser.id
      }
    },
    update: { role: "OWNER", isActive: true },
    create: {
      companyId: exlCompanyId,
      userId: ownerUser.id,
      role: "OWNER",
      isActive: true
    }
  });
}

async function main() {
  await runWorkbookSeed();
  process.stdout.write(
    "Seed completed: 36 GST states, SAC/HSN catalogue, and ExlAthena profile loaded from workbook.\n"
  );
  await prismaSystem.$disconnect();
}

if (require.main === module || process.argv[1]?.endsWith("seed.ts")) {
  main().catch((err) => {
    process.stderr.write(`Seed failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  });
}

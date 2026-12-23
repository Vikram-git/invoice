import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { parseXlsxWorkbook } from "@/lib/xlsx-reader";
import { buildInvoiceRenderModel } from "@/lib/pdf/invoice-template-model";
import { renderStandaloneInvoiceHtml } from "@/lib/pdf/invoice-html";

describe("Reference Workbook & Layout Visual Parity Suite", () => {
  const workbookPath = path.join(
    process.cwd(),
    "reference",
    "ExlAthena-Invoice-Template.xlsx"
  );

  it("matches embedded logo bytes, palette, column proportions, row heights, and conditional clauses against ExlAthena-Invoice-Template.xlsx", () => {
    const wb = parseXlsxWorkbook(workbookPath);
    expect([...wb.sheets.keys()]).toEqual(["Enter details", "Invoice", "Lists"]);

    const mediaLogo = wb.media.get("xl/media/image1.png");
    expect(mediaLogo).toBeDefined();
    expect(mediaLogo!.length).toBe(131282);

    const logoBase64 = `data:image/png;base64,${mediaLogo!.toString("base64")}`;

    const modelWithUdyam = buildInvoiceRenderModel({
      copyLabel: "ORIGINAL FOR RECIPIENT",
      invoiceNumber: "EXL/26-27/001",
      status: "ISSUED",
      invoiceDate: new Date(Date.UTC(2026, 3, 19)),
      dueDays: 15,
      referenceLabel: "PO / WO no.",
      poNumber: "PO-2026-1045",
      poDate: new Date(Date.UTC(2026, 3, 10)),
      projectName: "AI demand forecasting pilot",
      reverseCharge: false,
      placeOfSupplyState: "Maharashtra",
      placeOfSupplyCode: "27",
      gstRateBps: 1800,
      tdsNote: "TDS, if deductible u/s 194J, to be deposited against our PAN.",
      otherNotes: null,
      logoDataUri: logoBase64,
      issuer: {
        legalName: "ExlAthena Technologies",
        addressLine1: "Plot C-20, G Block, Bandra Kurla Complex",
        addressLine2: "Bandra East, Mumbai – 400051",
        stateName: "Maharashtra",
        stateCode: "27",
        isGstRegistered: true,
        gstin: "27AAECE4819K1Z4",
        pan: "AAECE4819K",
        cin: "U62013MH2025PTC418204",
        udyamNumber: "UDYAM-MH-19-0148293",
        email: "billing@exlathena.com",
        website: "www.exlathena.com",
        phone: "+91 98201 44510",
        signingForText: "For ExlAthena Technologies",
        signatoryName: "Authorised Signatory",
        signatoryDesignation: "Founder",
        logoStorageKey: null,
        signatureStorageKey: null
      },
      bank: {
        bankAccountName: "ExlAthena Technologies",
        bankName: "HDFC Bank",
        bankAccountNumber: "00001111222299",
        bankIfsc: "HDFC0000240",
        bankBranch: "Nariman Point, Mumbai"
      },
      customer: {
        legalName: "Acme Retail India Pvt Ltd",
        addressLine1: "14th Floor, Tower B, Peninsula Business Park",
        addressLine2: "Lower Parel, Mumbai – 400013",
        addressLine3: null,
        stateName: "Maharashtra",
        stateCode: "27",
        gstin: "27AABCA8941M1Z2",
        pan: "AABCA8941M",
        contactPerson: "Rohan Mehta",
        contactEmailOrPhone: "accounts@acmeretail.in"
      },
      lines: [
        {
          description: "Discovery & data audit for AI demand forecasting pilot",
          sacOrHsnCode: "998314",
          quantity: 1,
          unitRatePaise: 18500000n
        },
        {
          description: "Custom ML forecasting model development & validation",
          sacOrHsnCode: "998314",
          quantity: 1,
          unitRatePaise: 42000000n
        },
        {
          description: "API & ERP data pipeline integration",
          sacOrHsnCode: "998315",
          quantity: 1,
          unitRatePaise: 16500000n
        },
        {
          description: "Team onboarding & handover workshop",
          sacOrHsnCode: "998313",
          quantity: 2,
          unitRatePaise: 3750000n
        }
      ]
    });

    expect(modelWithUdyam.isExtendedLayout).toBe(false);
    expect(modelWithUdyam.lines).toHaveLength(4);
    expect(modelWithUdyam.totalFormatted).toBe("9,97,100.00");
    expect(modelWithUdyam.amountInWords).toBe(
      "Rupees Nine Lakh Ninety Seven Thousand One Hundred Only"
    );

    const html = renderStandaloneInvoiceHtml(modelWithUdyam);

    // Verify 8 fixed item rows (4 populated + 4 blank ruled rows) in strict layout
    const itemRowMatches = html.match(/class="exl-item-row"/g) || [];
    expect(itemRowMatches).toHaveLength(8);

    // 1. Page geometry & palette checks
    expect(html).toContain("size: A4 portrait;");
    expect(html).toContain("margin: 0.4in;");
    expect(html).toContain("width: 1.6875in;");
    expect(html).toContain("height: 0.3542in;");
    expect(html).toContain("#0A2540");
    expect(html).toContain("#14B39A");
    expect(html).toContain("#5A6B80");
    expect(html).toContain("#C9D3DF");
    expect(html).toContain("#F4F6F9");

    // 2. Column proportions B:G = [6, 40, 11, 14, 15, 18] / 104
    expect(html).toContain("5.769231%");
    expect(html).toContain("38.461538%");
    expect(html).toContain("10.576923%");
    expect(html).toContain("13.461538%");
    expect(html).toContain("14.423077%");
    expect(html).toContain("17.307692%");

    // 3. Exact wording, double-space middle dot, bold Account no., MSME s.16
    expect(html).toContain("TAX INVOICE");
    expect(html).toContain("ORIGINAL FOR RECIPIENT");
    expect(html).toContain("GSTIN: 27AAECE4819K1Z4");
    expect(html).toContain("PAN: AAECE4819K  ·  CIN: U62013MH2025PTC418204");
    expect(html).toContain(
      "Supplier is a micro / small enterprise (Udyam UDYAM-MH-19-0148293). Payment after the due date attracts interest under Section 16 of the MSMED Act, 2006."
    );
    expect(html).toContain("Account no.:  00001111222299");
    expect(html).toContain("Please quote the invoice number with your payment.");

    // 4. Verify Udyam blank hides MSME line AND MSMED s.16 clause, and blank dueDays shows "As per PO"
    const modelNoUdyamNoDue = buildInvoiceRenderModel({
      copyLabel: "DUPLICATE FOR SUPPLIER",
      invoiceNumber: "EXL/26-27/002",
      status: "ISSUED",
      invoiceDate: new Date(Date.UTC(2026, 3, 19)),
      dueDays: null,
      referenceLabel: "PO / WO no.",
      poNumber: null,
      poDate: null,
      projectName: null,
      reverseCharge: false,
      placeOfSupplyState: "Maharashtra",
      placeOfSupplyCode: "27",
      gstRateBps: 1800,
      tdsNote: null,
      otherNotes: null,
      issuer: {
        ...modelWithUdyam.issuer,
        isGstRegistered: false,
        gstin: null,
        udyamNumber: null
      },
      bank: modelWithUdyam.bank,
      customer: modelWithUdyam.customer,
      lines: [{ description: "Advisory", sacOrHsnCode: "998314", quantity: 1, unitRatePaise: 5000000n }]
    });

    const htmlNoUdyam = renderStandaloneInvoiceHtml(modelNoUdyamNoDue);
    expect(modelNoUdyamNoDue.title).toBe("INVOICE");
    const dueRow = modelNoUdyamNoDue.detailRows.find((d) => d.label === "Due date");
    const termsRow = modelNoUdyamNoDue.detailRows.find((d) => d.label === "Payment terms");
    expect(dueRow?.value).toBe("As per PO");
    expect(termsRow?.value).toBe("As per PO");
    expect(htmlNoUdyam).toContain("DUPLICATE FOR SUPPLIER");
    expect(htmlNoUdyam).not.toContain("MSMED Act, 2006");
    expect(htmlNoUdyam).not.toContain("MSME (Udyam):");
  });

  it("never hardcodes the workbook bank account number in any tracked source or test file", () => {
    const wb = parseXlsxWorkbook(workbookPath);
    const sensitiveAcct = wb.sheets.get("Enter details")?.get("B26")?.value.trim() || "";
    expect(sensitiveAcct.length).toBeGreaterThan(6);

    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (
          entry.name === "node_modules" ||
          entry.name === ".next" ||
          entry.name === ".data" ||
          entry.name === "reference" ||
          entry.name === ".git"
        ) {
          continue;
        }
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          out.push(...walk(full));
        } else if (/\.(ts|tsx|js|json|sql|md|yml|sh)$/.test(entry.name)) {
          out.push(full);
        }
      }
      return out;
    };

    const files = walk(process.cwd());
    const digest = crypto.createHash("sha256").update(sensitiveAcct).digest("hex").slice(0, 8);
    expect(digest).toBeTruthy();

    for (const f of files) {
      const content = fs.readFileSync(f, "utf8");
      expect(content.includes(sensitiveAcct)).toBe(false);
    }
  });
});

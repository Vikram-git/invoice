import { describe, expect, it } from "vitest";
import {
  amountPaiseToWords,
  buildMsmedClause,
  computeDueTerms,
  formatDateDdMmYyyy,
  formatIndianMoneyPaise,
  getIndianFinancialYear,
  parseDateInputToUtc
} from "../../src/lib/indian-format";
import { calculateInvoiceTotals } from "../../src/lib/invoice-math";

describe("Acceptance Test & Indian GST Calculation Engine", () => {
  it("passes the mandatory Maharashtra 4-line 18% GST acceptance test verbatim", () => {
    const res = calculateInvoiceTotals({
      isGstRegistered: true,
      companyStateCode: "27", // Maharashtra
      placeOfSupplyCode: "27", // Maharashtra
      gstRateBps: 1800, // 18%
      lines: [
        {
          description: "AI demand forecasting model – design and development (Milestone 1)",
          sacOrHsnCode: "998314",
          quantity: 1,
          unitRatePaise: 45000000n // 4,50,000
        },
        {
          description: "Data integration with customer ERP – ETL pipelines",
          sacOrHsnCode: "998314",
          quantity: 1,
          unitRatePaise: 20000000n // 2,00,000
        },
        {
          description: "Platform support and maintenance – Jan to Mar 2027 (per month)",
          sacOrHsnCode: "998313",
          quantity: 3,
          unitRatePaise: 2500000n // 25,000
        },
        {
          description: "ExlAthena platform subscription – Q4 FY 2026-27 (per month)",
          sacOrHsnCode: "997331",
          quantity: 3,
          unitRatePaise: 4000000n // 40,000
        }
      ]
    });

    expect(res.documentTitle).toBe("TAX INVOICE");
    expect(res.taxRegime).toBe("CGST_SGST");
    expect(res.cgstLabel).toBe("CGST @ 9%");
    expect(res.sgstLabel).toBe("SGST @ 9%");
    expect(formatIndianMoneyPaise(res.taxableValuePaise)).toBe("8,45,000.00");
    expect(formatIndianMoneyPaise(res.cgstPaise)).toBe("76,050.00");
    expect(formatIndianMoneyPaise(res.sgstPaise)).toBe("76,050.00");
    expect(formatIndianMoneyPaise(res.roundOffPaise)).toBe("0.00");
    expect(formatIndianMoneyPaise(res.totalPaise)).toBe("9,97,100.00");
    expect(res.amountInWords).toBe(
      "Rupees Nine Lakh Ninety Seven Thousand One Hundred Only"
    );
  });

  it("calculates inter-state IGST when Place of Supply differs from company state", () => {
    const res = calculateInvoiceTotals({
      isGstRegistered: true,
      companyStateCode: "27", // Maharashtra
      placeOfSupplyCode: "29", // Karnataka
      gstRateBps: 1800,
      lines: [
        {
          description: "Consulting engagement",
          sacOrHsnCode: "998313",
          quantity: 1,
          unitRatePaise: 10000000n // 1,00,000.00
        }
      ]
    });

    expect(res.documentTitle).toBe("TAX INVOICE");
    expect(res.taxRegime).toBe("IGST");
    expect(res.igstLabel).toBe("IGST @ 18%");
    expect(res.cgstPaise).toBe(0n);
    expect(res.sgstPaise).toBe(0n);
    expect(formatIndianMoneyPaise(res.igstPaise)).toBe("18,000.00");
    expect(formatIndianMoneyPaise(res.totalPaise)).toBe("1,18,000.00");
    expect(res.amountInWords).toBe("Rupees One Lakh Eighteen Thousand Only");
  });

  it("handles unregistered company: title INVOICE, zero tax, GST not charged", () => {
    const res = calculateInvoiceTotals({
      isGstRegistered: false,
      companyStateCode: "27",
      placeOfSupplyCode: "27",
      gstRateBps: 1800,
      lines: [
        {
          description: "Advisory pilot",
          sacOrHsnCode: "998313",
          quantity: 2,
          unitRatePaise: 3750000n // 37,500.00
        }
      ]
    });

    expect(res.documentTitle).toBe("INVOICE");
    expect(res.taxRegime).toBe("NONE");
    expect(res.taxTypeDisplay).toBe("GST not charged");
    expect(res.cgstPaise).toBe(0n);
    expect(res.sgstPaise).toBe(0n);
    expect(res.igstPaise).toBe(0n);
    expect(formatIndianMoneyPaise(res.totalPaise)).toBe("75,000.00");
    expect(res.amountInWords).toBe("Rupees Seventy Five Thousand Only");
  });

  it("computes positive and negative round-off to nearest rupee accurately", () => {
    // 1,003.00 * 18% IGST = 180.54 => sum = 1,183.54 => rounds UP to 1,184.00 (+0.46)
    const up = calculateInvoiceTotals({
      isGstRegistered: true,
      companyStateCode: "27",
      placeOfSupplyCode: "07",
      gstRateBps: 1800,
      lines: [
        {
          description: "Usage overage",
          sacOrHsnCode: "998315",
          quantity: 1,
          unitRatePaise: 100300n
        }
      ]
    });
    expect(formatIndianMoneyPaise(up.igstPaise)).toBe("180.54");
    expect(formatIndianMoneyPaise(up.roundOffPaise)).toBe("0.46");
    expect(formatIndianMoneyPaise(up.totalPaise)).toBe("1,184.00");

    // 1,002.00 * 18% IGST = 180.36 => sum = 1,182.36 => rounds DOWN to 1,182.00 (-0.36)
    const down = calculateInvoiceTotals({
      isGstRegistered: true,
      companyStateCode: "27",
      placeOfSupplyCode: "07",
      gstRateBps: 1800,
      lines: [
        {
          description: "Usage overage",
          sacOrHsnCode: "998315",
          quantity: 1,
          unitRatePaise: 100200n
        }
      ]
    });
    expect(formatIndianMoneyPaise(down.igstPaise)).toBe("180.36");
    expect(formatIndianMoneyPaise(down.roundOffPaise)).toBe("-0.36");
    expect(formatIndianMoneyPaise(down.totalPaise)).toBe("1,182.00");
  });

  it("rolls over Indian Financial Year cleanly across March 31 -> April 1", () => {
    expect(getIndianFinancialYear(parseDateInputToUtc("2027-03-31"))).toBe("26-27");
    expect(getIndianFinancialYear(parseDateInputToUtc("2027-04-01"))).toBe("27-28");
    expect(getIndianFinancialYear(parseDateInputToUtc("22-12-2026"))).toBe("26-27");
  });

  it("keeps due date and payment terms synchronized, and omits MSMED when Udyam is blank", () => {
    const invDate = parseDateInputToUtc("2026-12-22");
    const withDays = computeDueTerms(invDate, 15);
    expect(withDays.dueDateDisplay).toBe("06-01-2027");
    expect(withDays.paymentTermsLineBox).toBe("15 days from invoice date");
    expect(withDays.paymentTermsSentence).toBe(
      "Payment due within 15 days of the invoice date."
    );

    const asPerPo = computeDueTerms(invDate, null);
    expect(asPerPo.dueDateDisplay).toBe("As per PO");
    expect(asPerPo.paymentTermsLineBox).toBe("As per PO");
    expect(asPerPo.paymentTermsSentence).toBe("Payment due as per PO.");

    expect(buildMsmedClause("")).toBe("");
    expect(buildMsmedClause("UDYAM-MH-19-0012345")).toBe(
      "Supplier is a micro / small enterprise (Udyam UDYAM-MH-19-0012345). Payment after the due date attracts interest under Section 16 of the MSMED Act, 2006."
    );
    expect(formatDateDdMmYyyy(invDate)).toBe("22-12-2026");
  });

  it("handles Crore/Lakh/Thousand/Hundred and 'and' grammar identically to workbook", () => {
    expect(amountPaiseToWords(0n)).toBe("Rupees Zero Only");
    expect(amountPaiseToWords(99715000n)).toBe(
      "Rupees Nine Lakh Ninety Seven Thousand One Hundred and Fifty Only"
    );
    expect(amountPaiseToWords(12050000000n)).toBe(
      "Rupees Twelve Crore Five Lakh Only"
    );
  });
});

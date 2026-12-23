import { describe, expect, it } from "vitest";
import { calculateInvoiceTotals } from "../../src/lib/invoice-math";
import { customerSchema, isValidGstinChecksum } from "../../src/lib/validation";

describe("GST compliance rules", () => {
  it("excludes tax from the invoice total under reverse charge but still reports it", () => {
    const res = calculateInvoiceTotals({
      isGstRegistered: true,
      companyStateCode: "27",
      placeOfSupplyCode: "29",
      gstRateBps: 1800,
      reverseCharge: true,
      lines: [
        { description: "Legal services", sacOrHsnCode: "998211", quantity: 1, unitRatePaise: 10000000n }
      ]
    });
    expect(res.igstPaise).toBe(1800000n);
    expect(res.totalPaise).toBe(10000000n);
    expect(res.igstLabel).toBe("IGST @ 18% (RCM)");
    expect(res.taxTypeDisplay).toBe("IGST (Reverse charge)");
  });

  it("validates the GSTIN check digit", () => {
    expect(isValidGstinChecksum("27AAPFU0939F1ZV")).toBe(true);
    expect(isValidGstinChecksum("29AAGCB7383J1Z4")).toBe(true);
    expect(isValidGstinChecksum("27AAPFU0939F1ZX")).toBe(false);
  });

  it("rejects a customer GSTIN whose state code or PAN does not match", () => {
    const base = {
      legalName: "Test Customer Pvt Ltd",
      addressLine1: "MG Road",
      stateCode: "27",
      defaultPlaceOfSupplyCode: "27"
    };
    expect(customerSchema.safeParse({ ...base, gstin: "27AAPFU0939F1ZV", pan: "AAPFU0939F" }).success).toBe(true);
    expect(customerSchema.safeParse({ ...base, stateCode: "29", gstin: "27AAPFU0939F1ZV" }).success).toBe(false);
    expect(customerSchema.safeParse({ ...base, gstin: "27AAPFU0939F1ZV", pan: "AAPFU0939G" }).success).toBe(false);
  });
});

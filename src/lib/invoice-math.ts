import Decimal from "decimal.js";
import { amountPaiseToWords } from "./indian-format";

Decimal.set({ precision: 34, rounding: Decimal.ROUND_HALF_UP });

export type ComputedTaxRegime = "NONE" | "CGST_SGST" | "IGST" | "EXPORT_LUT";

export interface CalcLineInput {
  itemType?: "SERVICE" | "GOODS";
  description: string;
  sacOrHsnCode: string;
  unit?: string | null;
  quantity: string | number | Decimal;
  unitRatePaise: bigint | number | string;
  discountPaise?: bigint | number | string;
  taxRateBps?: number; // Optional line override (Phase 5 mixed rates)
}

export interface CalculatedLineResult {
  lineNumber: number;
  itemType: "SERVICE" | "GOODS";
  description: string;
  sacOrHsnCode: string;
  unit: string | null;
  quantity: Decimal;
  unitRatePaise: bigint;
  grossPaise: bigint;
  discountPaise: bigint;
  lineAmountPaise: bigint;
  taxRateBps: number;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
}

export interface HsnTaxBreakupRow {
  sacOrHsnCode: string;
  taxRateBps: number;
  taxableValuePaise: bigint;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  totalTaxPaise: bigint;
}

export interface CalculatedInvoiceTotals {
  documentTitle: "TAX INVOICE" | "INVOICE" | "EXPORT INVOICE";
  taxRegime: ComputedTaxRegime;
  taxTypeDisplay: string;
  hasMixedTaxRates: boolean;
  hasLineDiscounts: boolean;
  lines: CalculatedLineResult[];
  hsnBreakup: HsnTaxBreakupRow[];
  subtotalGrossPaise: bigint;
  discountTotalPaise: bigint;
  taxableValuePaise: bigint;
  cgstLabel: string;
  sgstLabel: string;
  igstLabel: string;
  cgstPaise: bigint;
  sgstPaise: bigint;
  igstPaise: bigint;
  roundOffPaise: bigint;
  totalPaise: bigint;
  totalInrPaise: bigint;
  amountInWords: string;
}

export function determineTaxRegime(params: {
  isGstRegistered: boolean;
  companyStateCode: string;
  placeOfSupplyCode: string;
  isExportLut?: boolean;
}): ComputedTaxRegime {
  if (!params.isGstRegistered) {
    return "NONE";
  }
  if (params.isExportLut || params.placeOfSupplyCode === "96") {
    return "EXPORT_LUT";
  }
  return params.companyStateCode.trim() === params.placeOfSupplyCode.trim()
    ? "CGST_SGST"
    : "IGST";
}

export function formatTaxPercentFromBps(bps: number, isHalfRate: boolean): string {
  const effectivePct = new Decimal(bps).div(isHalfRate ? 200 : 100);
  if (effectivePct.mod(1).isZero()) {
    return `${effectivePct.toFixed(0)}%`;
  }
  return `${effectivePct.toFixed(1)}%`;
}

function roundDecimalRupeesToPaise(rupees: Decimal): bigint {
  // ROUND(rupees, 2) -> integer paise using ROUND_HALF_UP (matches Excel ROUND(x, 2))
  const roundedRupees = rupees.toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  const paiseDec = roundedRupees.mul(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return BigInt(paiseDec.toFixed(0));
}

export function calculateInvoiceTotals(params: {
  isGstRegistered: boolean;
  companyStateCode: string;
  placeOfSupplyCode: string;
  gstRateBps: number; // Invoice-level default rate in bps (1800 = 18%)
  isExportLut?: boolean;
  /** Tax is shown but payable by the recipient (Sec 9(3)/9(4)), so it is excluded from the total. */
  reverseCharge?: boolean;
  currencyCode?: string;
  exchangeRateInr?: string | number | Decimal;
  lines: CalcLineInput[];
}): CalculatedInvoiceTotals {
  const currencyCode = (params.currencyCode || "INR").toUpperCase();
  const exchangeRate = new Decimal(params.exchangeRateInr ?? 1);
  const taxRegime = determineTaxRegime({
    isGstRegistered: params.isGstRegistered,
    companyStateCode: params.companyStateCode,
    placeOfSupplyCode: params.placeOfSupplyCode,
    isExportLut: params.isExportLut
  });

  const nonEmptyLines = params.lines.filter((l) => l.description.trim().length > 0);
  if (nonEmptyLines.length === 0) {
    const emptyTitle =
      taxRegime === "EXPORT_LUT"
        ? "EXPORT INVOICE"
        : params.isGstRegistered
          ? "TAX INVOICE"
          : "INVOICE";
    return {
      documentTitle: emptyTitle,
      taxRegime,
      taxTypeDisplay:
        taxRegime === "NONE"
          ? "GST not charged"
          : taxRegime === "EXPORT_LUT"
            ? "Export under LUT (0% IGST)"
            : taxRegime === "CGST_SGST"
              ? "CGST + SGST"
              : "IGST",
      hasMixedTaxRates: false,
      hasLineDiscounts: false,
      lines: [],
      hsnBreakup: [],
      subtotalGrossPaise: 0n,
      discountTotalPaise: 0n,
      taxableValuePaise: 0n,
      cgstLabel: "",
      sgstLabel: "",
      igstLabel: "",
      cgstPaise: 0n,
      sgstPaise: 0n,
      igstPaise: 0n,
      roundOffPaise: 0n,
      totalPaise: 0n,
      totalInrPaise: 0n,
      amountInWords: amountPaiseToWords(0n, currencyCode)
    };
  }

  const distinctRates = new Set<number>();
  let hasLineDiscounts = false;

  const computedLines: CalculatedLineResult[] = nonEmptyLines.map((line, idx) => {
    const qty = new Decimal(line.quantity);
    const ratePaise = BigInt(line.unitRatePaise);
    const discountPaise = BigInt(line.discountPaise ?? 0);
    if (discountPaise > 0n) hasLineDiscounts = true;

    const rateRupees = new Decimal(ratePaise.toString()).div(100);
    const grossPaise = roundDecimalRupeesToPaise(qty.mul(rateRupees));
    if (discountPaise > grossPaise) {
      throw new Error(`Line ${idx + 1}: discount cannot exceed gross line amount`);
    }
    const lineAmountPaise = grossPaise - discountPaise;

    const lineRateBps =
      taxRegime === "NONE" || taxRegime === "EXPORT_LUT"
        ? 0
        : (line.taxRateBps ?? params.gstRateBps);
    distinctRates.add(lineRateBps);

    const lineAmountRupees = new Decimal(lineAmountPaise.toString()).div(100);
    let lineCgst = 0n;
    let lineSgst = 0n;
    let lineIgst = 0n;

    if (taxRegime === "CGST_SGST" && lineRateBps > 0) {
      const halfRate = new Decimal(lineRateBps).div(20000);
      lineCgst = roundDecimalRupeesToPaise(lineAmountRupees.mul(halfRate));
      lineSgst = roundDecimalRupeesToPaise(lineAmountRupees.mul(halfRate));
    } else if (taxRegime === "IGST" && lineRateBps > 0) {
      const fullRate = new Decimal(lineRateBps).div(10000);
      lineIgst = roundDecimalRupeesToPaise(lineAmountRupees.mul(fullRate));
    }

    return {
      lineNumber: idx + 1,
      itemType: line.itemType ?? "SERVICE",
      description: line.description.trim(),
      sacOrHsnCode: line.sacOrHsnCode.trim(),
      unit: line.unit?.trim() || null,
      quantity: qty,
      unitRatePaise: ratePaise,
      grossPaise,
      discountPaise,
      lineAmountPaise,
      taxRateBps: lineRateBps,
      cgstPaise: lineCgst,
      sgstPaise: lineSgst,
      igstPaise: lineIgst
    };
  });

  const hasMixedTaxRates = distinctRates.size > 1;
  const subtotalGrossPaise = computedLines.reduce((s, l) => s + l.grossPaise, 0n);
  const discountTotalPaise = computedLines.reduce((s, l) => s + l.discountPaise, 0n);
  const taxableValuePaise = computedLines.reduce((s, l) => s + l.lineAmountPaise, 0n);

  let cgstPaise = 0n;
  let sgstPaise = 0n;
  let igstPaise = 0n;
  let cgstLabel = "";
  let sgstLabel = "";
  let igstLabel = "";

  if (taxRegime === "CGST_SGST") {
    if (!hasMixedTaxRates) {
      // Exact workbook formula: ROUND(G34 * rate / 2, 2) on total taxable value
      const singleRateBps = [...distinctRates][0] ?? params.gstRateBps;
      const taxableRupees = new Decimal(taxableValuePaise.toString()).div(100);
      const halfRate = new Decimal(singleRateBps).div(20000);
      cgstPaise = roundDecimalRupeesToPaise(taxableRupees.mul(halfRate));
      sgstPaise = roundDecimalRupeesToPaise(taxableRupees.mul(halfRate));
      const pctText = formatTaxPercentFromBps(singleRateBps, true);
      cgstLabel = `CGST @ ${pctText}`;
      sgstLabel = `SGST @ ${pctText}`;
    } else {
      cgstPaise = computedLines.reduce((s, l) => s + l.cgstPaise, 0n);
      sgstPaise = computedLines.reduce((s, l) => s + l.sgstPaise, 0n);
      cgstLabel = "CGST (as per schedule)";
      sgstLabel = "SGST (as per schedule)";
    }
  } else if (taxRegime === "IGST") {
    if (!hasMixedTaxRates) {
      const singleRateBps = [...distinctRates][0] ?? params.gstRateBps;
      const taxableRupees = new Decimal(taxableValuePaise.toString()).div(100);
      const fullRate = new Decimal(singleRateBps).div(10000);
      igstPaise = roundDecimalRupeesToPaise(taxableRupees.mul(fullRate));
      const pctText = formatTaxPercentFromBps(singleRateBps, false);
      igstLabel = `IGST @ ${pctText}`;
    } else {
      igstPaise = computedLines.reduce((s, l) => s + l.igstPaise, 0n);
      igstLabel = "IGST (as per schedule)";
    }
  }

  // HSN/SAC wise breakup (used on Phase 5 extended invoices & GSTR-1 Table 12)
  const breakupMap = new Map<string, HsnTaxBreakupRow>();
  for (const l of computedLines) {
    const key = `${l.sacOrHsnCode}:${l.taxRateBps}`;
    const prev = breakupMap.get(key);
    if (prev) {
      prev.taxableValuePaise += l.lineAmountPaise;
      prev.cgstPaise += l.cgstPaise;
      prev.sgstPaise += l.sgstPaise;
      prev.igstPaise += l.igstPaise;
      prev.totalTaxPaise += l.cgstPaise + l.sgstPaise + l.igstPaise;
    } else {
      breakupMap.set(key, {
        sacOrHsnCode: l.sacOrHsnCode,
        taxRateBps: l.taxRateBps,
        taxableValuePaise: l.lineAmountPaise,
        cgstPaise: l.cgstPaise,
        sgstPaise: l.sgstPaise,
        igstPaise: l.igstPaise,
        totalTaxPaise: l.cgstPaise + l.sgstPaise + l.igstPaise
      });
    }
  }

  const isReverseCharge =
    Boolean(params.reverseCharge) && (taxRegime === "CGST_SGST" || taxRegime === "IGST");
  if (isReverseCharge) {
    if (cgstLabel) cgstLabel = `${cgstLabel} (RCM)`;
    if (sgstLabel) sgstLabel = `${sgstLabel} (RCM)`;
    if (igstLabel) igstLabel = `${igstLabel} (RCM)`;
  }

  const preRoundPaise = isReverseCharge
    ? taxableValuePaise
    : taxableValuePaise + cgstPaise + sgstPaise + igstPaise;
  const preRoundMajor = new Decimal(preRoundPaise.toString()).div(100);

  // Round to nearest major unit (nearest rupee for INR): ROUND(SUM(G34:G36), 0)
  const roundedMajor = preRoundMajor.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  const totalPaise = BigInt(roundedMajor.mul(100).toFixed(0));
  const roundOffPaise = totalPaise - preRoundPaise;

  const totalInrPaise =
    currencyCode === "INR"
      ? totalPaise
      : roundDecimalRupeesToPaise(
          new Decimal(totalPaise.toString()).div(100).mul(exchangeRate)
        );

  const documentTitle =
    taxRegime === "EXPORT_LUT"
      ? "EXPORT INVOICE"
      : params.isGstRegistered
        ? "TAX INVOICE"
        : "INVOICE";

  const taxTypeDisplay =
    taxRegime === "NONE"
      ? "GST not charged"
      : taxRegime === "EXPORT_LUT"
        ? "Export under LUT (0% IGST)"
        : `${taxRegime === "CGST_SGST" ? "CGST + SGST" : "IGST"}${isReverseCharge ? " (Reverse charge)" : ""}`;

  return {
    documentTitle,
    taxRegime,
    taxTypeDisplay,
    hasMixedTaxRates,
    hasLineDiscounts,
    lines: computedLines,
    hsnBreakup: [...breakupMap.values()],
    subtotalGrossPaise,
    discountTotalPaise,
    taxableValuePaise,
    cgstLabel,
    sgstLabel,
    igstLabel,
    cgstPaise,
    sgstPaise,
    igstPaise,
    roundOffPaise,
    totalPaise,
    totalInrPaise,
    amountInWords: amountPaiseToWords(totalPaise, currencyCode)
  };
}

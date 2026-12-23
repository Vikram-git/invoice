import {
  buildMsmedClause,
  computeDueTerms,
  formatDateDdMmYyyy,
  formatIndianMoneyPaise,
  formatQuantity
} from "../indian-format";
import { calculateInvoiceTotals, formatTaxPercentFromBps } from "../invoice-math";
import { formatAcceptedMethods, type PaymentMethodsConfig } from "../payment-methods";

export type CopyLabel =
  | "ORIGINAL FOR RECIPIENT"
  | "DUPLICATE FOR SUPPLIER"
  | "CUSTOMER COPY";

export interface IssuerSnapshotData {
  legalName: string;
  addressLine1: string;
  addressLine2: string;
  stateName: string;
  stateCode: string;
  isGstRegistered: boolean;
  gstin: string | null;
  pan: string;
  cin: string | null;
  udyamNumber: string | null;
  email: string;
  website: string | null;
  phone: string | null;
  signingForText: string;
  signatoryName: string | null;
  signatoryDesignation: string | null;
  logoStorageKey: string | null;
  signatureStorageKey: string | null;
  lutNumber?: string | null;
}

export interface BankSnapshotData {
  bankAccountName: string;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankBranch: string;
  swiftCode?: string | null;
  upiId?: string | null;
  paymentMethods?: PaymentMethodsConfig | null;
}

export interface CustomerSnapshotData {
  legalName: string;
  addressLine1: string;
  addressLine2: string | null;
  addressLine3: string | null;
  country?: string;
  stateName: string;
  stateCode: string;
  gstin: string | null;
  pan: string | null;
  contactPerson: string | null;
  contactEmailOrPhone: string | null;
}

export interface InvoiceRenderLine {
  lineNumber: number;
  itemType: "SERVICE" | "GOODS";
  description: string;
  sacOrHsnCode: string;
  unit: string | null;
  qtyFormatted: string;
  rateFormatted: string;
  discountFormatted: string | null;
  taxRateFormatted: string;
  amountFormatted: string;
}

export interface InvoiceRenderModel {
  // Header
  title: string; // TAX INVOICE | INVOICE | EXPORT INVOICE | CREDIT NOTE | DEBIT NOTE | QUOTATION | PROFORMA INVOICE
  copyLabel: string;
  logoDataUri: string | null;
  signatureDataUri: string | null;
  isDraftWatermark: boolean;
  isCancelledWatermark: boolean;

  // Mode flags (false => strict 100% single-page ExlAthena workbook layout)
  isExtendedLayout: boolean;
  currencyCode: string;
  currencySymbolLabel: string; // "₹" for INR, "USD", etc.

  // From block (B6:D13)
  issuer: IssuerSnapshotData;
  fromStateLine: string;
  fromGstinLine: string;
  fromPanCinLine: string;
  fromContactLine: string;

  // Invoice details box (E6:G13)
  detailRows: Array<{ label: string; value: string; boldValue?: boolean }>;

  // Bill to block (B15:D22)
  customer: CustomerSnapshotData;
  billToStateLine: string;
  billToGstinLine: string;
  billToPanLine: string;

  // Supply box (E15:G19)
  supplyRows: Array<{ label: string; value: string }>;

  // Items
  codeColumnHeader: "SAC" | "HSN/SAC";
  descriptionColumnHeader: string;
  lines: InvoiceRenderLine[];
  hasLineDiscounts: boolean;
  hasMixedTaxRates: boolean;

  // Words + Totals
  amountInWords: string;
  subtotalLabel: string; // "Taxable value" or "Sub-total"
  taxableFormatted: string;
  discountTotalFormatted: string | null;
  cgstRow: { label: string; value: string } | null;
  sgstRow: { label: string; value: string } | null;
  igstRow: { label: string; value: string } | null;
  roundOffFormatted: string;
  totalLabel: string;
  totalFormatted: string;
  inrEquivalentLine: string | null;

  // Phase 5 HSN/SAC breakup & E-Invoicing
  hsnBreakup: Array<{
    code: string;
    rateLabel: string;
    taxable: string;
    cgst: string;
    sgst: string;
    igst: string;
    totalTax: string;
  }>;
  eInvoice: {
    irn: string;
    ackNo: string;
    ackDateFormatted: string;
    qrDataUri: string | null;
  } | null;

  // Bank + Terms
  bank: BankSnapshotData;
  acceptedMethodsLine: string | null;
  paymentQrDataUri: string | null;
  termsLines: [string, string, string, string, string];

  // Declaration + Signatory + Footer
  declarationText: string;
  signingForText: string;
  signatoryPrimaryLine: string;
  signatorySecondaryLine: string;
  footerLine1: string;
  footerLine2: string;
  footerLine3: string;
}

export function buildInvoiceRenderModel(params: {
  customTitle?: string;
  copyLabel?: string;
  invoiceNumber: string | null;
  status: string;
  invoiceDate: Date;
  dueDays: number | null;
  referenceLabel: string;
  poNumber: string | null;
  poDate: Date | null;
  projectName: string | null;
  reverseCharge: boolean;
  placeOfSupplyState: string;
  placeOfSupplyCode: string;
  gstRateBps: number;
  isExportLut?: boolean;
  lutNumber?: string | null;
  currencyCode?: string;
  exchangeRateInr?: number | string;
  tdsNote: string | null;
  otherNotes: string | null;
  issuer: IssuerSnapshotData;
  bank: BankSnapshotData;
  paymentQrDataUri?: string | null;
  customer: CustomerSnapshotData;
  logoDataUri?: string | null;
  signatureDataUri?: string | null;
  eInvoice?: {
    irn: string;
    ackNo: string;
    ackDate: Date | string;
    qrDataUri?: string | null;
  } | null;
  lines: Array<{
    itemType?: "SERVICE" | "GOODS";
    description: string;
    sacOrHsnCode: string;
    unit?: string | null;
    quantity: string | number;
    unitRatePaise: bigint | number | string;
    discountPaise?: bigint | number | string;
    taxRateBps?: number;
  }>;
}): InvoiceRenderModel {
  const currencyCode = (params.currencyCode || "INR").toUpperCase();
  const symMap: Record<string, string> = {
    INR: "₹",
    USD: "USD",
    EUR: "EUR",
    GBP: "GBP",
    AED: "AED",
    SGD: "SGD"
  };
  const currencySymbolLabel = symMap[currencyCode] || currencyCode;

  const calc = calculateInvoiceTotals({
    isGstRegistered: params.issuer.isGstRegistered,
    companyStateCode: params.issuer.stateCode,
    placeOfSupplyCode: params.placeOfSupplyCode,
    gstRateBps: params.gstRateBps,
    isExportLut: params.isExportLut,
    reverseCharge: params.reverseCharge,
    currencyCode,
    exchangeRateInr: params.exchangeRateInr ?? 1,
    lines: params.lines
  });

  const dueTerms = computeDueTerms(params.invoiceDate, params.dueDays);
  const hasGoods = calc.lines.some((l) => l.itemType === "GOODS");
  const isExtendedLayout =
    calc.lines.length > 8 ||
    calc.hasLineDiscounts ||
    calc.hasMixedTaxRates ||
    hasGoods ||
    currencyCode !== "INR" ||
    Boolean(params.isExportLut) ||
    Boolean(params.eInvoice?.irn);

  const poFormatted = params.poNumber
    ? params.poDate
      ? `${params.poNumber} dated ${formatDateDdMmYyyy(params.poDate)}`
      : params.poNumber
    : "";

  const detailRows: Array<{ label: string; value: string; boldValue?: boolean }> = [
    {
      label: "Invoice no.",
      value: params.invoiceNumber || "DRAFT (Unallocated)",
      boldValue: true
    },
    { label: "Invoice date", value: formatDateDdMmYyyy(params.invoiceDate) },
    { label: "Due date", value: dueTerms.dueDateDisplay },
    { label: params.referenceLabel || "PO / WO no.", value: poFormatted },
    { label: "Payment terms", value: dueTerms.paymentTermsLineBox },
    { label: "Project", value: params.projectName || "" },
    { label: "Reverse charge", value: params.reverseCharge ? "Yes" : "No" }
  ];

  const supplyRows: Array<{ label: string; value: string }> = [
    {
      label: "Place of supply",
      value: `${params.placeOfSupplyState} (${params.placeOfSupplyCode})`
    },
    { label: "Tax type", value: calc.taxTypeDisplay },
    { label: "Contact", value: params.customer.contactPerson || "" },
    { label: "Email / phone", value: params.customer.contactEmailOrPhone || "" }
  ];

  const renderLines: InvoiceRenderLine[] = calc.lines.map((l) => ({
    lineNumber: l.lineNumber,
    itemType: l.itemType,
    description: l.description,
    sacOrHsnCode: l.sacOrHsnCode,
    unit: l.unit,
    qtyFormatted: l.unit
      ? `${formatQuantity(l.quantity)} ${l.unit}`
      : formatQuantity(l.quantity),
    rateFormatted: formatIndianMoneyPaise(l.unitRatePaise, { currencyCode }),
    discountFormatted:
      l.discountPaise > 0n
        ? formatIndianMoneyPaise(l.discountPaise, { currencyCode })
        : null,
    taxRateFormatted: formatTaxPercentFromBps(l.taxRateBps, false),
    amountFormatted: formatIndianMoneyPaise(l.lineAmountPaise, { currencyCode })
  }));

  const msmedClause = buildMsmedClause(params.issuer.udyamNumber);
  const lutClause =
    calc.taxRegime === "EXPORT_LUT"
      ? `Supply meant for export under Bond or Letter of Undertaking (${params.lutNumber || params.issuer.lutNumber || "LUT on file"}) without payment of Integrated Tax.`
      : "";

  const termsLines: [string, string, string, string, string] = [
    dueTerms.paymentTermsSentence,
    msmedClause || lutClause,
    params.tdsNote ?? "",
    params.otherNotes ?? "",
    params.reverseCharge && calc.taxRegime !== "NONE" && calc.taxRegime !== "EXPORT_LUT"
      ? `Tax of ${formatIndianMoneyPaise(calc.cgstPaise + calc.sgstPaise + calc.igstPaise, { currencyCode })} is payable by the recipient under reverse charge (Sec 9(3)/9(4), CGST Act).`
      : "Please quote the invoice number with your payment."
  ];

  const sigName = (params.issuer.signatoryName || "").trim();
  const sigDesig = (params.issuer.signatoryDesignation || "").trim();
  const signatoryPrimaryLine = !sigName
    ? "Authorised Signatory"
    : sigDesig
      ? `${sigName}, ${sigDesig}`
      : sigName;
  const signatorySecondaryLine = !sigName ? "" : "Authorised Signatory";

  const fromPanCinParts = [`PAN: ${params.issuer.pan}`];
  if (params.issuer.cin) {
    fromPanCinParts.push(`CIN: ${params.issuer.cin}`);
  }

  const footer1Parts = [params.issuer.legalName];
  if (params.issuer.cin) footer1Parts.push(`CIN ${params.issuer.cin}`);
  if (params.issuer.isGstRegistered && params.issuer.gstin) {
    footer1Parts.push(`GSTIN ${params.issuer.gstin}`);
  }

  const footer3Parts = [params.issuer.email];
  if (params.issuer.phone) footer3Parts.push(params.issuer.phone);
  if (params.issuer.website) footer3Parts.push(params.issuer.website);

  return {
    title: params.customTitle || calc.documentTitle,
    copyLabel: params.copyLabel || "ORIGINAL FOR RECIPIENT",
    logoDataUri: params.logoDataUri ?? null,
    signatureDataUri: params.signatureDataUri ?? null,
    isDraftWatermark: params.status === "DRAFT",
    isCancelledWatermark: params.status === "CANCELLED",
    isExtendedLayout,
    currencyCode,
    currencySymbolLabel,

    issuer: params.issuer,
    fromStateLine: `State: ${params.issuer.stateName}  ·  Code: ${params.issuer.stateCode}`,
    fromGstinLine:
      params.issuer.isGstRegistered && params.issuer.gstin
        ? `GSTIN: ${params.issuer.gstin}`
        : "GSTIN: Not registered under GST",
    fromPanCinLine: fromPanCinParts.join("  ·  "),
    fromContactLine: params.issuer.phone
      ? `${params.issuer.email}  ·  ${params.issuer.phone}`
      : params.issuer.email,

    detailRows,

    customer: params.customer,
    billToStateLine: `State: ${params.customer.stateName}  ·  Code: ${params.customer.stateCode}`,
    billToGstinLine: params.customer.gstin ? `GSTIN: ${params.customer.gstin}` : "",
    billToPanLine: params.customer.pan ? `PAN: ${params.customer.pan}` : "",

    supplyRows,

    codeColumnHeader: hasGoods ? "HSN/SAC" : "SAC",
    descriptionColumnHeader: hasGoods
      ? "Description of goods / services"
      : "Description of service",
    lines: renderLines,
    hasLineDiscounts: calc.hasLineDiscounts,
    hasMixedTaxRates: calc.hasMixedTaxRates,

    amountInWords: calc.amountInWords,
    subtotalLabel: params.issuer.isGstRegistered ? "Taxable value" : "Sub-total",
    taxableFormatted: formatIndianMoneyPaise(calc.taxableValuePaise, { currencyCode }),
    discountTotalFormatted:
      calc.discountTotalPaise > 0n
        ? formatIndianMoneyPaise(calc.discountTotalPaise, { currencyCode })
        : null,
    cgstRow:
      calc.taxRegime === "CGST_SGST"
        ? {
            label: calc.cgstLabel,
            value: formatIndianMoneyPaise(calc.cgstPaise, { currencyCode })
          }
        : null,
    sgstRow:
      calc.taxRegime === "CGST_SGST"
        ? {
            label: calc.sgstLabel,
            value: formatIndianMoneyPaise(calc.sgstPaise, { currencyCode })
          }
        : null,
    igstRow:
      calc.taxRegime === "IGST"
        ? {
            label: calc.igstLabel,
            value: formatIndianMoneyPaise(calc.igstPaise, { currencyCode })
          }
        : null,
    roundOffFormatted: formatIndianMoneyPaise(calc.roundOffPaise, { currencyCode }),
    totalLabel: `Invoice total (${currencySymbolLabel})`,
    totalFormatted: formatIndianMoneyPaise(calc.totalPaise, { currencyCode }),
    inrEquivalentLine:
      currencyCode !== "INR"
        ? `INR Equivalent @ ₹${params.exchangeRateInr}: ₹${formatIndianMoneyPaise(calc.totalInrPaise)}`
        : null,

    hsnBreakup: calc.hsnBreakup.map((b) => ({
      code: b.sacOrHsnCode,
      rateLabel: formatTaxPercentFromBps(b.taxRateBps, false),
      taxable: formatIndianMoneyPaise(b.taxableValuePaise, { currencyCode }),
      cgst: formatIndianMoneyPaise(b.cgstPaise, { currencyCode }),
      sgst: formatIndianMoneyPaise(b.sgstPaise, { currencyCode }),
      igst: formatIndianMoneyPaise(b.igstPaise, { currencyCode }),
      totalTax: formatIndianMoneyPaise(b.totalTaxPaise, { currencyCode })
    })),

    eInvoice: params.eInvoice
      ? {
          irn: params.eInvoice.irn,
          ackNo: params.eInvoice.ackNo,
          ackDateFormatted: formatDateDdMmYyyy(params.eInvoice.ackDate),
          qrDataUri: params.eInvoice.qrDataUri ?? null
        }
      : null,

    bank: params.bank,
    acceptedMethodsLine: formatAcceptedMethods(params.bank.paymentMethods) || null,
    paymentQrDataUri:
      params.bank.paymentMethods?.qrCode && params.paymentQrDataUri
        ? params.paymentQrDataUri
        : null,
    termsLines,

    declarationText: "Certified that the particulars given above are true and correct.",
    signingForText: params.issuer.signingForText || `For ${params.issuer.legalName}`,
    signatoryPrimaryLine,
    signatorySecondaryLine,
    footerLine1: footer1Parts.join("  ·  "),
    footerLine2: `Registered office: ${params.issuer.addressLine1}, ${params.issuer.addressLine2}, ${params.issuer.stateName}, India`,
    footerLine3: footer3Parts.join("  ·  ")
  };
}

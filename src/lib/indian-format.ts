import Decimal from "decimal.js";

/**
 * Words table matching Lists!B2:B101 in ExlAthena-Invoice-Template.xlsx
 * ("Zero", "One", ..., "Twenty One", ..., "Ninety Nine" — unhyphenated Title Case)
 */
const ZERO_TO_NINETY_NINE: readonly string[] = [
  "Zero",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
  "Twenty",
  "Twenty One",
  "Twenty Two",
  "Twenty Three",
  "Twenty Four",
  "Twenty Five",
  "Twenty Six",
  "Twenty Seven",
  "Twenty Eight",
  "Twenty Nine",
  "Thirty",
  "Thirty One",
  "Thirty Two",
  "Thirty Three",
  "Thirty Four",
  "Thirty Five",
  "Thirty Six",
  "Thirty Seven",
  "Thirty Eight",
  "Thirty Nine",
  "Forty",
  "Forty One",
  "Forty Two",
  "Forty Three",
  "Forty Four",
  "Forty Five",
  "Forty Six",
  "Forty Seven",
  "Forty Eight",
  "Forty Nine",
  "Fifty",
  "Fifty One",
  "Fifty Two",
  "Fifty Three",
  "Fifty Four",
  "Fifty Five",
  "Fifty Six",
  "Fifty Seven",
  "Fifty Eight",
  "Fifty Nine",
  "Sixty",
  "Sixty One",
  "Sixty Two",
  "Sixty Three",
  "Sixty Four",
  "Sixty Five",
  "Sixty Six",
  "Sixty Seven",
  "Sixty Eight",
  "Sixty Nine",
  "Seventy",
  "Seventy One",
  "Seventy Two",
  "Seventy Three",
  "Seventy Four",
  "Seventy Five",
  "Seventy Six",
  "Seventy Seven",
  "Seventy Eight",
  "Seventy Nine",
  "Eighty",
  "Eighty One",
  "Eighty Two",
  "Eighty Three",
  "Eighty Four",
  "Eighty Five",
  "Eighty Six",
  "Eighty Seven",
  "Eighty Eight",
  "Eighty Nine",
  "Ninety",
  "Ninety One",
  "Ninety Two",
  "Ninety Three",
  "Ninety Four",
  "Ninety Five",
  "Ninety Six",
  "Ninety Seven",
  "Ninety Eight",
  "Ninety Nine"
];

function convertIndianPositiveIntToWords(n: bigint, includeAndBeforeLastTwo: boolean): string {
  if (n === 0n) return "Zero";

  const parts: string[] = [];
  const crores = n / 10000000n;
  const remAfterCrore = n % 10000000n;
  const lakhs = remAfterCrore / 100000n;
  const remAfterLakh = remAfterCrore % 100000n;
  const thousands = remAfterLakh / 1000n;
  const remAfterThousand = remAfterLakh % 1000n;
  const hundreds = remAfterThousand / 100n;
  const lastTwo = Number(remAfterThousand % 100n);

  if (crores > 0n) {
    if (crores < 100n) {
      parts.push(`${ZERO_TO_NINETY_NINE[Number(crores)]} Crore`);
    } else {
      parts.push(`${convertIndianPositiveIntToWords(crores, false)} Crore`);
    }
  }
  if (lakhs > 0n) {
    parts.push(`${ZERO_TO_NINETY_NINE[Number(lakhs)]} Lakh`);
  }
  if (thousands > 0n) {
    parts.push(`${ZERO_TO_NINETY_NINE[Number(thousands)]} Thousand`);
  }
  if (hundreds > 0n) {
    parts.push(`${ZERO_TO_NINETY_NINE[Number(hundreds)]} Hundred`);
  }
  if (lastTwo > 0) {
    const prefix = includeAndBeforeLastTwo && n >= 100n ? "and " : "";
    parts.push(`${prefix}${ZERO_TO_NINETY_NINE[lastTwo]}`);
  }

  return parts.join(" ").replace(/\s+/g, " ").trim();
}

const CURRENCY_LABELS: Record<string, { major: string; minor: string }> = {
  INR: { major: "Rupees", minor: "Paise" },
  USD: { major: "US Dollars", minor: "Cents" },
  EUR: { major: "Euros", minor: "Cents" },
  GBP: { major: "Pounds Sterling", minor: "Pence" },
  AED: { major: "UAE Dirhams", minor: "Fils" },
  SGD: { major: "Singapore Dollars", minor: "Cents" }
};

/**
 * Matches Invoice!B35 formula in ExlAthena-Invoice-Template.xlsx verbatim for INR:
 *   0 -> "Rupees Zero Only"
 *   99710000 paise (₹9,97,100) -> "Rupees Nine Lakh Ninety Seven Thousand One Hundred Only"
 *   99715000 paise (₹9,97,150) -> "Rupees Nine Lakh Ninety Seven Thousand One Hundred and Fifty Only"
 */
export function amountPaiseToWords(totalPaise: bigint, currencyCode = "INR"): string {
  const absPaise = totalPaise < 0n ? -totalPaise : totalPaise;
  const majorUnits = absPaise / 100n;
  const minorUnits = Number(absPaise % 100n);
  const labels = CURRENCY_LABELS[currencyCode.toUpperCase()] || {
    major: currencyCode.toUpperCase(),
    minor: "Cents"
  };

  if (majorUnits === 0n && minorUnits === 0) {
    return `${labels.major} Zero Only`;
  }

  const majorWords =
    majorUnits > 0n ? convertIndianPositiveIntToWords(majorUnits, true) : "Zero";

  if (minorUnits === 0) {
    return `${labels.major} ${majorWords} Only`;
  }

  const minorWords = ZERO_TO_NINETY_NINE[minorUnits] || String(minorUnits);
  return `${labels.major} ${majorWords} and ${minorWords} ${labels.minor} Only`;
}

/**
 * Formats integer paise using Indian digit grouping:
 *   84500000n -> "8,45,000.00"
 *   99710000n -> "9,97,100.00"
 *   -30n      -> "-0.30"
 */
export function formatIndianMoneyPaise(
  paise: bigint | number,
  options?: { showCurrencySymbol?: boolean; currencyCode?: string }
): string {
  const val = typeof paise === "number" ? BigInt(Math.round(paise)) : paise;
  const isNeg = val < 0n;
  const abs = isNeg ? -val : val;
  const whole = (abs / 100n).toString();
  const frac = (abs % 100n).toString().padStart(2, "0");

  const code = (options?.currencyCode || "INR").toUpperCase();
  let groupedWhole: string;

  if (code === "INR") {
    if (whole.length <= 3) {
      groupedWhole = whole;
    } else {
      const lastThree = whole.slice(-3);
      const rest = whole.slice(0, -3);
      const restGroups = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
      groupedWhole = `${restGroups},${lastThree}`;
    }
  } else {
    groupedWhole = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  const symMap: Record<string, string> = {
    INR: "₹",
    USD: "$",
    EUR: "€",
    GBP: "£",
    AED: "AED ",
    SGD: "S$"
  };
  const prefix = options?.showCurrencySymbol ? symMap[code] ?? `${code} ` : "";
  return `${isNeg ? "-" : ""}${prefix}${groupedWhole}.${frac}`;
}

export function formatQuantity(qty: Decimal | string | number): string {
  const d = new Decimal(qty);
  if (d.isInteger()) {
    return d.toFixed(0);
  }
  return d.toDecimalPlaces(4).toString();
}

/**
 * Formats a Date (UTC date column or ISO string) as `dd-mm-yyyy`.
 */
export function formatDateDdMmYyyy(date: Date | string | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getUTCDate()).padStart(2, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const yyyy = d.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

export function toIsoDateOnly(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Parses `yyyy-mm-dd` or `dd-mm-yyyy` into a UTC midnight `Date`.
 */
export function parseDateInputToUtc(raw: string): Date {
  const trimmed = raw.trim();
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  }
  const dmyMatch = trimmed.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    return new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Invalid date string: ${raw}`);
  }
  return new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate())
  );
}

/**
 * Computes Indian Financial Year label (`26-27`) for April 1 .. March 31.
 *   2026-04-01 -> "26-27"
 *   2027-03-31 -> "26-27"
 *   2027-04-01 -> "27-28"
 */
export function getIndianFinancialYear(invoiceDate: Date): string {
  const year = invoiceDate.getUTCFullYear();
  const month = invoiceDate.getUTCMonth() + 1; // 1..12
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  const yyStart = String(startYear % 100).padStart(2, "0");
  const yyEnd = String(endYear % 100).padStart(2, "0");
  return `${yyStart}-${yyEnd}`;
}

export function computeDueTerms(invoiceDate: Date, dueDays: number | null | undefined): {
  dueDate: Date | null;
  dueDateDisplay: string;
  paymentTermsLineBox: string;
  paymentTermsSentence: string;
} {
  if (dueDays === null || dueDays === undefined || Number.isNaN(dueDays)) {
    return {
      dueDate: null,
      dueDateDisplay: "As per PO",
      paymentTermsLineBox: "As per PO",
      paymentTermsSentence: "Payment due as per PO."
    };
  }
  const due = new Date(
    Date.UTC(
      invoiceDate.getUTCFullYear(),
      invoiceDate.getUTCMonth(),
      invoiceDate.getUTCDate() + dueDays
    )
  );
  return {
    dueDate: due,
    dueDateDisplay: formatDateDdMmYyyy(due),
    paymentTermsLineBox: `${dueDays} days from invoice date`,
    paymentTermsSentence: `Payment due within ${dueDays} days of the invoice date.`
  };
}

export function buildMsmedClause(udyamNumber: string | null | undefined): string {
  const trimmed = (udyamNumber || "").trim();
  if (!trimmed) return "";
  return `Supplier is a micro / small enterprise (Udyam ${trimmed}). Payment after the due date attracts interest under Section 16 of the MSMED Act, 2006.`;
}

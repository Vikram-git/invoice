import { z } from "zod";

/**
 * Payment methods a business accepts for an invoice. Stored as JSON on both
 * Company (default) and Invoice (per-invoice, frozen into bankSnapshot on issue).
 */
export const PAYMENT_METHOD_KEYS = [
  "CARDS",
  "UPI",
  "BANK_TRANSFER",
  "CRYPTO",
  "CASH",
  "PAYPAL",
  "WISE",
  "OTHER"
] as const;

export type PaymentMethodKey = (typeof PAYMENT_METHOD_KEYS)[number];

export const PAYMENT_METHOD_LABELS: Record<PaymentMethodKey, string> = {
  CARDS: "Debit/Credit Cards",
  UPI: "UPI",
  BANK_TRANSFER: "Bank Transfer",
  CRYPTO: "Crypto",
  CASH: "Cash",
  PAYPAL: "PayPal",
  WISE: "Wise",
  OTHER: "Other"
};

export const paymentMethodsSchema = z.object({
  qrCode: z.boolean().default(false),
  methods: z.array(z.enum(PAYMENT_METHOD_KEYS)).max(PAYMENT_METHOD_KEYS.length).default([]),
  otherNote: z.string().trim().max(120).optional().nullable()
});

export interface PaymentMethodsConfig {
  qrCode: boolean;
  methods: PaymentMethodKey[];
  otherNote?: string | null;
}

export const DEFAULT_PAYMENT_METHODS: PaymentMethodsConfig = {
  qrCode: false,
  methods: [],
  otherNote: null
};

/** Defensive parse for JSON read back from the database. */
export function normalizePaymentMethods(raw: unknown): PaymentMethodsConfig {
  const parsed = paymentMethodsSchema.safeParse(raw);
  if (!parsed.success) return { ...DEFAULT_PAYMENT_METHODS };
  const seen = new Set<PaymentMethodKey>();
  const methods = parsed.data.methods.filter((m) => {
    if (seen.has(m)) return false;
    seen.add(m);
    return true;
  });
  return {
    qrCode: parsed.data.qrCode,
    methods,
    otherNote: parsed.data.otherNote?.trim() || null
  };
}

/** Human-readable list for the printed invoice, e.g. "UPI · Bank Transfer · Wise". */
export function formatAcceptedMethods(cfg: PaymentMethodsConfig | null | undefined): string {
  if (!cfg) return "";
  return PAYMENT_METHOD_KEYS.filter((k) => cfg.methods.includes(k))
    .map((k) =>
      k === "OTHER" && cfg.otherNote ? `Other (${cfg.otherNote})` : PAYMENT_METHOD_LABELS[k]
    )
    .join("  ·  ");
}

/** NPCI UPI deep link used for the payment QR code. */
export function buildUpiUri(params: {
  vpa: string;
  payeeName: string;
  amountRupees?: number;
  note?: string;
}): string {
  const q = new URLSearchParams();
  q.set("pa", params.vpa);
  q.set("pn", params.payeeName);
  if (params.amountRupees && params.amountRupees > 0) {
    q.set("am", params.amountRupees.toFixed(2));
  }
  q.set("cu", "INR");
  if (params.note) q.set("tn", params.note);
  return `upi://pay?${q.toString()}`;
}

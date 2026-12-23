import { z } from "zod";
import { paymentMethodsSchema } from "./payment-methods";

export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
export const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const INVOICE_NUMBER_REGEX = /^[A-Za-z0-9/-]{1,16}$/;
export const SAC_HSN_REGEX = /^[0-9]{4,8}$/;

const GSTIN_CHARSET = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** GSTN check digit (15th character), computed with the official base-36 algorithm. */
export function isValidGstinChecksum(gstin: string): boolean {
  const value = gstin.toUpperCase();
  if (!GSTIN_REGEX.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const code = GSTIN_CHARSET.indexOf(value[i]!);
    const product = code * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(product / 36) + (product % 36);
  }
  const check = GSTIN_CHARSET[(36 - (sum % 36)) % 36];
  return check === value[14];
}

export const signUpSchema = z.object({
  name: z.string().trim().min(2, "Name is required").max(150),
  email: z.string().trim().email("Enter a valid email address").max(255),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .max(128)
    .regex(/[A-Z]/, "Include at least one uppercase letter")
    .regex(/[a-z]/, "Include at least one lowercase letter")
    .regex(/[0-9]/, "Include at least one digit")
});

export const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1),
  totpCode: z.string().trim().optional(),
  companyId: z.string().uuid().optional()
});

export const companyOnboardingSchema = z
  .object({
    legalName: z.string().trim().min(2).max(200),
    addressLine1: z.string().trim().min(2).max(200),
    addressLine2: z.string().trim().min(2).max(200),
    stateCode: z.string().trim().regex(/^[0-9]{2}$/, "Select a valid Indian state"),
    isGstRegistered: z.boolean(),
    gstin: z.string().trim().toUpperCase().optional().nullable(),
    pan: z.string().trim().toUpperCase().regex(PAN_REGEX, "Enter a valid 10-character PAN"),
    cin: z.string().trim().toUpperCase().max(21).optional().nullable(),
    udyamNumber: z.string().trim().toUpperCase().max(30).optional().nullable(),
    email: z.string().trim().email().max(255),
    website: z.string().trim().max(255).optional().nullable(),
    phone: z.string().trim().max(40).optional().nullable(),
    signingForText: z.string().trim().min(2).max(220),
    signatoryName: z.string().trim().max(150).optional().nullable(),
    signatoryDesignation: z.string().trim().max(150).optional().nullable(),
    bankAccountName: z.string().trim().min(2).max(200),
    bankName: z.string().trim().min(2).max(150),
    bankAccountNumber: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9]{6,34}$/, "Enter a valid bank account number"),
    bankIfsc: z.string().trim().toUpperCase().regex(IFSC_REGEX, "Enter a valid 11-character IFSC"),
    bankBranch: z.string().trim().min(2).max(200),
    swiftCode: z.string().trim().toUpperCase().max(20).optional().nullable(),
    upiId: z.string().trim().max(100).optional().nullable(),
    enablePaymentLink: z.boolean().default(false),
    paymentMethods: paymentMethodsSchema.optional().nullable(),
    invoicePrefix: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9-]{1,8}$/, "Prefix may use letters, digits, or '-' (max 8 chars)"),
    startingInvoiceNumber: z.coerce.number().int().min(1).max(999999).default(1),
    defaultGstRatePct: z.coerce.number().min(0).max(28).default(18),
    defaultDueDays: z.coerce.number().int().min(0).max(365).nullable().optional(),
    defaultReferenceLabel: z.string().trim().min(1).max(40).default("PO / WO no."),
    defaultTdsNote: z.string().trim().max(300).optional(),
    lutNumber: z.string().trim().max(60).optional().nullable(),
    acknowledgeNoEInvoice: z.boolean().default(true)
  })
  .superRefine((data, ctx) => {
    if (data.isGstRegistered) {
      if (!data.gstin || !GSTIN_REGEX.test(data.gstin)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gstin"],
          message: "Valid 15-character GSTIN is required when GST registered"
        });
      } else if (!isValidGstinChecksum(data.gstin)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gstin"],
          message: "GSTIN check digit is invalid. Please re-check the number"
        });
      } else if (data.gstin.slice(2, 12) !== data.pan) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gstin"],
          message: "GSTIN characters 3-12 must match the company PAN"
        });
      } else if (data.gstin.slice(0, 2) !== data.stateCode) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gstin"],
          message: `GSTIN must start with state code ${data.stateCode}`
        });
      }
    }
  });

export const customerSchema = z
  .object({
    legalName: z.string().trim().min(2, "Customer legal name is required").max(200),
    addressLine1: z.string().trim().min(2, "Address line 1 is required").max(200),
    addressLine2: z.string().trim().max(200).optional().nullable(),
    addressLine3: z.string().trim().max(200).optional().nullable(),
    country: z.string().trim().min(2).max(80).default("India"),
    stateCode: z.string().trim().regex(/^[0-9]{2}$/, "Select state"),
    defaultPlaceOfSupplyCode: z.string().trim().regex(/^[0-9]{2}$/, "Select place of supply"),
    gstin: z.string().trim().toUpperCase().optional().nullable(),
    pan: z.string().trim().toUpperCase().optional().nullable(),
    contactPerson: z.string().trim().max(150).optional().nullable(),
    contactEmailOrPhone: z.string().trim().max(200).optional().nullable(),
    email: z.string().trim().email().max(255).optional().nullable().or(z.literal("")),
    phone: z.string().trim().max(40).optional().nullable(),
    defaultCurrency: z.string().trim().toUpperCase().length(3).default("INR"),
    defaultDueDays: z.coerce.number().int().min(0).max(365).nullable().optional()
  })
  .superRefine((data, ctx) => {
    if (data.gstin && data.gstin.length > 0) {
      if (!GSTIN_REGEX.test(data.gstin)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gstin"],
          message: "Invalid 15-character GSTIN"
        });
      } else if (!isValidGstinChecksum(data.gstin)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gstin"],
          message: "GSTIN check digit is invalid. Please re-check the number"
        });
      } else if (data.gstin.slice(0, 2) !== data.stateCode) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["gstin"],
          message: `Customer GSTIN starts with ${data.gstin.slice(0, 2)} but the state code is ${data.stateCode}`
        });
      } else if (data.pan && data.pan.length > 0 && data.gstin.slice(2, 12) !== data.pan) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["pan"],
          message: "PAN does not match characters 3-12 of the GSTIN"
        });
      }
    }
    if (data.pan && data.pan.length > 0 && !PAN_REGEX.test(data.pan)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pan"],
        message: "Invalid 10-character PAN"
      });
    }
  });

export const serviceItemSchema = z.object({
  itemType: z.enum(["SERVICE", "GOODS"]).default("SERVICE"),
  name: z.string().trim().min(2, "Item name is required").max(200),
  description: z.string().trim().min(2, "Description is required").max(500),
  sacOrHsnCode: z
    .string()
    .trim()
    .regex(SAC_HSN_REGEX, "Enter a valid 4 to 8 digit SAC/HSN code"),
  defaultRateRupees: z.coerce.number().min(0).max(1000000000),
  defaultQty: z.coerce.number().positive().max(1000000).default(1),
  unit: z.string().trim().max(20).optional().nullable(),
  taxRatePct: z.coerce.number().min(0).max(28).default(18)
});

export const invoiceLineInputSchema = z.object({
  serviceItemId: z.string().uuid().optional().nullable(),
  itemType: z.enum(["SERVICE", "GOODS"]).default("SERVICE"),
  description: z.string().trim().min(1, "Description is required").max(500),
  sacOrHsnCode: z.string().trim().regex(SAC_HSN_REGEX, "Enter valid SAC/HSN code"),
  unit: z.string().trim().max(20).optional().nullable(),
  quantity: z.coerce.number().positive("Quantity must be > 0").max(10000000),
  unitRateRupees: z.coerce.number().min(0, "Rate must be >= 0").max(10000000000),
  discountRupees: z.coerce.number().min(0).max(10000000000).default(0),
  taxRatePct: z.coerce.number().min(0).max(28).optional()
});

export const invoiceInputSchema = z
  .object({
    customerId: z.string().uuid("Select a customer"),
    invoiceDate: z.string().min(8, "Invoice date is required"),
    dueDays: z
      .union([z.coerce.number().int().min(0).max(365), z.literal(""), z.null()])
      .optional()
      .transform((v) => (v === "" || v === undefined ? null : v)),
    referenceLabel: z.string().trim().min(1).max(40).default("PO / WO no."),
    poNumber: z.string().trim().max(100).optional().nullable(),
    poDate: z.string().optional().nullable(),
    projectName: z.string().trim().max(200).optional().nullable(),
    reverseCharge: z.boolean().default(false),
    placeOfSupplyCode: z.string().trim().regex(/^[0-9]{2}$/, "Select place of supply"),
    gstRatePct: z.coerce.number().min(0).max(28).default(18),
    isExportLut: z.boolean().default(false),
    lutNumber: z.string().trim().max(60).optional().nullable(),
    currencyCode: z.string().trim().toUpperCase().length(3).default("INR"),
    exchangeRateInr: z.coerce.number().positive().max(100000).default(1),
    allowMoreThan8Lines: z.boolean().default(false),
    tdsNote: z.string().trim().max(300).optional().nullable(),
    otherNotes: z.string().trim().max(500).optional().nullable(),
    paymentMethods: paymentMethodsSchema.optional().nullable(),
    lines: z.array(invoiceLineInputSchema).min(1, "Add at least one line item")
  })
  .superRefine((data, ctx) => {
    if (!data.allowMoreThan8Lines && data.lines.length > 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["lines"],
        message:
          "Standard single-page layout allows up to 8 lines. Enable multi-page mode (Phase 5) for >8 lines."
      });
    }
  });

export const paymentInputSchema = z.object({
  invoiceId: z.string().uuid(),
  paymentDate: z.string().min(8),
  amountReceivedRupees: z.coerce.number().min(0).max(10000000000),
  tdsDeductedRupees: z.coerce.number().min(0).max(10000000000).default(0),
  method: z
    .enum(["NEFT", "RTGS", "IMPS", "UPI", "CHEQUE", "CASH", "GATEWAY", "OTHER"])
    .default("NEFT"),
  referenceNumber: z.string().trim().max(120).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable()
});

export const noteInputSchema = z.object({
  invoiceId: z.string().uuid(),
  noteType: z.enum(["CREDIT", "DEBIT"]),
  issueDate: z.string().min(8),
  reason: z.string().trim().min(3, "Reason is required").max(500),
  adjustGst: z.boolean().default(true),
  lines: z
    .array(
      z.object({
        description: z.string().trim().min(1).max(500),
        sacOrHsnCode: z.string().trim().regex(SAC_HSN_REGEX),
        quantity: z.coerce.number().positive(),
        unitRateRupees: z.coerce.number().min(0)
      })
    )
    .min(1)
    .max(20)
});

export const salesDocumentInputSchema = z.object({
  docType: z.enum(["QUOTATION", "PROFORMA"]),
  customerId: z.string().uuid(),
  issueDate: z.string().min(8),
  validUntilDate: z.string().optional().nullable(),
  projectName: z.string().trim().max(200).optional().nullable(),
  poNumber: z.string().trim().max(100).optional().nullable(),
  placeOfSupplyCode: z.string().trim().regex(/^[0-9]{2}$/),
  gstRatePct: z.coerce.number().min(0).max(28).default(18),
  currencyCode: z.string().trim().toUpperCase().length(3).default("INR"),
  notes: z.string().trim().max(500).optional().nullable(),
  lines: z.array(invoiceLineInputSchema).min(1).max(20)
});

export const recurringScheduleInputSchema = z.object({
  customerId: z.string().uuid(),
  name: z.string().trim().min(2).max(180),
  frequency: z.enum(["WEEKLY", "MONTHLY", "QUARTERLY", "YEARLY"]).default("MONTHLY"),
  nextRunDate: z.string().min(8),
  endDate: z.string().optional().nullable(),
  dueDays: z.coerce.number().int().min(0).max(365).nullable().default(15),
  projectName: z.string().trim().max(200).optional().nullable(),
  poNumber: z.string().trim().max(100).optional().nullable(),
  gstRatePct: z.coerce.number().min(0).max(28).default(18),
  lines: z.array(invoiceLineInputSchema).min(1).max(8)
});

export const expenseInputSchema = z.object({
  expenseDate: z.string().min(8),
  vendorName: z.string().trim().min(2).max(200),
  vendorGstin: z.string().trim().toUpperCase().optional().nullable(),
  category: z.string().trim().min(2).max(80),
  description: z.string().trim().min(2).max(500),
  sacOrHsnCode: z.string().trim().max(8).optional().nullable(),
  taxableAmountRupees: z.coerce.number().positive(),
  gstRatePct: z.coerce.number().min(0).max(28).default(18),
  itcEligible: z.boolean().default(true),
  paymentMethod: z
    .enum(["NEFT", "RTGS", "IMPS", "UPI", "CHEQUE", "CASH", "GATEWAY", "OTHER"])
    .default("NEFT"),
  referenceNumber: z.string().trim().max(100).optional().nullable()
});

export const inviteStaffSchema = z.object({
  email: z.string().trim().email().max(255),
  role: z.enum(["ADMIN", "ACCOUNTANT", "VIEWER"])
});

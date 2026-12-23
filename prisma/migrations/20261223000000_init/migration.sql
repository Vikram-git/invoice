-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('OWNER', 'ADMIN', 'ACCOUNTANT', 'VIEWER');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'SENT', 'PARTLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "NoteStatus" AS ENUM ('DRAFT', 'ISSUED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "SalesDocType" AS ENUM ('QUOTATION', 'PROFORMA');

-- CreateEnum
CREATE TYPE "SalesDocStatus" AS ENUM ('DRAFT', 'ISSUED', 'SENT', 'ACCEPTED', 'REJECTED', 'CONVERTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "TaxRegime" AS ENUM ('NONE', 'CGST_SGST', 'IGST', 'EXPORT_LUT');

-- CreateEnum
CREATE TYPE "SeriesDocType" AS ENUM ('INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE', 'QUOTATION', 'PROFORMA');

-- CreateEnum
CREATE TYPE "ItemType" AS ENUM ('SERVICE', 'GOODS');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('NEFT', 'RTGS', 'IMPS', 'UPI', 'CHEQUE', 'CASH', 'GATEWAY', 'OTHER');

-- CreateEnum
CREATE TYPE "RecurringFrequency" AS ENUM ('WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY');

-- CreateEnum
CREATE TYPE "SubscriptionPlanTier" AS ENUM ('STARTER', 'GROWTH', 'ENTERPRISE');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('TRIALING', 'ACTIVE', 'PAST_DUE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "EInvoiceStatus" AS ENUM ('NOT_APPLICABLE', 'PENDING', 'GENERATED', 'CANCELLED', 'FAILED');

-- CreateTable
CREATE TABLE "GstState" (
    "code" VARCHAR(2) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "isUnionTerritory" BOOLEAN NOT NULL DEFAULT false,
    "isExportPseudo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "GstState_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "SacCode" (
    "code" VARCHAR(8) NOT NULL,
    "itemType" "ItemType" NOT NULL DEFAULT 'SERVICE',
    "description" VARCHAR(255) NOT NULL,
    "useFor" VARCHAR(500),
    "defaultGstRateBps" INTEGER NOT NULL DEFAULT 1800,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SacCode_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "passwordHash" VARCHAR(255) NOT NULL,
    "emailVerifiedAt" TIMESTAMP(3),
    "totpSecretEncrypted" VARCHAR(512),
    "totpEnabled" BOOLEAN NOT NULL DEFAULT false,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VerificationToken" (
    "id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "tokenHash" VARCHAR(255) NOT NULL,
    "purpose" VARCHAR(32) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VerificationToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Company" (
    "id" UUID NOT NULL,
    "slug" VARCHAR(80) NOT NULL,
    "legalName" VARCHAR(200) NOT NULL,
    "addressLine1" VARCHAR(200) NOT NULL,
    "addressLine2" VARCHAR(200) NOT NULL,
    "stateName" VARCHAR(100) NOT NULL,
    "stateCode" VARCHAR(2) NOT NULL,
    "isGstRegistered" BOOLEAN NOT NULL DEFAULT true,
    "gstin" VARCHAR(15),
    "pan" VARCHAR(10) NOT NULL,
    "cin" VARCHAR(21),
    "udyamNumber" VARCHAR(30),
    "email" VARCHAR(255) NOT NULL,
    "website" VARCHAR(255),
    "phone" VARCHAR(40),
    "signingForText" VARCHAR(220) NOT NULL,
    "signatoryName" VARCHAR(150),
    "signatoryDesignation" VARCHAR(150),
    "logoStorageKey" VARCHAR(500),
    "signatureStorageKey" VARCHAR(500),
    "bankAccountName" VARCHAR(200) NOT NULL,
    "bankName" VARCHAR(150) NOT NULL,
    "bankAccountNumber" VARCHAR(40) NOT NULL,
    "bankIfsc" VARCHAR(11) NOT NULL,
    "bankBranch" VARCHAR(200) NOT NULL,
    "swiftCode" VARCHAR(20),
    "upiId" VARCHAR(100),
    "enablePaymentLink" BOOLEAN NOT NULL DEFAULT false,
    "invoicePrefix" VARCHAR(8) NOT NULL DEFAULT 'INV',
    "defaultGstRateBps" INTEGER NOT NULL DEFAULT 1800,
    "defaultDueDays" INTEGER DEFAULT 15,
    "defaultReferenceLabel" VARCHAR(40) NOT NULL DEFAULT 'PO / WO no.',
    "defaultTdsNote" VARCHAR(300) NOT NULL DEFAULT 'If TDS is deducted, please share Form 16A against our PAN.',
    "lutNumber" VARCHAR(60),
    "eInvoiceEnabled" BOOLEAN NOT NULL DEFAULT false,
    "eInvoiceGspUsername" VARCHAR(120),
    "eInvoiceGspSecretEnc" VARCHAR(512),
    "eInvoiceNoticeAckAt" TIMESTAMP(3),
    "onboardingCompletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Company_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Membership" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "role" "Role" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Membership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanyInvitation" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "role" "Role" NOT NULL,
    "tokenHash" VARCHAR(255) NOT NULL,
    "invitedById" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "acceptedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CompanyInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "NumberSeries" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "docType" "SeriesDocType" NOT NULL DEFAULT 'INVOICE',
    "financialYear" VARCHAR(5) NOT NULL,
    "prefix" VARCHAR(10) NOT NULL,
    "separator" VARCHAR(1) NOT NULL DEFAULT '/',
    "paddingDigits" INTEGER NOT NULL DEFAULT 3,
    "startingNumber" INTEGER NOT NULL DEFAULT 1,
    "nextNumber" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "NumberSeries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "legalName" VARCHAR(200) NOT NULL,
    "addressLine1" VARCHAR(200) NOT NULL,
    "addressLine2" VARCHAR(200),
    "addressLine3" VARCHAR(200),
    "country" VARCHAR(80) NOT NULL DEFAULT 'India',
    "stateName" VARCHAR(100) NOT NULL,
    "stateCode" VARCHAR(2) NOT NULL,
    "defaultPlaceOfSupplyState" VARCHAR(100) NOT NULL,
    "defaultPlaceOfSupplyCode" VARCHAR(2) NOT NULL,
    "gstin" VARCHAR(15),
    "pan" VARCHAR(10),
    "contactPerson" VARCHAR(150),
    "contactEmailOrPhone" VARCHAR(200),
    "email" VARCHAR(255),
    "phone" VARCHAR(40),
    "defaultCurrency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "defaultDueDays" INTEGER,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServiceItem" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "itemType" "ItemType" NOT NULL DEFAULT 'SERVICE',
    "name" VARCHAR(200) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "sacOrHsnCode" VARCHAR(8) NOT NULL,
    "defaultRatePaise" BIGINT NOT NULL,
    "defaultQty" DECIMAL(12,4) NOT NULL DEFAULT 1,
    "unit" VARCHAR(20),
    "taxRateBps" INTEGER NOT NULL DEFAULT 1800,
    "isArchived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ServiceItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invoice" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "financialYear" VARCHAR(5) NOT NULL,
    "invoiceNumber" VARCHAR(16),
    "invoiceDate" DATE NOT NULL,
    "dueDays" INTEGER,
    "dueDate" DATE,
    "paymentTermsLineBox" VARCHAR(100) NOT NULL,
    "paymentTermsSentence" VARCHAR(250) NOT NULL,
    "referenceLabel" VARCHAR(40) NOT NULL DEFAULT 'PO / WO no.',
    "poNumber" VARCHAR(100),
    "poDate" DATE,
    "projectName" VARCHAR(200),
    "reverseCharge" BOOLEAN NOT NULL DEFAULT false,
    "placeOfSupplyState" VARCHAR(100) NOT NULL,
    "placeOfSupplyCode" VARCHAR(2) NOT NULL,
    "taxRegime" "TaxRegime" NOT NULL,
    "gstRateBps" INTEGER NOT NULL DEFAULT 1800,
    "hasMixedTaxRates" BOOLEAN NOT NULL DEFAULT false,
    "hasLineDiscounts" BOOLEAN NOT NULL DEFAULT false,
    "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "exchangeRateInr" DECIMAL(12,4) NOT NULL DEFAULT 1,
    "lutNumber" VARCHAR(60),
    "tdsNote" VARCHAR(300),
    "otherNotes" VARCHAR(500),
    "subtotalGrossPaise" BIGINT NOT NULL DEFAULT 0,
    "discountTotalPaise" BIGINT NOT NULL DEFAULT 0,
    "taxableValuePaise" BIGINT NOT NULL DEFAULT 0,
    "cgstPaise" BIGINT NOT NULL DEFAULT 0,
    "sgstPaise" BIGINT NOT NULL DEFAULT 0,
    "igstPaise" BIGINT NOT NULL DEFAULT 0,
    "roundOffPaise" BIGINT NOT NULL DEFAULT 0,
    "totalPaise" BIGINT NOT NULL DEFAULT 0,
    "totalInrPaise" BIGINT NOT NULL DEFAULT 0,
    "amountInWords" VARCHAR(500) NOT NULL,
    "amountReceivedPaise" BIGINT NOT NULL DEFAULT 0,
    "tdsDeductedPaise" BIGINT NOT NULL DEFAULT 0,
    "creditedPaise" BIGINT NOT NULL DEFAULT 0,
    "debitedPaise" BIGINT NOT NULL DEFAULT 0,
    "balanceDuePaise" BIGINT NOT NULL DEFAULT 0,
    "issuedAt" TIMESTAMP(3),
    "issuedByUserId" UUID,
    "sentAt" TIMESTAMP(3),
    "issuerSnapshot" JSONB,
    "bankSnapshot" JSONB,
    "customerSnapshot" JSONB,
    "termsSnapshot" JSONB,
    "originalPdfKey" VARCHAR(500),
    "duplicatePdfKey" VARCHAR(500),
    "cancelledAt" TIMESTAMP(3),
    "cancelledByUserId" UUID,
    "cancellationReason" VARCHAR(500),
    "eInvoiceStatus" "EInvoiceStatus" NOT NULL DEFAULT 'NOT_APPLICABLE',
    "irn" VARCHAR(64),
    "ackNo" VARCHAR(32),
    "ackDate" TIMESTAMP(3),
    "signedQrPayload" TEXT,
    "eInvoiceCancelledAt" TIMESTAMP(3),
    "duplicatedFromId" UUID,
    "recurringScheduleId" UUID,
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InvoiceLine" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "serviceItemId" UUID,
    "lineNumber" INTEGER NOT NULL,
    "itemType" "ItemType" NOT NULL DEFAULT 'SERVICE',
    "description" VARCHAR(500) NOT NULL,
    "sacOrHsnCode" VARCHAR(8) NOT NULL,
    "unit" VARCHAR(20),
    "quantity" DECIMAL(12,4) NOT NULL,
    "unitRatePaise" BIGINT NOT NULL,
    "grossPaise" BIGINT NOT NULL DEFAULT 0,
    "discountPaise" BIGINT NOT NULL DEFAULT 0,
    "lineAmountPaise" BIGINT NOT NULL,
    "taxRateBps" INTEGER NOT NULL DEFAULT 1800,
    "cgstPaise" BIGINT NOT NULL DEFAULT 0,
    "sgstPaise" BIGINT NOT NULL DEFAULT 0,
    "igstPaise" BIGINT NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvoiceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "paymentDate" DATE NOT NULL,
    "amountReceivedPaise" BIGINT NOT NULL,
    "tdsDeductedPaise" BIGINT NOT NULL DEFAULT 0,
    "method" "PaymentMethod" NOT NULL DEFAULT 'NEFT',
    "referenceNumber" VARCHAR(120),
    "notes" VARCHAR(500),
    "recordedByUserId" UUID NOT NULL,
    "isVoided" BOOLEAN NOT NULL DEFAULT false,
    "voidReason" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditNote" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "status" "NoteStatus" NOT NULL DEFAULT 'DRAFT',
    "financialYear" VARCHAR(5) NOT NULL,
    "creditNoteNumber" VARCHAR(16),
    "issueDate" DATE NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "adjustGst" BOOLEAN NOT NULL DEFAULT true,
    "taxRegime" "TaxRegime" NOT NULL,
    "gstRateBps" INTEGER NOT NULL,
    "taxableValuePaise" BIGINT NOT NULL DEFAULT 0,
    "cgstPaise" BIGINT NOT NULL DEFAULT 0,
    "sgstPaise" BIGINT NOT NULL DEFAULT 0,
    "igstPaise" BIGINT NOT NULL DEFAULT 0,
    "roundOffPaise" BIGINT NOT NULL DEFAULT 0,
    "totalPaise" BIGINT NOT NULL DEFAULT 0,
    "amountInWords" VARCHAR(500) NOT NULL,
    "snapshot" JSONB,
    "pdfStorageKey" VARCHAR(500),
    "issuedAt" TIMESTAMP(3),
    "issuedByUserId" UUID,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreditNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditNoteLine" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "creditNoteId" UUID NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "sacOrHsnCode" VARCHAR(8) NOT NULL,
    "quantity" DECIMAL(12,4) NOT NULL,
    "unitRatePaise" BIGINT NOT NULL,
    "lineAmountPaise" BIGINT NOT NULL,
    "taxRateBps" INTEGER NOT NULL DEFAULT 1800,

    CONSTRAINT "CreditNoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DebitNote" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "status" "NoteStatus" NOT NULL DEFAULT 'DRAFT',
    "financialYear" VARCHAR(5) NOT NULL,
    "debitNoteNumber" VARCHAR(16),
    "issueDate" DATE NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "adjustGst" BOOLEAN NOT NULL DEFAULT true,
    "taxRegime" "TaxRegime" NOT NULL,
    "gstRateBps" INTEGER NOT NULL,
    "taxableValuePaise" BIGINT NOT NULL DEFAULT 0,
    "cgstPaise" BIGINT NOT NULL DEFAULT 0,
    "sgstPaise" BIGINT NOT NULL DEFAULT 0,
    "igstPaise" BIGINT NOT NULL DEFAULT 0,
    "roundOffPaise" BIGINT NOT NULL DEFAULT 0,
    "totalPaise" BIGINT NOT NULL DEFAULT 0,
    "amountInWords" VARCHAR(500) NOT NULL,
    "snapshot" JSONB,
    "pdfStorageKey" VARCHAR(500),
    "issuedAt" TIMESTAMP(3),
    "issuedByUserId" UUID,
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DebitNote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DebitNoteLine" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "debitNoteId" UUID NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "sacOrHsnCode" VARCHAR(8) NOT NULL,
    "quantity" DECIMAL(12,4) NOT NULL,
    "unitRatePaise" BIGINT NOT NULL,
    "lineAmountPaise" BIGINT NOT NULL,
    "taxRateBps" INTEGER NOT NULL DEFAULT 1800,

    CONSTRAINT "DebitNoteLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesDocument" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "docType" "SalesDocType" NOT NULL,
    "status" "SalesDocStatus" NOT NULL DEFAULT 'DRAFT',
    "financialYear" VARCHAR(5) NOT NULL,
    "documentNumber" VARCHAR(16),
    "issueDate" DATE NOT NULL,
    "validUntilDate" DATE,
    "projectName" VARCHAR(200),
    "poNumber" VARCHAR(100),
    "placeOfSupplyState" VARCHAR(100) NOT NULL,
    "placeOfSupplyCode" VARCHAR(2) NOT NULL,
    "taxRegime" "TaxRegime" NOT NULL,
    "gstRateBps" INTEGER NOT NULL DEFAULT 1800,
    "currencyCode" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "notes" VARCHAR(500),
    "taxableValuePaise" BIGINT NOT NULL DEFAULT 0,
    "cgstPaise" BIGINT NOT NULL DEFAULT 0,
    "sgstPaise" BIGINT NOT NULL DEFAULT 0,
    "igstPaise" BIGINT NOT NULL DEFAULT 0,
    "roundOffPaise" BIGINT NOT NULL DEFAULT 0,
    "totalPaise" BIGINT NOT NULL DEFAULT 0,
    "amountInWords" VARCHAR(500) NOT NULL,
    "snapshot" JSONB,
    "pdfStorageKey" VARCHAR(500),
    "convertedInvoiceId" UUID,
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SalesDocument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesDocumentLine" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "salesDocumentId" UUID NOT NULL,
    "lineNumber" INTEGER NOT NULL,
    "itemType" "ItemType" NOT NULL DEFAULT 'SERVICE',
    "description" VARCHAR(500) NOT NULL,
    "sacOrHsnCode" VARCHAR(8) NOT NULL,
    "quantity" DECIMAL(12,4) NOT NULL,
    "unitRatePaise" BIGINT NOT NULL,
    "discountPaise" BIGINT NOT NULL DEFAULT 0,
    "lineAmountPaise" BIGINT NOT NULL,
    "taxRateBps" INTEGER NOT NULL DEFAULT 1800,

    CONSTRAINT "SalesDocumentLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecurringInvoiceSchedule" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "customerId" UUID NOT NULL,
    "name" VARCHAR(180) NOT NULL,
    "frequency" "RecurringFrequency" NOT NULL DEFAULT 'MONTHLY',
    "nextRunDate" DATE NOT NULL,
    "endDate" DATE,
    "dueDays" INTEGER DEFAULT 15,
    "projectName" VARCHAR(200),
    "poNumber" VARCHAR(100),
    "gstRateBps" INTEGER NOT NULL DEFAULT 1800,
    "linesTemplate" JSONB NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "lastGeneratedAt" TIMESTAMP(3),
    "generatedCount" INTEGER NOT NULL DEFAULT 0,
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringInvoiceSchedule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocumentShareLink" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "tokenHash" VARCHAR(255) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "allowPaymentLink" BOOLEAN NOT NULL DEFAULT false,
    "revokedAt" TIMESTAMP(3),
    "viewCount" INTEGER NOT NULL DEFAULT 0,
    "lastViewedAt" TIMESTAMP(3),
    "createdByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocumentShareLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmailDeliveryLog" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "invoiceId" UUID,
    "category" VARCHAR(40) NOT NULL,
    "recipientEmail" VARCHAR(255) NOT NULL,
    "subject" VARCHAR(300) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "providerMessageId" VARCHAR(200),
    "errorMessage" VARCHAR(500),
    "reminderKey" VARCHAR(120),
    "triggeredByUserId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailDeliveryLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentReminderRule" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "label" VARCHAR(100) NOT NULL,
    "daysOffset" INTEGER NOT NULL,
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PaymentReminderRule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "expenseDate" DATE NOT NULL,
    "vendorName" VARCHAR(200) NOT NULL,
    "vendorGstin" VARCHAR(15),
    "category" VARCHAR(80) NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "sacOrHsnCode" VARCHAR(8),
    "taxableAmountPaise" BIGINT NOT NULL,
    "gstRateBps" INTEGER NOT NULL DEFAULT 1800,
    "gstAmountPaise" BIGINT NOT NULL DEFAULT 0,
    "totalAmountPaise" BIGINT NOT NULL,
    "itcEligible" BOOLEAN NOT NULL DEFAULT true,
    "paymentMethod" "PaymentMethod" NOT NULL DEFAULT 'NEFT',
    "referenceNumber" VARCHAR(100),
    "receiptStorageKey" VARCHAR(500),
    "recordedByUserId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CompanySubscription" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "plan" "SubscriptionPlanTier" NOT NULL DEFAULT 'GROWTH',
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "billingCycle" VARCHAR(20) NOT NULL DEFAULT 'ANNUAL',
    "pricePaise" BIGINT NOT NULL DEFAULT 1199900,
    "seatLimit" INTEGER NOT NULL DEFAULT 10,
    "invoicesPerMonthLimit" INTEGER NOT NULL DEFAULT 500,
    "currentPeriodStart" TIMESTAMP(3) NOT NULL,
    "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
    "externalSubscriptionId" VARCHAR(120),
    "billingHistory" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CompanySubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "companyId" UUID NOT NULL,
    "actorUserId" UUID,
    "action" VARCHAR(80) NOT NULL,
    "entityType" VARCHAR(50) NOT NULL,
    "entityId" VARCHAR(64) NOT NULL,
    "metadata" JSONB,
    "ipAddress" VARCHAR(64),
    "userAgent" VARCHAR(512),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "GstState_name_key" ON "GstState"("name");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "VerificationToken_tokenHash_key" ON "VerificationToken"("tokenHash");

-- CreateIndex
CREATE INDEX "VerificationToken_email_purpose_idx" ON "VerificationToken"("email", "purpose");

-- CreateIndex
CREATE UNIQUE INDEX "Company_slug_key" ON "Company"("slug");

-- CreateIndex
CREATE INDEX "Membership_userId_idx" ON "Membership"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "Membership_companyId_userId_key" ON "Membership"("companyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "CompanyInvitation_tokenHash_key" ON "CompanyInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX "CompanyInvitation_companyId_email_idx" ON "CompanyInvitation"("companyId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "NumberSeries_companyId_docType_financialYear_key" ON "NumberSeries"("companyId", "docType", "financialYear");

-- CreateIndex
CREATE INDEX "Customer_companyId_isArchived_legalName_idx" ON "Customer"("companyId", "isArchived", "legalName");

-- CreateIndex
CREATE INDEX "Customer_companyId_gstin_idx" ON "Customer"("companyId", "gstin");

-- CreateIndex
CREATE INDEX "ServiceItem_companyId_isArchived_name_idx" ON "ServiceItem"("companyId", "isArchived", "name");

-- CreateIndex
CREATE INDEX "Invoice_companyId_status_invoiceDate_idx" ON "Invoice"("companyId", "status", "invoiceDate" DESC);

-- CreateIndex
CREATE INDEX "Invoice_companyId_customerId_invoiceDate_idx" ON "Invoice"("companyId", "customerId", "invoiceDate" DESC);

-- CreateIndex
CREATE INDEX "Invoice_companyId_invoiceNumber_idx" ON "Invoice"("companyId", "invoiceNumber");

-- CreateIndex
CREATE INDEX "Invoice_companyId_poNumber_idx" ON "Invoice"("companyId", "poNumber");

-- CreateIndex
CREATE INDEX "Invoice_companyId_projectName_idx" ON "Invoice"("companyId", "projectName");

-- CreateIndex
CREATE UNIQUE INDEX "Invoice_companyId_financialYear_invoiceNumber_key" ON "Invoice"("companyId", "financialYear", "invoiceNumber");

-- CreateIndex
CREATE INDEX "InvoiceLine_companyId_invoiceId_idx" ON "InvoiceLine"("companyId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "InvoiceLine_invoiceId_lineNumber_key" ON "InvoiceLine"("invoiceId", "lineNumber");

-- CreateIndex
CREATE INDEX "Payment_companyId_invoiceId_paymentDate_idx" ON "Payment"("companyId", "invoiceId", "paymentDate");

-- CreateIndex
CREATE INDEX "CreditNote_companyId_invoiceId_idx" ON "CreditNote"("companyId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNote_companyId_financialYear_creditNoteNumber_key" ON "CreditNote"("companyId", "financialYear", "creditNoteNumber");

-- CreateIndex
CREATE INDEX "CreditNoteLine_companyId_creditNoteId_idx" ON "CreditNoteLine"("companyId", "creditNoteId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditNoteLine_creditNoteId_lineNumber_key" ON "CreditNoteLine"("creditNoteId", "lineNumber");

-- CreateIndex
CREATE INDEX "DebitNote_companyId_invoiceId_idx" ON "DebitNote"("companyId", "invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "DebitNote_companyId_financialYear_debitNoteNumber_key" ON "DebitNote"("companyId", "financialYear", "debitNoteNumber");

-- CreateIndex
CREATE INDEX "DebitNoteLine_companyId_debitNoteId_idx" ON "DebitNoteLine"("companyId", "debitNoteId");

-- CreateIndex
CREATE UNIQUE INDEX "DebitNoteLine_debitNoteId_lineNumber_key" ON "DebitNoteLine"("debitNoteId", "lineNumber");

-- CreateIndex
CREATE INDEX "SalesDocument_companyId_docType_status_idx" ON "SalesDocument"("companyId", "docType", "status");

-- CreateIndex
CREATE UNIQUE INDEX "SalesDocument_companyId_docType_financialYear_documentNumbe_key" ON "SalesDocument"("companyId", "docType", "financialYear", "documentNumber");

-- CreateIndex
CREATE INDEX "SalesDocumentLine_companyId_salesDocumentId_idx" ON "SalesDocumentLine"("companyId", "salesDocumentId");

-- CreateIndex
CREATE UNIQUE INDEX "SalesDocumentLine_salesDocumentId_lineNumber_key" ON "SalesDocumentLine"("salesDocumentId", "lineNumber");

-- CreateIndex
CREATE INDEX "RecurringInvoiceSchedule_companyId_isActive_nextRunDate_idx" ON "RecurringInvoiceSchedule"("companyId", "isActive", "nextRunDate");

-- CreateIndex
CREATE UNIQUE INDEX "DocumentShareLink_tokenHash_key" ON "DocumentShareLink"("tokenHash");

-- CreateIndex
CREATE INDEX "DocumentShareLink_companyId_invoiceId_idx" ON "DocumentShareLink"("companyId", "invoiceId");

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_companyId_createdAt_idx" ON "EmailDeliveryLog"("companyId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "EmailDeliveryLog_companyId_invoiceId_reminderKey_idx" ON "EmailDeliveryLog"("companyId", "invoiceId", "reminderKey");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentReminderRule_companyId_daysOffset_key" ON "PaymentReminderRule"("companyId", "daysOffset");

-- CreateIndex
CREATE INDEX "Expense_companyId_expenseDate_idx" ON "Expense"("companyId", "expenseDate" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "CompanySubscription_companyId_key" ON "CompanySubscription"("companyId");

-- CreateIndex
CREATE INDEX "AuditLog_companyId_createdAt_idx" ON "AuditLog"("companyId", "createdAt" DESC);

-- CreateIndex
CREATE INDEX "AuditLog_companyId_entityType_entityId_idx" ON "AuditLog"("companyId", "entityType", "entityId");

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Membership" ADD CONSTRAINT "Membership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanyInvitation" ADD CONSTRAINT "CompanyInvitation_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "NumberSeries" ADD CONSTRAINT "NumberSeries_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServiceItem" ADD CONSTRAINT "ServiceItem_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InvoiceLine" ADD CONSTRAINT "InvoiceLine_serviceItemId_fkey" FOREIGN KEY ("serviceItemId") REFERENCES "ServiceItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNote" ADD CONSTRAINT "CreditNote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteLine" ADD CONSTRAINT "CreditNoteLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditNoteLine" ADD CONSTRAINT "CreditNoteLine_creditNoteId_fkey" FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DebitNote" ADD CONSTRAINT "DebitNote_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DebitNote" ADD CONSTRAINT "DebitNote_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DebitNote" ADD CONSTRAINT "DebitNote_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DebitNoteLine" ADD CONSTRAINT "DebitNoteLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DebitNoteLine" ADD CONSTRAINT "DebitNoteLine_debitNoteId_fkey" FOREIGN KEY ("debitNoteId") REFERENCES "DebitNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDocument" ADD CONSTRAINT "SalesDocument_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDocument" ADD CONSTRAINT "SalesDocument_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDocumentLine" ADD CONSTRAINT "SalesDocumentLine_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesDocumentLine" ADD CONSTRAINT "SalesDocumentLine_salesDocumentId_fkey" FOREIGN KEY ("salesDocumentId") REFERENCES "SalesDocument"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringInvoiceSchedule" ADD CONSTRAINT "RecurringInvoiceSchedule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecurringInvoiceSchedule" ADD CONSTRAINT "RecurringInvoiceSchedule_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentShareLink" ADD CONSTRAINT "DocumentShareLink_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocumentShareLink" ADD CONSTRAINT "DocumentShareLink_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailDeliveryLog" ADD CONSTRAINT "EmailDeliveryLog_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmailDeliveryLog" ADD CONSTRAINT "EmailDeliveryLog_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentReminderRule" ADD CONSTRAINT "PaymentReminderRule_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CompanySubscription" ADD CONSTRAINT "CompanySubscription_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


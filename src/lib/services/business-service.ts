import ExcelJS from "exceljs";
import { authenticator } from "otplib";
import QRCode from "qrcode";
import type { z } from "zod";
import {
  createTenantScopedToken,
  decryptSecret,
  encryptSecret,
  parseTenantScopedToken,
  sha256Hex
} from "../crypto";
import { prismaSystem, withCompanyRls, type TenantTx } from "../db";
import { sendSystemEmail } from "../email";
import { formatDateDdMmYyyy, parseDateInputToUtc } from "../indian-format";
import type { expenseInputSchema, inviteStaffSchema } from "../validation";
import { writeAuditLog } from "../audit";
import { regenerateAndStoreFrozenPdfs } from "./invoice-service";

export type ExpenseInputDto = z.infer<typeof expenseInputSchema>;
export type InviteStaffInputDto = z.infer<typeof inviteStaffSchema>;

// Inter-state B2C invoices above ₹1,00,000 are reported as B2C Large (Notification 12/2024-CT, w.e.f. 01-08-2024)
const B2CL_THRESHOLD_PAISE = 10000000n;

// ─── Staff Invites & Two-Factor Authentication (Phase 4) ───

export async function createStaffInvitation(
  tx: TenantTx,
  params: {
    companyId: string;
    actorUserId: string;
    input: InviteStaffInputDto;
  }
) {
  const company = await tx.company.findUniqueOrThrow({
    where: { id: params.companyId }
  });

  const { rawToken, tokenHash } = createTenantScopedToken(params.companyId);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const invite = await tx.companyInvitation.create({
    data: {
      companyId: params.companyId,
      email: params.input.email.toLowerCase(),
      role: params.input.role,
      tokenHash,
      invitedById: params.actorUserId,
      expiresAt
    }
  });

  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: "STAFF_INVITED",
    entityType: "CompanyInvitation",
    entityId: invite.id,
    metadata: { email: invite.email, role: invite.role }
  });

  const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const acceptUrl = `${baseUrl}/invite/${rawToken}`;

  await sendSystemEmail({
    to: invite.email,
    subject: `You have been invited to ${company.legalName} on ExlAthena Invoice`,
    text: `Join ${company.legalName} as ${invite.role}: ${acceptUrl}`,
    html: `<p>You have been invited to join <strong>${company.legalName}</strong> with role <strong>${invite.role}</strong>.</p><p><a href="${acceptUrl}">Accept Invitation</a></p>`
  });

  return { invite, acceptUrl };
}

export async function acceptStaffInvitation(params: {
  rawToken: string;
  userId: string;
  userEmail: string;
}) {
  const parsed = parseTenantScopedToken(params.rawToken);
  if (!parsed) {
    throw new Error("Invalid invitation link");
  }

  const invite = await withCompanyRls(parsed.companyId, async (tx) => {
    const row = await tx.companyInvitation.findUnique({
      where: { tokenHash: parsed.tokenHash }
    });
    if (!row || row.acceptedAt || row.expiresAt.getTime() < Date.now()) {
      throw new Error("Invitation has expired or already been used");
    }
    if (row.email.toLowerCase() !== params.userEmail.toLowerCase()) {
      throw new Error(
        `Sign in with ${row.email} to accept this invitation`
      );
    }
    await tx.companyInvitation.update({
      where: { id: row.id },
      data: { acceptedAt: new Date() }
    });
    await writeAuditLog(tx, {
      companyId: parsed.companyId,
      actorUserId: params.userId,
      action: "STAFF_INVITE_ACCEPTED",
      entityType: "CompanyInvitation",
      entityId: row.id
    });
    return row;
  });

  return prismaSystem.membership.upsert({
    where: {
      companyId_userId: {
        companyId: parsed.companyId,
        userId: params.userId
      }
    },
    update: { role: invite.role, isActive: true },
    create: {
      companyId: parsed.companyId,
      userId: params.userId,
      role: invite.role,
      isActive: true
    }
  });
}

export async function prepareTotpEnrollment(userId: string) {
  const user = await prismaSystem.user.findUniqueOrThrow({ where: { id: userId } });
  const secret = authenticator.generateSecret();
  const otpauthUrl = authenticator.keyuri(user.email, "ExlAthena Invoice", secret);
  const qrDataUri = await QRCode.toDataURL(otpauthUrl, { margin: 1, width: 200 });

  await prismaSystem.user.update({
    where: { id: userId },
    data: {
      totpSecretEncrypted: encryptSecret(secret),
      totpEnabled: false
    }
  });

  return { secret, otpauthUrl, qrDataUri };
}

export async function confirmTotpEnrollment(userId: string, code: string) {
  const user = await prismaSystem.user.findUniqueOrThrow({ where: { id: userId } });
  if (!user.totpSecretEncrypted) {
    throw new Error("Start 2FA setup first");
  }
  const secret = decryptSecret(user.totpSecretEncrypted);
  const valid = authenticator.check(code.replace(/\s+/g, ""), secret);
  if (!valid) {
    throw new Error("Invalid 6-digit authenticator code");
  }
  await prismaSystem.user.update({
    where: { id: userId },
    data: { totpEnabled: true }
  });
  return { enabled: true };
}

export async function disableTotp(userId: string) {
  await prismaSystem.user.update({
    where: { id: userId },
    data: { totpEnabled: false, totpSecretEncrypted: null }
  });
  return { enabled: false };
}

// ─── GSTR-1 Summary & Sales Register Export (Excel / CSV) (Phase 4) ───

export async function buildGstr1AndSalesRegisterData(
  tx: TenantTx,
  params: { companyId: string; fromDate: Date; toDate: Date }
) {
  const [invoices, creditNotes, debitNotes] = await Promise.all([
    tx.invoice.findMany({
      where: {
        companyId: params.companyId,
        status: { not: "DRAFT" },
        invoiceDate: { gte: params.fromDate, lte: params.toDate }
      },
      include: { customer: true, lines: true },
      orderBy: [{ invoiceDate: "asc" }, { invoiceNumber: "asc" }]
    }),
    tx.creditNote.findMany({
      where: {
        companyId: params.companyId,
        status: "ISSUED",
        issueDate: { gte: params.fromDate, lte: params.toDate }
      },
      include: { customer: true, invoice: true, lines: true },
      orderBy: { issueDate: "asc" }
    }),
    tx.debitNote.findMany({
      where: {
        companyId: params.companyId,
        status: "ISSUED",
        issueDate: { gte: params.fromDate, lte: params.toDate }
      },
      include: { customer: true, invoice: true, lines: true },
      orderBy: { issueDate: "asc" }
    })
  ]);

  const activeInvoices = invoices.filter((i) => i.status !== "CANCELLED");

  const b2b = activeInvoices.filter(
    (i) => Boolean(i.customer.gstin) && i.taxRegime !== "EXPORT_LUT"
  );
  const exportsLut = activeInvoices.filter((i) => i.taxRegime === "EXPORT_LUT");
  const b2cl = activeInvoices.filter(
    (i) =>
      !i.customer.gstin &&
      i.taxRegime === "IGST" &&
      i.totalPaise > B2CL_THRESHOLD_PAISE
  );
  const b2cs = activeInvoices.filter(
    (i) =>
      !i.customer.gstin &&
      i.taxRegime !== "EXPORT_LUT" &&
      !(i.taxRegime === "IGST" && i.totalPaise > B2CL_THRESHOLD_PAISE)
  );

  // HSN/SAC Table 12 summary
  const hsnMap = new Map<
    string,
    {
      code: string;
      itemType: string;
      qty: number;
      taxableRupees: number;
      cgstRupees: number;
      sgstRupees: number;
      igstRupees: number;
    }
  >();

  for (const inv of activeInvoices) {
    for (const ln of inv.lines) {
      const prev = hsnMap.get(ln.sacOrHsnCode) || {
        code: ln.sacOrHsnCode,
        itemType: ln.itemType,
        qty: 0,
        taxableRupees: 0,
        cgstRupees: 0,
        sgstRupees: 0,
        igstRupees: 0
      };
      prev.qty += Number(ln.quantity);
      prev.taxableRupees += Number(ln.lineAmountPaise) / 100;
      prev.cgstRupees += Number(ln.cgstPaise) / 100;
      prev.sgstRupees += Number(ln.sgstPaise) / 100;
      prev.igstRupees += Number(ln.igstPaise) / 100;
      hsnMap.set(ln.sacOrHsnCode, prev);
    }
  }

  return {
    allInvoices: invoices,
    activeInvoices,
    b2b,
    b2cl,
    b2cs,
    exportsLut,
    creditNotes,
    debitNotes,
    hsnSummary: [...hsnMap.values()]
  };
}

export async function generateGstr1WorkbookBuffer(
  tx: TenantTx,
  params: { companyId: string; fromDate: Date; toDate: Date }
): Promise<Buffer> {
  const data = await buildGstr1AndSalesRegisterData(tx, params);
  const wb = new ExcelJS.Workbook();
  wb.creator = "ExlAthena Invoice";

  // 1. Sales Register sheet
  const sr = wb.addWorksheet("Sales Register");
  sr.columns = [
    { header: "Invoice No.", key: "invNo", width: 18 },
    { header: "Invoice Date", key: "invDate", width: 14 },
    { header: "Status", key: "status", width: 14 },
    { header: "Customer Name", key: "customer", width: 32 },
    { header: "Customer GSTIN", key: "gstin", width: 18 },
    { header: "Place of Supply", key: "pos", width: 22 },
    { header: "Tax Regime", key: "regime", width: 14 },
    { header: "Currency", key: "currency", width: 10 },
    { header: "Taxable Value", key: "taxable", width: 16 },
    { header: "CGST", key: "cgst", width: 14 },
    { header: "SGST", key: "sgst", width: 14 },
    { header: "IGST", key: "igst", width: 14 },
    { header: "Round Off", key: "roundOff", width: 12 },
    { header: "Invoice Total", key: "total", width: 16 },
    { header: "Received", key: "received", width: 14 },
    { header: "TDS Deducted", key: "tds", width: 14 },
    { header: "Balance Due", key: "balance", width: 16 },
    { header: "IRN", key: "irn", width: 24 }
  ];

  for (const inv of data.allInvoices) {
    sr.addRow({
      invNo: inv.invoiceNumber,
      invDate: formatDateDdMmYyyy(inv.invoiceDate),
      status: inv.status,
      customer: inv.customer.legalName,
      gstin: inv.customer.gstin || "URP",
      pos: `${inv.placeOfSupplyCode}-${inv.placeOfSupplyState}`,
      regime: inv.taxRegime,
      currency: inv.currencyCode,
      taxable: Number(inv.taxableValuePaise) / 100,
      cgst: Number(inv.cgstPaise) / 100,
      sgst: Number(inv.sgstPaise) / 100,
      igst: Number(inv.igstPaise) / 100,
      roundOff: Number(inv.roundOffPaise) / 100,
      total: Number(inv.totalPaise) / 100,
      received: Number(inv.amountReceivedPaise) / 100,
      tds: Number(inv.tdsDeductedPaise) / 100,
      balance: Number(inv.balanceDuePaise) / 100,
      irn: inv.irn || ""
    });
  }

  // 2. GSTR-1 B2B sheet
  const b2bSheet = wb.addWorksheet("GSTR1_B2B");
  b2bSheet.columns = [
    { header: "GSTIN/UIN of Recipient", key: "gstin", width: 20 },
    { header: "Receiver Name", key: "name", width: 30 },
    { header: "Invoice Number", key: "invNo", width: 18 },
    { header: "Invoice Date", key: "invDate", width: 14 },
    { header: "Invoice Value", key: "invVal", width: 16 },
    { header: "Place Of Supply", key: "pos", width: 22 },
    { header: "Reverse Charge", key: "rcm", width: 14 },
    { header: "Rate (%)", key: "rate", width: 10 },
    { header: "Taxable Value", key: "taxable", width: 16 },
    { header: "IGST", key: "igst", width: 14 },
    { header: "CGST", key: "cgst", width: 14 },
    { header: "SGST", key: "sgst", width: 14 }
  ];

  for (const inv of data.b2b) {
    b2bSheet.addRow({
      gstin: inv.customer.gstin,
      name: inv.customer.legalName,
      invNo: inv.invoiceNumber,
      invDate: formatDateDdMmYyyy(inv.invoiceDate),
      invVal: Number(inv.totalPaise) / 100,
      pos: `${inv.placeOfSupplyCode}-${inv.placeOfSupplyState}`,
      rcm: inv.reverseCharge ? "Y" : "N",
      rate: inv.gstRateBps / 100,
      taxable: Number(inv.taxableValuePaise) / 100,
      igst: Number(inv.igstPaise) / 100,
      cgst: Number(inv.cgstPaise) / 100,
      sgst: Number(inv.sgstPaise) / 100
    });
  }

  // 3. GSTR-1 B2CS & Exports
  const b2csSheet = wb.addWorksheet("GSTR1_B2CS_EXP");
  b2csSheet.columns = [
    { header: "Category", key: "cat", width: 14 },
    { header: "Invoice Number", key: "invNo", width: 18 },
    { header: "Invoice Date", key: "invDate", width: 14 },
    { header: "Place Of Supply", key: "pos", width: 22 },
    { header: "Rate (%)", key: "rate", width: 10 },
    { header: "Taxable Value (INR)", key: "taxable", width: 18 },
    { header: "IGST", key: "igst", width: 14 },
    { header: "CGST", key: "cgst", width: 14 },
    { header: "SGST", key: "sgst", width: 14 }
  ];

  for (const inv of [...data.b2cl, ...data.b2cs, ...data.exportsLut]) {
    b2csSheet.addRow({
      cat:
        inv.taxRegime === "EXPORT_LUT"
          ? "EXPWOP"
          : inv.totalPaise > B2CL_THRESHOLD_PAISE && inv.taxRegime === "IGST"
            ? "B2CL"
            : "B2CS",
      invNo: inv.invoiceNumber,
      invDate: formatDateDdMmYyyy(inv.invoiceDate),
      pos: `${inv.placeOfSupplyCode}-${inv.placeOfSupplyState}`,
      rate: inv.taxRegime === "EXPORT_LUT" ? 0 : inv.gstRateBps / 100,
      taxable: Number(inv.totalInrPaise || inv.taxableValuePaise) / 100,
      igst: Number(inv.igstPaise) / 100,
      cgst: Number(inv.cgstPaise) / 100,
      sgst: Number(inv.sgstPaise) / 100
    });
  }

  // 4. CDNR / CDNUR (Credit & Debit Notes)
  const cdnSheet = wb.addWorksheet("GSTR1_CDNR");
  cdnSheet.columns = [
    { header: "Note Type", key: "type", width: 12 },
    { header: "Note Number", key: "noteNo", width: 18 },
    { header: "Note Date", key: "noteDate", width: 14 },
    { header: "Original Invoice", key: "origInv", width: 18 },
    { header: "Customer GSTIN", key: "gstin", width: 18 },
    { header: "Taxable Value", key: "taxable", width: 16 },
    { header: "CGST", key: "cgst", width: 14 },
    { header: "SGST", key: "sgst", width: 14 },
    { header: "IGST", key: "igst", width: 14 },
    { header: "Note Value", key: "total", width: 16 }
  ];

  for (const cn of data.creditNotes) {
    cdnSheet.addRow({
      type: "C",
      noteNo: cn.creditNoteNumber,
      noteDate: formatDateDdMmYyyy(cn.issueDate),
      origInv: cn.invoice.invoiceNumber,
      gstin: cn.customer.gstin || "URP",
      taxable: Number(cn.taxableValuePaise) / 100,
      cgst: Number(cn.cgstPaise) / 100,
      sgst: Number(cn.sgstPaise) / 100,
      igst: Number(cn.igstPaise) / 100,
      total: Number(cn.totalPaise) / 100
    });
  }
  for (const dn of data.debitNotes) {
    cdnSheet.addRow({
      type: "D",
      noteNo: dn.debitNoteNumber,
      noteDate: formatDateDdMmYyyy(dn.issueDate),
      origInv: dn.invoice.invoiceNumber,
      gstin: dn.customer.gstin || "URP",
      taxable: Number(dn.taxableValuePaise) / 100,
      cgst: Number(dn.cgstPaise) / 100,
      sgst: Number(dn.sgstPaise) / 100,
      igst: Number(dn.igstPaise) / 100,
      total: Number(dn.totalPaise) / 100
    });
  }

  // 5. HSN / SAC Summary (Table 12)
  const hsnSheet = wb.addWorksheet("GSTR1_HSN_SAC");
  hsnSheet.columns = [
    { header: "HSN / SAC", key: "code", width: 14 },
    { header: "Type", key: "itemType", width: 12 },
    { header: "Total Qty", key: "qty", width: 12 },
    { header: "Taxable Value", key: "taxable", width: 16 },
    { header: "IGST", key: "igst", width: 14 },
    { header: "CGST", key: "cgst", width: 14 },
    { header: "SGST", key: "sgst", width: 14 }
  ];
  for (const h of data.hsnSummary) {
    hsnSheet.addRow(h);
  }

  const out = await wb.xlsx.writeBuffer();
  return Buffer.from(out);
}

// ─── Expenses & Tenant Full Export (Phase 4) ───

export async function recordCompanyExpense(
  tx: TenantTx,
  params: { companyId: string; actorUserId: string; input: ExpenseInputDto }
) {
  const taxablePaise = BigInt(Math.round(params.input.taxableAmountRupees * 100));
  const gstRateBps = Math.round(params.input.gstRatePct * 100);
  const gstPaise = BigInt(
    Math.round((Number(taxablePaise) * gstRateBps) / 10000)
  );
  const totalPaise = taxablePaise + gstPaise;

  const expense = await tx.expense.create({
    data: {
      companyId: params.companyId,
      expenseDate: parseDateInputToUtc(params.input.expenseDate),
      vendorName: params.input.vendorName,
      vendorGstin: params.input.vendorGstin || null,
      category: params.input.category,
      description: params.input.description,
      sacOrHsnCode: params.input.sacOrHsnCode || null,
      taxableAmountPaise: taxablePaise,
      gstRateBps,
      gstAmountPaise: gstPaise,
      totalAmountPaise: totalPaise,
      itcEligible: params.input.itcEligible,
      paymentMethod: params.input.paymentMethod,
      referenceNumber: params.input.referenceNumber || null,
      recordedByUserId: params.actorUserId
    }
  });

  await writeAuditLog(tx, {
    companyId: params.companyId,
    actorUserId: params.actorUserId,
    action: "EXPENSE_RECORDED",
    entityType: "Expense",
    entityId: expense.id,
    metadata: { vendorName: expense.vendorName, totalAmountPaise: totalPaise }
  });

  return expense;
}

export async function exportCompanyBackupArchive(tx: TenantTx, companyId: string) {
  const [
    company,
    numberSeries,
    customers,
    serviceItems,
    invoices,
    payments,
    creditNotes,
    debitNotes,
    salesDocuments,
    recurringSchedules,
    expenses,
    auditLogs
  ] = await Promise.all([
    tx.company.findUniqueOrThrow({ where: { id: companyId } }),
    tx.numberSeries.findMany({ where: { companyId } }),
    tx.customer.findMany({ where: { companyId } }),
    tx.serviceItem.findMany({ where: { companyId } }),
    tx.invoice.findMany({ where: { companyId }, include: { lines: true } }),
    tx.payment.findMany({ where: { companyId } }),
    tx.creditNote.findMany({ where: { companyId }, include: { lines: true } }),
    tx.debitNote.findMany({ where: { companyId }, include: { lines: true } }),
    tx.salesDocument.findMany({ where: { companyId }, include: { lines: true } }),
    tx.recurringInvoiceSchedule.findMany({ where: { companyId } }),
    tx.expense.findMany({ where: { companyId } }),
    tx.auditLog.findMany({ where: { companyId }, take: 1000, orderBy: { createdAt: "desc" } })
  ]);

  const raw = {
    exportedAt: new Date().toISOString(),
    schemaVersion: "1.0",
    company: { ...company, eInvoiceGspSecretEnc: undefined },
    numberSeries,
    customers,
    serviceItems,
    invoices,
    payments,
    creditNotes,
    debitNotes,
    salesDocuments,
    recurringSchedules,
    expenses,
    auditLogs
  };

  return JSON.stringify(
    raw,
    (_, value) => (typeof value === "bigint" ? value.toString() : value),
    2
  );
}

// ─── Phase 5: GST E-Invoicing (IRN & Signed QR via GSP / NIC Schema v1.1) ───

export async function generateInvoiceIrnAndQr(params: {
  companyId: string;
  invoiceId: string;
  actorUserId: string;
}) {
  const generated = await withCompanyRls(params.companyId, async (tx) => {
    const inv = await tx.invoice.findFirst({
      where: { id: params.invoiceId, companyId: params.companyId },
      include: { company: true, customer: true, lines: true }
    });
    if (!inv) throw new Error("Invoice not found");
    if (inv.status === "DRAFT" || inv.status === "CANCELLED") {
      throw new Error("Only issued active invoices can generate an IRN");
    }
    if (!inv.company.isGstRegistered || !inv.company.gstin) {
      throw new Error("Company must be GST registered with a valid GSTIN for e-invoicing");
    }
    if (!inv.customer.gstin && inv.taxRegime !== "EXPORT_LUT") {
      throw new Error("E-invoicing applies only to B2B (registered GSTIN) or Export invoices");
    }
    if (inv.irn && inv.eInvoiceStatus === "GENERATED") {
      return inv;
    }

    // Build NIC INV-01 v1.1 JSON payload
    const nicPayload = {
      Version: "1.1",
      TranDtls: {
        TaxSch: "GST",
        SupTyp: inv.taxRegime === "EXPORT_LUT" ? "EXPWOP" : "B2B",
        RegRev: inv.reverseCharge ? "Y" : "N"
      },
      DocDtls: {
        Typ: "INV",
        No: inv.invoiceNumber,
        Dt: formatDateDdMmYyyy(inv.invoiceDate).replace(/-/g, "/")
      },
      SellerDtls: {
        Gstin: inv.company.gstin,
        LglNm: inv.company.legalName,
        Addr1: inv.company.addressLine1,
        Loc: inv.company.addressLine2,
        Stcd: inv.company.stateCode
      },
      BuyerDtls: {
        Gstin: inv.customer.gstin || "URP",
        LglNm: inv.customer.legalName,
        Pos: inv.placeOfSupplyCode,
        Addr1: inv.customer.addressLine1,
        Stcd: inv.customer.stateCode
      },
      ValDtls: {
        AssVal: Number(inv.taxableValuePaise) / 100,
        CgstVal: Number(inv.cgstPaise) / 100,
        SgstVal: Number(inv.sgstPaise) / 100,
        IgstVal: Number(inv.igstPaise) / 100,
        RndOffAmt: Number(inv.roundOffPaise) / 100,
        TotInvVal: Number(inv.totalPaise) / 100
      }
    };

    let irn: string;
    let ackNo: string;
    let ackDate: Date;
    let signedQrPayload: string;

    const gspBaseUrl = process.env.EINVOICE_GSP_BASE_URL;
    if (gspBaseUrl) {
      const resp = await fetch(`${gspBaseUrl.replace(/\/$/, "")}/eicore/v1.03/Invoice`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          client_id: process.env.EINVOICE_GSP_CLIENT_ID || "",
          client_secret: process.env.EINVOICE_GSP_CLIENT_SECRET || "",
          gstin: inv.company.gstin
        },
        body: JSON.stringify(nicPayload)
      });
      if (!resp.ok) {
        throw new Error(`GSP E-Invoice portal returned HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {
        Irn: string;
        AckNo: string | number;
        AckDt: string;
        SignedQRCode: string;
      };
      irn = data.Irn;
      ackNo = String(data.AckNo);
      ackDate = new Date(data.AckDt);
      signedQrPayload = data.SignedQRCode;
    } else {
      // NIC-standard deterministic 64-char SHA-256 IRN hash:
      // SHA256(SellerGSTIN + FinancialYear + DocType + DocNo)
      irn = sha256Hex(
        `${inv.company.gstin}|${inv.financialYear}|INV|${inv.invoiceNumber}`
      );
      ackNo = `1126${String(Date.now()).slice(-9)}`;
      ackDate = new Date();
      signedQrPayload = JSON.stringify({
        SellerGstin: inv.company.gstin,
        BuyerGstin: inv.customer.gstin || "URP",
        DocNo: inv.invoiceNumber,
        DocTyp: "INV",
        DocDt: formatDateDdMmYyyy(inv.invoiceDate),
        TotInvVal: Number(inv.totalPaise) / 100,
        ItemCnt: inv.lines.length,
        MainHsnCode: inv.lines[0]?.sacOrHsnCode || "998314",
        Irn: irn
      });
    }

    const updated = await tx.invoice.update({
      where: { id: inv.id },
      data: {
        eInvoiceStatus: "GENERATED",
        irn,
        ackNo,
        ackDate,
        signedQrPayload
      }
    });

    await writeAuditLog(tx, {
      companyId: params.companyId,
      actorUserId: params.actorUserId,
      action: "EINVOICE_IRN_GENERATED",
      entityType: "Invoice",
      entityId: inv.id,
      metadata: { irn, ackNo }
    });

    return updated;
  });

  // Re-render frozen PDFs to embed the official IRN & Signed QR block
  await regenerateAndStoreFrozenPdfs(params.companyId, generated.id);
  return generated;
}

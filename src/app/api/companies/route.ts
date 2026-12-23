import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import type { Prisma } from "@prisma/client";
import { normalizePaymentMethods } from "@/lib/payment-methods";
import { prismaSystem, withCompanyRls } from "@/lib/db";
import { getIndianFinancialYear } from "@/lib/indian-format";
import {
  ACTIVE_COMPANY_COOKIE,
  ADMIN_ROLES,
  ALL_ROLES,
  getSessionMemberships,
  jsonErrorResponse,
  requireAuthenticatedUser,
  runTenantAction
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import { companyOnboardingSchema } from "@/lib/validation";
import { writeAuditLog } from "@/lib/audit";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const memberships = await getSessionMemberships(user.id);
    if (memberships.length === 0) {
      return jsonSafe({ memberships: [], activeCompany: null, numberSeries: [] });
    }
    const data = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const [company, numberSeries] = await Promise.all([
        tx.company.findUnique({ where: { id: ctx.companyId } }),
        tx.numberSeries.findMany({
          where: { companyId: ctx.companyId },
          orderBy: [{ financialYear: "desc" }, { docType: "asc" }]
        })
      ]);
      return {
        memberships: ctx.memberships,
        activeRole: ctx.role,
        activeCompany: company,
        currentCompany: company,
        numberSeries
      };
    });
    return jsonSafe(data);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const body = await req.json();
    const parsed = companyOnboardingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation error" },
        { status: 400 }
      );
    }

    const d = parsed.data;
    const stateRow = await prismaSystem.gstState.findUnique({
      where: { code: d.stateCode }
    });
    if (!stateRow) {
      return NextResponse.json({ error: "Invalid GST state code" }, { status: 400 });
    }

    const newCompanyId = crypto.randomUUID();
    const slugBase = d.legalName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 48);
    const slug = `${slugBase || "company"}-${newCompanyId.slice(0, 6)}`;
    const currentFy = getIndianFinancialYear(new Date());

    await withCompanyRls(newCompanyId, async (tx) => {
      await tx.company.create({
        data: {
          id: newCompanyId,
          slug,
          legalName: d.legalName,
          addressLine1: d.addressLine1,
          addressLine2: d.addressLine2,
          stateName: stateRow.name,
          stateCode: d.stateCode,
          isGstRegistered: d.isGstRegistered,
          gstin: d.isGstRegistered ? d.gstin || null : null,
          pan: d.pan,
          cin: d.cin || null,
          udyamNumber: d.udyamNumber || null,
          email: d.email,
          website: d.website || null,
          phone: d.phone || null,
          signingForText: d.signingForText || `For ${d.legalName}`,
          signatoryName: d.signatoryName || null,
          signatoryDesignation: d.signatoryDesignation || null,
          bankAccountName: d.bankAccountName,
          bankName: d.bankName,
          bankAccountNumber: d.bankAccountNumber,
          bankIfsc: d.bankIfsc,
          bankBranch: d.bankBranch,
          swiftCode: d.swiftCode || null,
          upiId: d.upiId || null,
          enablePaymentLink: d.enablePaymentLink,
          ...(d.paymentMethods
            ? {
                paymentMethods: normalizePaymentMethods(
                  d.paymentMethods
                ) as unknown as Prisma.InputJsonValue
              }
            : {}),
          invoicePrefix: d.invoicePrefix,
          defaultGstRateBps: Math.round(d.defaultGstRatePct * 100),
          defaultDueDays: d.defaultDueDays ?? 15,
          defaultReferenceLabel: d.defaultReferenceLabel,
          defaultTdsNote:
            d.defaultTdsNote ||
            "If TDS is deducted, please share Form 16A against our PAN.",
          lutNumber: d.lutNumber || null,
          eInvoiceNoticeAckAt: d.acknowledgeNoEInvoice ? new Date() : null,
          onboardingCompletedAt: new Date()
        }
      });

      await tx.numberSeries.create({
        data: {
          companyId: newCompanyId,
          docType: "INVOICE",
          financialYear: currentFy,
          prefix: d.invoicePrefix,
          separator: "/",
          paddingDigits: 3,
          startingNumber: d.startingInvoiceNumber,
          nextNumber: d.startingInvoiceNumber
        }
      });

      const now = new Date();
      const end = new Date(now);
      end.setMonth(end.getMonth() + 1);
      await tx.companySubscription.create({
        data: {
          companyId: newCompanyId,
          plan: "STARTER",
          status: "TRIALING",
          billingCycle: "MONTHLY",
          pricePaise: 99900n,
          seatLimit: 3,
          invoicesPerMonthLimit: 100,
          currentPeriodStart: now,
          currentPeriodEnd: end
        }
      });

      await writeAuditLog(tx, {
        companyId: newCompanyId,
        actorUserId: user.id,
        action: "COMPANY_ONBOARDED",
        entityType: "Company",
        entityId: newCompanyId,
        metadata: { legalName: d.legalName }
      });
    });

    await prismaSystem.membership.create({
      data: {
        companyId: newCompanyId,
        userId: user.id,
        role: "OWNER",
        isActive: true
      }
    });

    const isHttps = (req.headers.get("x-forwarded-proto") || req.nextUrl.protocol).includes("https");
    const resp = NextResponse.json({ ok: true, companyId: newCompanyId }, { status: 201 });
    resp.cookies.set(ACTIVE_COMPANY_COOKIE, newCompanyId, {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      secure: isHttps,
      maxAge: 60 * 60 * 24 * 30
    });
    return resp;
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();

    // Switch active company workspace
    if (body && typeof body === "object" && "switchCompanyId" in body) {
      const user = await requireAuthenticatedUser();
      const memberships = await getSessionMemberships(user.id);
      const target = memberships.find((m) => m.companyId === body.switchCompanyId);
      if (!target) {
        return NextResponse.json({ error: "Access denied" }, { status: 403 });
      }
      const isHttps = (req.headers.get("x-forwarded-proto") || req.nextUrl.protocol).includes("https");
      const resp = NextResponse.json({ ok: true, companyId: target.companyId });
      resp.cookies.set(ACTIVE_COMPANY_COOKIE, target.companyId, {
        httpOnly: true,
        sameSite: "lax",
        path: "/",
        secure: isHttps,
        maxAge: 60 * 60 * 24 * 30
      });
      return resp;
    }

    // Update current company profile & starting number series
    const parsed = companyOnboardingSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Validation error" },
        { status: 400 }
      );
    }
    const d = parsed.data;
    const stateRow = await prismaSystem.gstState.findUnique({
      where: { code: d.stateCode }
    });
    if (!stateRow) {
      return NextResponse.json({ error: "Invalid state code" }, { status: 400 });
    }

    const updated = await runTenantAction(ADMIN_ROLES, async (ctx, tx) => {
      const comp = await tx.company.update({
        where: { id: ctx.companyId },
        data: {
          legalName: d.legalName,
          addressLine1: d.addressLine1,
          addressLine2: d.addressLine2,
          stateName: stateRow.name,
          stateCode: d.stateCode,
          isGstRegistered: d.isGstRegistered,
          gstin: d.isGstRegistered ? d.gstin || null : null,
          pan: d.pan,
          cin: d.cin || null,
          udyamNumber: d.udyamNumber || null,
          email: d.email,
          website: d.website || null,
          phone: d.phone || null,
          signingForText: d.signingForText,
          signatoryName: d.signatoryName || null,
          signatoryDesignation: d.signatoryDesignation || null,
          bankAccountName: d.bankAccountName,
          bankName: d.bankName,
          bankAccountNumber: d.bankAccountNumber,
          bankIfsc: d.bankIfsc,
          bankBranch: d.bankBranch,
          swiftCode: d.swiftCode || null,
          upiId: d.upiId || null,
          enablePaymentLink: d.enablePaymentLink,
          ...(d.paymentMethods
            ? {
                paymentMethods: normalizePaymentMethods(
                  d.paymentMethods
                ) as unknown as Prisma.InputJsonValue
              }
            : {}),
          invoicePrefix: d.invoicePrefix,
          defaultGstRateBps: Math.round(d.defaultGstRatePct * 100),
          defaultDueDays: d.defaultDueDays ?? null,
          defaultReferenceLabel: d.defaultReferenceLabel,
          defaultTdsNote:
            d.defaultTdsNote ||
            "If TDS is deducted, please share Form 16A against our PAN.",
          lutNumber: d.lutNumber || null
        }
      });

      const currentFy = getIndianFinancialYear(new Date());
      const existingSeries = await tx.numberSeries.findUnique({
        where: {
          companyId_docType_financialYear: {
            companyId: ctx.companyId,
            docType: "INVOICE",
            financialYear: currentFy
          }
        }
      });

      if (existingSeries) {
        await tx.numberSeries.update({
          where: { id: existingSeries.id },
          data: {
            prefix: d.invoicePrefix,
            startingNumber: d.startingInvoiceNumber,
            nextNumber: Math.max(existingSeries.nextNumber, d.startingInvoiceNumber)
          }
        });
      } else {
        await tx.numberSeries.create({
          data: {
            companyId: ctx.companyId,
            docType: "INVOICE",
            financialYear: currentFy,
            prefix: d.invoicePrefix,
            startingNumber: d.startingInvoiceNumber,
            nextNumber: d.startingInvoiceNumber
          }
        });
      }

      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "COMPANY_PROFILE_UPDATED",
        entityType: "Company",
        entityId: ctx.companyId,
        metadata: { legalName: comp.legalName }
      });

      return comp;
    });

    return jsonSafe({ ok: true, company: updated });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

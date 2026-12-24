import { NextRequest, NextResponse } from "next/server";
import { InvoiceStatus } from "@prisma/client";
import { parseDateInputToUtc } from "@/lib/indian-format";
import {
  ALL_ROLES,
  jsonErrorResponse,
  runTenantAction,
  WRITE_ROLES
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import { saveDraftInvoice } from "@/lib/services/invoice-service";
import { invoiceInputSchema } from "@/lib/validation";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const q = (sp.get("q") || "").trim();
    const rawStatus = (sp.get("status") || "").trim();
    const status = (Object.values(InvoiceStatus) as string[]).includes(rawStatus)
      ? (rawStatus as InvoiceStatus)
      : "";
    const fromStr = sp.get("from");
    const toStr = sp.get("to");

    const invoices = await runTenantAction(ALL_ROLES, (ctx, tx) =>
      tx.invoice.findMany({
        where: {
          companyId: ctx.companyId,
          ...(status ? { status } : {}),
          ...(fromStr || toStr
            ? {
                invoiceDate: {
                  ...(fromStr ? { gte: parseDateInputToUtc(fromStr) } : {}),
                  ...(toStr ? { lte: parseDateInputToUtc(toStr) } : {})
                }
              }
            : {}),
          ...(q
            ? {
                OR: [
                  { invoiceNumber: { contains: q, mode: "insensitive" } },
                  { poNumber: { contains: q, mode: "insensitive" } },
                  { projectName: { contains: q, mode: "insensitive" } },
                  { customer: { legalName: { contains: q, mode: "insensitive" } } }
                ]
              }
            : {})
        },
        include: {
          customer: {
            select: { id: true, legalName: true, stateName: true, email: true, phone: true }
          },
          lines: { orderBy: { lineNumber: "asc" } }
        },
        orderBy: [{ invoiceDate: "desc" }, { createdAt: "desc" }]
      })
    );

    return jsonSafe({ invoices });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = invoiceInputSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid invoice payload" },
        { status: 400 }
      );
    }

    const created = await runTenantAction(WRITE_ROLES, (ctx, tx) =>
      saveDraftInvoice(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        input: parsed.data
      })
    );

    return jsonSafe({ invoice: created }, 201);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

import { NextRequest, NextResponse } from "next/server";
import {
  formatDateDdMmYyyy,
  formatIndianMoneyPaise,
  parseDateInputToUtc
} from "@/lib/indian-format";
import { ALL_ROLES, jsonErrorResponse, runTenantAction } from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import {
  buildGstr1AndSalesRegisterData,
  generateGstr1WorkbookBuffer
} from "@/lib/services/business-service";

export async function GET(req: NextRequest) {
  try {
    const sp = req.nextUrl.searchParams;
    const now = new Date();
    const defaultFrom = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const fromDate = sp.get("from") ? parseDateInputToUtc(sp.get("from")!) : defaultFrom;
    const toDate = sp.get("to") ? parseDateInputToUtc(sp.get("to")!) : now;
    const format = sp.get("format") || "json";

    if (format === "xlsx") {
      const buf = await runTenantAction(ALL_ROLES, (ctx, tx) =>
        generateGstr1WorkbookBuffer(tx, {
          companyId: ctx.companyId,
          fromDate,
          toDate
        })
      );
      return new NextResponse(new Uint8Array(buf), {
        status: 200,
        headers: {
          "Content-Type":
            "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          "Content-Disposition": `attachment; filename="GSTR1-SalesRegister-${formatDateDdMmYyyy(fromDate)}-to-${formatDateDdMmYyyy(toDate)}.xlsx"`
        }
      });
    }

    const data = await runTenantAction(ALL_ROLES, (ctx, tx) =>
      buildGstr1AndSalesRegisterData(tx, {
        companyId: ctx.companyId,
        fromDate,
        toDate
      })
    );

    if (format === "csv") {
      const rows = [
        [
          "Invoice No",
          "Invoice Date",
          "Status",
          "Customer",
          "GSTIN",
          "Place of Supply",
          "Regime",
          "Taxable",
          "CGST",
          "SGST",
          "IGST",
          "Total"
        ],
        ...data.allInvoices.map((i) => [
          i.invoiceNumber || "",
          formatDateDdMmYyyy(i.invoiceDate),
          i.status,
          `"${i.customer.legalName.replace(/"/g, '""')}"`,
          i.customer.gstin || "URP",
          `${i.placeOfSupplyCode}-${i.placeOfSupplyState}`,
          i.taxRegime,
          formatIndianMoneyPaise(i.taxableValuePaise),
          formatIndianMoneyPaise(i.cgstPaise),
          formatIndianMoneyPaise(i.sgstPaise),
          formatIndianMoneyPaise(i.igstPaise),
          formatIndianMoneyPaise(i.totalPaise)
        ])
      ];
      return new NextResponse(rows.map((r) => r.join(",")).join("\n"), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="SalesRegister-${formatDateDdMmYyyy(fromDate)}.csv"`
        }
      });
    }

    return jsonSafe({
      summary: {
        totalInvoices: data.allInvoices.length,
        b2bCount: data.b2b.length,
        b2clCount: data.b2cl.length,
        b2csCount: data.b2cs.length,
        exportsCount: data.exportsLut.length,
        creditNotesCount: data.creditNotes.length,
        debitNotesCount: data.debitNotes.length,
        taxableTotalPaise: data.activeInvoices.reduce(
          (s, i) => s + i.taxableValuePaise,
          0n
        ),
        cgstTotalPaise: data.activeInvoices.reduce((s, i) => s + i.cgstPaise, 0n),
        sgstTotalPaise: data.activeInvoices.reduce((s, i) => s + i.sgstPaise, 0n),
        igstTotalPaise: data.activeInvoices.reduce((s, i) => s + i.igstPaise, 0n),
        invoiceTotalPaise: data.activeInvoices.reduce((s, i) => s + i.totalPaise, 0n)
      },
      hsnSummary: data.hsnSummary,
      invoices: data.allInvoices
    });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

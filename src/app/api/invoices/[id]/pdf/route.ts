import { NextRequest, NextResponse } from "next/server";
import type { CopyLabel, InvoiceRenderModel } from "@/lib/pdf/invoice-template-model";
import { renderInvoicePdfBuffer } from "@/lib/pdf/pdf-renderer";
import { ALL_ROLES, jsonErrorResponse, runTenantAction } from "@/lib/rbac";
import { buildRenderModelFromInvoiceRecord } from "@/lib/services/invoice-service";
import { getPrivateObjectBuffer } from "@/lib/storage";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const copyParam = (req.nextUrl.searchParams.get("copy") || "").toLowerCase();
    const isDuplicate = copyParam === "duplicate" || copyParam.startsWith("dup");
    const copyLabel: CopyLabel = isDuplicate
      ? "DUPLICATE FOR SUPPLIER"
      : "ORIGINAL FOR RECIPIENT";

    const lookup = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const inv = await tx.invoice.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!inv) {
        throw new Error("Invoice not found");
      }

      const storedKey = isDuplicate ? inv.duplicatePdfKey : inv.originalPdfKey;
      const filename = `${(inv.invoiceNumber || "DRAFT").replace(/[^A-Za-z0-9_-]/g, "_")}-${isDuplicate ? "DUPLICATE" : "ORIGINAL"}.pdf`;
      const model = await buildRenderModelFromInvoiceRecord(
        tx,
        inv.id,
        ctx.companyId,
        copyLabel
      );
      return {
        isIssued: inv.status !== "DRAFT",
        storedKey,
        filename,
        model
      };
    });

    let pdfBytes: Buffer | null = null;
    if (lookup.isIssued && lookup.storedKey) {
      try {
        pdfBytes = await getPrivateObjectBuffer(lookup.storedKey);
      } catch {
        pdfBytes = null;
      }
    }
    if (!pdfBytes) {
      pdfBytes = await renderInvoicePdfBuffer(lookup.model as InvoiceRenderModel);
    }

    const download = req.nextUrl.searchParams.get("download") === "1";
    return new NextResponse(new Uint8Array(pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${lookup.filename}"`,
        "Cache-Control": "private, no-store"
      }
    });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

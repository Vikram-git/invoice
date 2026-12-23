import { NextRequest, NextResponse } from "next/server";
import type { CopyLabel } from "@/lib/pdf/invoice-template-model";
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
    const copyParam = req.nextUrl.searchParams.get("copy");
    const isDuplicate = copyParam === "duplicate";
    const copyLabel: CopyLabel = isDuplicate
      ? "DUPLICATE FOR SUPPLIER"
      : "ORIGINAL FOR RECIPIENT";

    const resolved = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const inv = await tx.invoice.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!inv) {
        throw new Error("Invoice not found");
      }

      const storedKey = isDuplicate ? inv.duplicatePdfKey : inv.originalPdfKey;
      if (inv.status !== "DRAFT" && storedKey) {
        try {
          const frozenBytes = await getPrivateObjectBuffer(storedKey);
          return {
            pdfBytes: frozenBytes,
            filename: `${(inv.invoiceNumber || inv.id).replace(/[^A-Za-z0-9_-]/g, "_")}-${isDuplicate ? "DUPLICATE" : "ORIGINAL"}.pdf`
          };
        } catch {
          // Fall through to render from frozen snapshot
        }
      }

      const model = await buildRenderModelFromInvoiceRecord(
        tx,
        inv.id,
        ctx.companyId,
        copyLabel
      );
      const pdfBytes = await renderInvoicePdfBuffer(model);
      return {
        pdfBytes,
        filename: `${(inv.invoiceNumber || "DRAFT").replace(/[^A-Za-z0-9_-]/g, "_")}-${isDuplicate ? "DUPLICATE" : "ORIGINAL"}.pdf`
      };
    });

    const download = req.nextUrl.searchParams.get("download") === "1";
    return new NextResponse(new Uint8Array(resolved.pdfBytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${resolved.filename}"`,
        "Cache-Control": "private, no-store"
      }
    });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

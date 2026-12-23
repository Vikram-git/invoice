import { NextRequest, NextResponse } from "next/server";
import { renderInvoicePdfBuffer } from "@/lib/pdf/pdf-renderer";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { resolveCustomerShareToken } from "@/lib/services/automation-service";
import { getPrivateObjectBuffer } from "@/lib/storage";

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`sharepdf:${ip}`, 30, 5 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const { token } = await context.params;
  const resolved = await resolveCustomerShareToken(token);
  if (!resolved) {
    return NextResponse.json(
      { error: "Share link has expired or been revoked" },
      { status: 404 }
    );
  }

  let pdfBytes: Buffer;
  if (resolved.invoice.originalPdfKey) {
    try {
      pdfBytes = await getPrivateObjectBuffer(resolved.invoice.originalPdfKey);
    } catch {
      pdfBytes = await renderInvoicePdfBuffer(resolved.renderModel);
    }
  } else {
    pdfBytes = await renderInvoicePdfBuffer(resolved.renderModel);
  }

  const filename = `${(resolved.invoice.invoiceNumber || "Invoice").replace(/[^A-Za-z0-9_-]/g, "_")}.pdf`;
  return new NextResponse(new Uint8Array(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store"
    }
  });
}

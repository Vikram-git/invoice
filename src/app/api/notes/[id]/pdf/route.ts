import { NextRequest, NextResponse } from "next/server";
import { ALL_ROLES, jsonErrorResponse, runTenantAction } from "@/lib/rbac";
import { getPrivateObjectBuffer } from "@/lib/storage";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const type = req.nextUrl.searchParams.get("type") || "CREDIT";

    return await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      if (type === "DEBIT") {
        const dn = await tx.debitNote.findFirst({
          where: { id, companyId: ctx.companyId }
        });
        if (!dn || !dn.pdfStorageKey) {
          return NextResponse.json({ error: "Debit Note PDF not found" }, { status: 404 });
        }
        const bytes = await getPrivateObjectBuffer(dn.pdfStorageKey);
        const name = (dn.debitNoteNumber || "DebitNote").replace(/\//g, "-");
        return new NextResponse(new Uint8Array(bytes), {
          headers: {
            "Content-Type": "application/pdf",
            "Content-Disposition": `attachment; filename="${name}.pdf"`
          }
        });
      }

      const cn = await tx.creditNote.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!cn || !cn.pdfStorageKey) {
        return NextResponse.json({ error: "Credit Note PDF not found" }, { status: 404 });
      }
      const bytes = await getPrivateObjectBuffer(cn.pdfStorageKey);
      const name = (cn.creditNoteNumber || "CreditNote").replace(/\//g, "-");
      return new NextResponse(new Uint8Array(bytes), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${name}.pdf"`
        }
      });
    });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

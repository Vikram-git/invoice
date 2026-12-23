import { NextRequest, NextResponse } from "next/server";
import { ALL_ROLES, jsonErrorResponse, runTenantAction } from "@/lib/rbac";
import { getPrivateObjectBuffer } from "@/lib/storage";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    return await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const doc = await tx.salesDocument.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!doc || !doc.pdfStorageKey) {
        return NextResponse.json({ error: "Document PDF not found" }, { status: 404 });
      }
      const bytes = await getPrivateObjectBuffer(doc.pdfStorageKey);
      const name = (doc.documentNumber || doc.docType).replace(/\//g, "-");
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

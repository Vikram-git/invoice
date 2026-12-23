import { NextRequest, NextResponse } from "next/server";
import { ADMIN_ROLES, jsonErrorResponse, runTenantAction } from "@/lib/rbac";
import { putPrivateObject, validateUploadedImageBuffer } from "@/lib/storage";
import { writeAuditLog } from "@/lib/audit";

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const kind = String(formData.get("kind") || "logo"); // "logo" | "signature"
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Image file is required" }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const validated = validateUploadedImageBuffer(bytes, 2 * 1024 * 1024);

    const result = await runTenantAction(ADMIN_ROLES, async (ctx, tx) => {
      const storageKey = await putPrivateObject({
        key: `companies/${ctx.companyId}/branding/${kind}-${Date.now()}.${validated.ext}`,
        body: bytes,
        contentType: validated.mime
      });

      await tx.company.update({
        where: { id: ctx.companyId },
        data:
          kind === "signature"
            ? { signatureStorageKey: storageKey }
            : { logoStorageKey: storageKey }
      });

      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: kind === "signature" ? "SIGNATURE_UPLOADED" : "LOGO_UPLOADED",
        entityType: "Company",
        entityId: ctx.companyId
      });

      return { storageKey };
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

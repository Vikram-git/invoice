import { NextResponse } from "next/server";
import { ADMIN_ROLES, jsonErrorResponse, runTenantAction } from "@/lib/rbac";
import { exportCompanyBackupArchive } from "@/lib/services/business-service";
import { writeAuditLog } from "@/lib/audit";

export async function GET() {
  try {
    const archiveJson = await runTenantAction(ADMIN_ROLES, async (ctx, tx) => {
      const json = await exportCompanyBackupArchive(tx, ctx.companyId);
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "COMPANY_DATA_BACKUP_EXPORTED",
        entityType: "Company",
        entityId: ctx.companyId
      });
      return json;
    });

    return new NextResponse(archiveJson, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="company-backup-${new Date().toISOString().slice(0, 10)}.json"`
      }
    });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

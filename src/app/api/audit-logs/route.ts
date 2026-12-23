import { ALL_ROLES, jsonErrorResponse, runTenantAction } from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";

export async function GET() {
  try {
    const logs = await runTenantAction(ALL_ROLES, (ctx, tx) =>
      tx.auditLog.findMany({
        where: { companyId: ctx.companyId },
        include: {
          actor: { select: { name: true, email: true } }
        },
        orderBy: { createdAt: "desc" },
        take: 150
      })
    );
    return jsonSafe({ logs });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

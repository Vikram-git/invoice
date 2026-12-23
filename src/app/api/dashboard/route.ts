import { ALL_ROLES, jsonErrorResponse, runTenantAction } from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import { getMoneyDashboardMetrics } from "@/lib/services/money-service";

export async function GET() {
  try {
    const data = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const [metrics, recentInvoices, recentPayments] = await Promise.all([
        getMoneyDashboardMetrics(tx, ctx.companyId),
        tx.invoice.findMany({
          where: { companyId: ctx.companyId },
          include: { customer: { select: { legalName: true } } },
          orderBy: { createdAt: "desc" },
          take: 8
        }),
        tx.payment.findMany({
          where: { companyId: ctx.companyId, isVoided: false },
          include: {
            invoice: {
              select: {
                invoiceNumber: true,
                customer: { select: { legalName: true } }
              }
            }
          },
          orderBy: { paymentDate: "desc" },
          take: 6
        })
      ]);
      return { metrics, recentInvoices, recentPayments };
    });
    return jsonSafe(data);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

import Link from "next/link";
import { ALL_ROLES, runTenantAction } from "@/lib/rbac";
import { getMoneyDashboardMetrics } from "@/lib/services/money-service";
import { formatDateDdMmYyyy, formatIndianMoneyPaise } from "@/lib/indian-format";
import { Card, StatusBadge } from "@/components/ui/primitives";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const data = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
    const [company, metrics, recentInvoices, creditNotesCount] = await Promise.all([
      tx.company.findUniqueOrThrow({ where: { id: ctx.companyId } }),
      getMoneyDashboardMetrics(tx, ctx.companyId),
      tx.invoice.findMany({
        where: { companyId: ctx.companyId },
        include: { customer: { select: { legalName: true } } },
        orderBy: { createdAt: "desc" },
        take: 8
      }),
      tx.creditNote.count({ where: { companyId: ctx.companyId, status: "ISSUED" } })
    ]);
    return { company, metrics, recentInvoices, creditNotesCount };
  });

  const { company, metrics, recentInvoices, creditNotesCount } = data;

  const kpis = [
    {
      label: "Total Billed (Active)",
      value: formatIndianMoneyPaise(metrics.totalBilledPaise, { showCurrencySymbol: true }),
      sub: `${metrics.invoiceCount} issued invoices`
    },
    {
      label: "Cash Received",
      value: formatIndianMoneyPaise(metrics.totalReceivedPaise, { showCurrencySymbol: true }),
      sub: `TDS withheld: ${formatIndianMoneyPaise(metrics.totalTdsPaise, { showCurrencySymbol: true })}`
    },
    {
      label: "Outstanding Receivables",
      value: formatIndianMoneyPaise(metrics.totalOutstandingPaise, { showCurrencySymbol: true }),
      sub: `${creditNotesCount} credit notes adjusted`
    },
    {
      label: "Overdue Balance",
      value: formatIndianMoneyPaise(metrics.totalOverduePaise, { showCurrencySymbol: true }),
      sub: "Past invoice due date",
      alert: metrics.totalOverduePaise > 0n
    }
  ];

  const ageingBuckets = [
    { label: "Not Yet Due", val: metrics.ageing.currentPaise },
    { label: "1 – 30 Days Overdue", val: metrics.ageing.days1To30Paise },
    { label: "31 – 60 Days Overdue", val: metrics.ageing.days31To60Paise },
    { label: "61 – 90 Days Overdue", val: metrics.ageing.days61To90Paise },
    { label: "90+ Days Overdue", val: metrics.ageing.daysOver90Paise }
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
            {company.stateName} ({company.stateCode}) ·{" "}
            {company.isGstRegistered ? `GSTIN ${company.gstin}` : "Unregistered"}
          </div>
          <h1 className="text-2xl font-bold text-[#0A2540]">{company.legalName}</h1>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/customers"
            className="rounded-md border border-[#C9D3DF] bg-white px-3.5 py-2 text-xs font-semibold text-[#0A2540] hover:bg-[#F4F6F9]"
          >
            Customers
          </Link>
          <Link
            href="/invoices/new"
            className="rounded-md bg-[#14B39A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#119a84]"
          >
            + Create Invoice
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <Card key={k.label} className="p-4">
            <div className="text-xs font-semibold text-[#5A6B80]">{k.label}</div>
            <div
              className={`mt-1.5 text-2xl font-bold ${
                k.alert ? "text-red-600" : "text-[#0A2540]"
              }`}
            >
              {k.value}
            </div>
            <div className="mt-1 text-[11px] text-[#5A6B80]">{k.sub}</div>
          </Card>
        ))}
      </div>

      <Card className="p-5">
        <h2 className="text-sm font-bold text-[#0A2540] mb-3">
          Receivables Ageing Summary
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {ageingBuckets.map((b) => (
            <div
              key={b.label}
              className="rounded-md border border-[#C9D3DF] bg-[#F4F6F9] p-3"
            >
              <div className="text-[11px] font-medium text-[#5A6B80]">{b.label}</div>
              <div className="mt-1 text-sm font-bold text-[#0A2540]">
                {formatIndianMoneyPaise(b.val, { showCurrencySymbol: true })}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#C9D3DF] flex items-center justify-between">
          <h2 className="text-sm font-bold text-[#0A2540]">Recent Invoices</h2>
          <Link href="/invoices" className="text-xs font-semibold text-[#14B39A] hover:underline">
            View full history →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F4F6F9] text-[#5A6B80] border-b border-[#C9D3DF]">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Invoice No.</th>
                <th className="px-4 py-2.5 font-semibold">Date</th>
                <th className="px-4 py-2.5 font-semibold">Customer</th>
                <th className="px-4 py-2.5 font-semibold">Status</th>
                <th className="px-4 py-2.5 font-semibold text-right">Total</th>
                <th className="px-4 py-2.5 font-semibold text-right">Balance Due</th>
                <th className="px-4 py-2.5 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#C9D3DF]">
              {recentInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[#5A6B80]">
                    No invoices yet. Click &ldquo;+ Create Invoice&rdquo; to issue your first invoice.
                  </td>
                </tr>
              ) : (
                recentInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-[#F4F6F9]/60">
                    <td className="px-4 py-2.5 font-semibold text-[#0A2540]">
                      {inv.invoiceNumber || "DRAFT"}
                    </td>
                    <td className="px-4 py-2.5 text-[#5A6B80]">
                      {formatDateDdMmYyyy(inv.invoiceDate)}
                    </td>
                    <td className="px-4 py-2.5">{inv.customer.legalName}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={inv.status} />
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium">
                      {formatIndianMoneyPaise(inv.totalPaise, {
                        showCurrencySymbol: true,
                        currencyCode: inv.currencyCode
                      })}
                    </td>
                    <td className="px-4 py-2.5 text-right font-medium">
                      {formatIndianMoneyPaise(inv.balanceDuePaise, {
                        showCurrencySymbol: true,
                        currencyCode: inv.currencyCode
                      })}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Link
                        href={`/invoices/${inv.id}`}
                        className="font-semibold text-[#14B39A] hover:underline"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

import { notFound } from "next/navigation";
import { resolveCustomerShareToken } from "@/lib/services/automation-service";
import { InvoicePaperPreview } from "@/components/invoice-paper-preview";
import { StatusBadge } from "@/components/ui/primitives";
import { formatDateDdMmYyyy, formatIndianMoneyPaise } from "@/lib/indian-format";

export const dynamic = "force-dynamic";

export default async function PublicShareInvoicePage({
  params
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const resolved = await resolveCustomerShareToken(token);
  if (!resolved) {
    notFound();
  }

  const { invoice, renderModel, upiUri, upiQrDataUri, share } = resolved;

  return (
    <main className="min-h-screen bg-[#F4F6F9] py-8 px-4 print:bg-white print:p-0">
      <div className="mx-auto max-w-[850px] space-y-4">
        <div className="no-print rounded-lg border border-[#C9D3DF] bg-white p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-bold text-base text-[#0A2540]">
                Invoice {invoice.invoiceNumber}
              </h1>
              <StatusBadge status={invoice.status} />
            </div>
            <p className="text-xs text-[#5A6B80] mt-0.5">
              Balance due:{" "}
              <strong className="text-[#0A2540]">
                {formatIndianMoneyPaise(invoice.balanceDuePaise, {
                  showCurrencySymbol: true,
                  currencyCode: invoice.currencyCode
                })}
              </strong>{" "}
              · Secure link valid until {formatDateDdMmYyyy(share.expiresAt)}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <a
              href={`/api/public/share/${encodeURIComponent(token)}/pdf`}
              className="rounded-md bg-[#0A2540] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A2540]/90"
            >
              Download PDF
            </a>
          </div>
        </div>

        {upiUri && upiQrDataUri && (
          <div className="no-print rounded-lg border border-[#14B39A]/40 bg-white p-4 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-bold uppercase tracking-wide text-[#14B39A]">
                Instant UPI Payment
              </div>
              <p className="text-sm font-semibold text-[#0A2540] mt-0.5">
                Scan with any UPI app or tap to pay{" "}
                {formatIndianMoneyPaise(invoice.balanceDuePaise, {
                  showCurrencySymbol: true
                })}
              </p>
              <a
                href={upiUri}
                className="mt-2 inline-block rounded bg-[#14B39A] px-3 py-1.5 text-xs font-semibold text-white"
              >
                Open UPI App
              </a>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={upiQrDataUri}
              alt="UPI Payment QR"
              className="h-24 w-24 border border-[#C9D3DF] rounded p-1"
            />
          </div>
        )}

        <InvoicePaperPreview model={renderModel} />
      </div>
    </main>
  );
}

"use client";

import type { InvoiceRenderModel } from "@/lib/pdf/invoice-template-model";
import { INVOICE_SHEET_CSS, renderInvoiceBodyMarkup } from "@/lib/pdf/invoice-html";

export function InvoicePaperPreview({
  model,
  compact = false
}: {
  model: InvoiceRenderModel;
  compact?: boolean;
}) {
  const htmlMarkup = renderInvoiceBodyMarkup(model);

  return (
    <div className="w-full overflow-x-auto">
      <style dangerouslySetInnerHTML={{ __html: INVOICE_SHEET_CSS }} />
      <div
        className={`mx-auto bg-white border border-[#C9D3DF] print:border-0 print:p-0 ${
          compact ? "p-4 max-w-[820px]" : "p-6 sm:p-8 max-w-[850px]"
        }`}
        style={{ minWidth: "740px" }}
        dangerouslySetInnerHTML={{ __html: htmlMarkup }}
      />
    </div>
  );
}

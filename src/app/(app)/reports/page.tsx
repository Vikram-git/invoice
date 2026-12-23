"use client";

import { useCallback, useEffect, useState } from "react";
import { Card, Input, Label } from "@/components/ui/primitives";
import { DatabaseBackup, Download, FileSpreadsheet } from "lucide-react";

interface GstrSummary {
  counts: {
    salesRegister: number;
    b2b: number;
    b2cl: number;
    b2cs: number;
    exp: number;
    cdnr: number;
    hsn: number;
  };
}

export default function ReportsPage() {
  const now = new Date();
  const firstOfFy =
    now.getUTCMonth() + 1 >= 4
      ? `${now.getUTCFullYear()}-04-01`
      : `${now.getUTCFullYear() - 1}-04-01`;

  const [from, setFrom] = useState(firstOfFy);
  const [to, setTo] = useState(now.toISOString().slice(0, 10));
  const [summary, setSummary] = useState<GstrSummary["counts"] | null>(null);

  const loadSummary = useCallback(async () => {
    const res = await fetch(
      `/api/reports/gstr1?format=json&from=${from}&to=${to}`
    );
    const data = (await res.json()) as GstrSummary;
    if (data.counts) setSummary(data.counts);
  }, [from, to]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#0A2540]">
          GST Return Prep (GSTR-1), Sales Register &amp; Tenant Backup
        </h1>
        <p className="text-xs text-[#5A6B80]">
          Export multi-sheet GSTR-1 workbooks (B2B, B2CL, B2CS, Exports, Credit/Debit Notes, SAC/HSN Table 12) for your CA or GST portal offline tool.
        </p>
      </div>

      <Card className="p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <Label>Period Start</Label>
            <Input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div>
            <Label>Period End</Label>
            <Input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <a
            href={`/api/reports/gstr1?format=xlsx&from=${from}&to=${to}`}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-[#14B39A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#119a84] h-9"
          >
            <FileSpreadsheet className="h-4 w-4" /> Download GSTR-1 (.xlsx)
          </a>
          <a
            href={`/api/reports/gstr1?format=csv&from=${from}&to=${to}`}
            className="inline-flex items-center justify-center gap-1.5 rounded-md border border-[#C9D3DF] bg-white px-4 py-2 text-xs font-semibold text-[#0A2540] hover:bg-[#F4F6F9] h-9"
          >
            <Download className="h-4 w-4" /> Sales Register (.csv)
          </a>
        </div>

        {summary && (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 pt-2">
            {[
              { label: "B2B Invoices", val: summary.b2b },
              { label: "B2CL (>₹2.5L Inter-state)", val: summary.b2cl },
              { label: "B2CS Summary Rows", val: summary.b2cs },
              { label: "Export (EXP)", val: summary.exp },
              { label: "Credit/Debit Notes", val: summary.cdnr },
              { label: "SAC/HSN Summary (T12)", val: summary.hsn }
            ].map((b) => (
              <div
                key={b.label}
                className="rounded border border-[#C9D3DF] bg-[#F4F6F9] p-3"
              >
                <div className="text-[11px] text-[#5A6B80]">{b.label}</div>
                <div className="mt-1 text-lg font-bold text-[#0A2540]">
                  {b.val}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-bold text-[#0A2540]">
            Complete Tenant Data Portability &amp; Backup
          </h2>
          <p className="text-xs text-[#5A6B80] mt-0.5">
            Download a complete JSON snapshot of your company settings, customers, catalogue, invoices, payments, notes, expenses, and audit logs.
          </p>
        </div>
        <a
          href="/api/reports/backup"
          className="inline-flex items-center gap-2 rounded-md bg-[#0A2540] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0A2540]/90"
        >
          <DatabaseBackup className="h-4 w-4" /> Export Full Company Backup (.json)
        </a>
      </Card>
    </div>
  );
}

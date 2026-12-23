"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label, SelectNative, StatusBadge } from "@/components/ui/primitives";
import { ArrowRight, Download, Plus } from "lucide-react";

interface QuoteRow {
  id: string;
  docType: "QUOTATION" | "PROFORMA";
  documentNumber: string | null;
  status: string;
  issueDate: string;
  totalPaise: string;
  convertedInvoiceId: string | null;
  customer: { legalName: string };
}

interface CustomerOpt {
  id: string;
  legalName: string;
  defaultPlaceOfSupplyCode: string;
}

export default function QuotesPage() {
  const router = useRouter();
  const [docs, setDocs] = useState<QuoteRow[]>([]);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [showAdd, setShowAdd] = useState(false);

  const [form, setForm] = useState({
    docType: "QUOTATION" as "QUOTATION" | "PROFORMA",
    customerId: "",
    issueDate: new Date().toISOString().slice(0, 10),
    projectName: "",
    placeOfSupplyCode: "27",
    gstRatePct: 18,
    description: "AI advisory & discovery milestone",
    sacOrHsnCode: "998314",
    quantity: 1,
    unitRateRupees: 150000
  });

  const loadData = useCallback(async () => {
    const [qRes, cRes] = await Promise.all([
      fetch("/api/quotes"),
      fetch("/api/customers")
    ]);
    const qData = (await qRes.json()) as { documents?: QuoteRow[] };
    const cData = (await cRes.json()) as { customers?: CustomerOpt[] };
    const custList = cData.customers || [];
    setDocs(qData.documents || []);
    setCustomers(custList);
    if (custList[0]) {
      setForm((prev) => ({
        ...prev,
        customerId: prev.customerId || custList[0]!.id,
        placeOfSupplyCode: custList[0]!.defaultPlaceOfSupplyCode
      }));
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        docType: form.docType,
        customerId: form.customerId,
        issueDate: form.issueDate,
        projectName: form.projectName,
        placeOfSupplyCode: form.placeOfSupplyCode,
        gstRatePct: form.gstRatePct,
        lines: [
          {
            description: form.description,
            sacOrHsnCode: form.sacOrHsnCode,
            quantity: form.quantity,
            unitRateRupees: form.unitRateRupees
          }
        ]
      })
    });
    if (res.ok) {
      setShowAdd(false);
      await loadData();
    }
  }

  async function convertToInvoice(salesDocumentId: string) {
    const res = await fetch("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "convert", salesDocumentId })
    });
    const data = (await res.json()) as { invoice?: { id: string } };
    if (res.ok && data.invoice) {
      router.push(`/invoices/${data.invoice.id}/edit`);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#0A2540]">
            Quotations &amp; Proforma Invoices
          </h1>
          <p className="text-xs text-[#5A6B80]">
            Issue branded Quotations or Proformas and convert accepted quotes into Draft Tax Invoices in one click.
          </p>
        </div>
        <Button variant="teal" onClick={() => setShowAdd(!showAdd)}>
          <Plus className="h-3.5 w-3.5" /> New Quote / Proforma
        </Button>
      </div>

      {showAdd && (
        <Card className="p-5">
          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label>Document Type</Label>
              <SelectNative
                value={form.docType}
                onChange={(e) =>
                  setForm({
                    ...form,
                    docType: e.target.value as "QUOTATION" | "PROFORMA"
                  })
                }
              >
                <option value="QUOTATION">Quotation</option>
                <option value="PROFORMA">Proforma Invoice</option>
              </SelectNative>
            </div>
            <div>
              <Label>Customer</Label>
              <SelectNative
                value={form.customerId}
                onChange={(e) => setForm({ ...form, customerId: e.target.value })}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.legalName}
                  </option>
                ))}
              </SelectNative>
            </div>
            <div>
              <Label>Issue Date</Label>
              <Input
                type="date"
                value={form.issueDate}
                onChange={(e) => setForm({ ...form, issueDate: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <Label>Line Description</Label>
              <Input
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                required
              />
            </div>
            <div>
              <Label>Amount (₹)</Label>
              <Input
                type="number"
                value={form.unitRateRupees}
                onChange={(e) =>
                  setForm({ ...form, unitRateRupees: Number(e.target.value) })
                }
              />
            </div>
            <div className="sm:col-span-3 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="teal">
                Issue {form.docType === "QUOTATION" ? "Quotation" : "Proforma"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F4F6F9] text-[#5A6B80] border-b border-[#C9D3DF]">
            <tr>
              <th className="px-4 py-3 font-semibold">Doc No.</th>
              <th className="px-4 py-3 font-semibold">Type</th>
              <th className="px-4 py-3 font-semibold">Customer</th>
              <th className="px-4 py-3 font-semibold">Status</th>
              <th className="px-4 py-3 font-semibold text-right">Total (₹)</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#C9D3DF]">
            {docs.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#5A6B80]">
                  No Quotations or Proformas yet.
                </td>
              </tr>
            ) : (
              docs.map((d) => (
                <tr key={d.id} className="hover:bg-[#F4F6F9]/60">
                  <td className="px-4 py-3 font-semibold text-[#0A2540]">
                    {d.documentNumber || "DRAFT"}
                  </td>
                  <td className="px-4 py-3">{d.docType}</td>
                  <td className="px-4 py-3">{d.customer.legalName}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={d.status} />
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">
                    ₹
                    {(Number(d.totalPaise) / 100).toLocaleString("en-IN", {
                      minimumFractionDigits: 2
                    })}
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <a
                      href={`/api/quotes/${d.id}/pdf`}
                      className="inline-flex items-center gap-1 rounded border border-[#C9D3DF] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F4F6F9]"
                    >
                      <Download className="h-3 w-3" /> PDF
                    </a>
                    {!d.convertedInvoiceId && (
                      <Button
                        size="sm"
                        variant="teal"
                        onClick={() => void convertToInvoice(d.id)}
                      >
                        Convert to Draft Invoice <ArrowRight className="h-3 w-3" />
                      </Button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

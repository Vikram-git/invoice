"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label, SelectNative, StatusBadge } from "@/components/ui/primitives";
import {
  ArrowRight,
  Download,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  Trash2,
  X
} from "lucide-react";

type DocType = "QUOTATION" | "PROFORMA";

interface QuoteLineRow {
  itemType: "SERVICE" | "GOODS";
  description: string;
  sacOrHsnCode: string;
  quantity: string;
  unitRatePaise: string;
  discountPaise: string;
}

interface QuoteRow {
  id: string;
  docType: DocType;
  documentNumber: string | null;
  status: string;
  issueDate: string;
  validUntilDate: string | null;
  projectName: string | null;
  poNumber: string | null;
  notes: string | null;
  placeOfSupplyCode: string;
  gstRateBps: number;
  totalPaise: string;
  convertedInvoiceId: string | null;
  customerId: string;
  customer: { legalName: string; email?: string | null; phone?: string | null };
  lines: QuoteLineRow[];
}

interface CustomerOpt {
  id: string;
  legalName: string;
  defaultPlaceOfSupplyCode: string;
}

interface LineForm {
  itemType: "SERVICE" | "GOODS";
  description: string;
  sacOrHsnCode: string;
  quantity: number;
  unitRateRupees: number;
  discountRupees: number;
}

const EMPTY_LINE: LineForm = {
  itemType: "SERVICE",
  description: "",
  sacOrHsnCode: "998314",
  quantity: 1,
  unitRateRupees: 0,
  discountRupees: 0
};

const MANUAL_STATUSES = ["ISSUED", "SENT", "ACCEPTED", "REJECTED", "EXPIRED"];

function defaultForm(customer?: CustomerOpt) {
  return {
    docType: "QUOTATION" as DocType,
    customerId: customer?.id || "",
    issueDate: new Date().toISOString().slice(0, 10),
    validUntilDate: "",
    projectName: "",
    poNumber: "",
    notes: "",
    placeOfSupplyCode: customer?.defaultPlaceOfSupplyCode || "27",
    gstRatePct: 18,
    lines: [
      {
        ...EMPTY_LINE,
        description: "AI advisory & discovery milestone",
        unitRateRupees: 150000
      }
    ] as LineForm[]
  };
}

function demoForm(customer?: CustomerOpt) {
  return {
    ...defaultForm(customer),
    projectName: "GenAI Customer-Support Copilot – Phase 1",
    poNumber: "RFQ-2026-118",
    notes: "Valid for 30 days. 50% advance, balance on UAT sign-off.",
    lines: [
      {
        ...EMPTY_LINE,
        description: "Discovery workshop & solution architecture",
        sacOrHsnCode: "998313",
        unitRateRupees: 85000
      },
      {
        ...EMPTY_LINE,
        description: "RAG pipeline build – LLM integration & vector search",
        sacOrHsnCode: "998314",
        unitRateRupees: 240000
      },
      {
        ...EMPTY_LINE,
        description: "MLOps deployment & 1-month hypercare",
        sacOrHsnCode: "998316",
        quantity: 1,
        unitRateRupees: 60000,
        discountRupees: 5000
      }
    ]
  };
}

export default function QuotesPage() {
  const router = useRouter();
  const [docs, setDocs] = useState<QuoteRow[]>([]);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [form, setForm] = useState(defaultForm());
  const [shareDoc, setShareDoc] = useState<{
    doc: QuoteRow;
    mode: "email" | "whatsapp";
  } | null>(null);
  const [shareEmail, setShareEmail] = useState("");
  const [sharePhone, setSharePhone] = useState("");
  const [shareNote, setShareNote] = useState("");
  const [sharing, setSharing] = useState(false);
  const [waResultUrl, setWaResultUrl] = useState("");

  const loadData = useCallback(async () => {
    const [qRes, cRes] = await Promise.all([fetch("/api/quotes"), fetch("/api/customers")]);
    const qData = (await qRes.json()) as { documents?: QuoteRow[] };
    const cData = (await cRes.json()) as { customers?: CustomerOpt[] };
    const custList = cData.customers || [];
    setDocs(qData.documents || []);
    setCustomers(custList);
    if (custList[0]) {
      setForm((prev) =>
        prev.customerId
          ? prev
          : {
              ...prev,
              customerId: custList[0]!.id,
              placeOfSupplyCode: custList[0]!.defaultPlaceOfSupplyCode
            }
      );
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function readError(res: Response, fallback: string) {
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    return d.error || fallback;
  }

  function startAdd() {
    setError("");
    setInfo("");
    setEditingId(null);
    setForm(defaultForm(customers[0]));
    setShowAdd(!showAdd || editingId !== null);
  }

  function startEdit(d: QuoteRow) {
    setError("");
    setInfo("");
    setEditingId(d.id);
    setForm({
      docType: d.docType,
      customerId: d.customerId,
      issueDate: d.issueDate.slice(0, 10),
      validUntilDate: d.validUntilDate ? d.validUntilDate.slice(0, 10) : "",
      projectName: d.projectName || "",
      poNumber: d.poNumber || "",
      notes: d.notes || "",
      placeOfSupplyCode: d.placeOfSupplyCode,
      gstRatePct: d.gstRateBps / 100,
      lines: d.lines.map((l) => ({
        itemType: l.itemType,
        description: l.description,
        sacOrHsnCode: l.sacOrHsnCode,
        quantity: Number(l.quantity),
        unitRateRupees: Number(l.unitRatePaise) / 100,
        discountRupees: Number(l.discountPaise) / 100
      }))
    });
    setShowAdd(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeForm() {
    setShowAdd(false);
    setEditingId(null);
    setForm(defaultForm(customers[0]));
  }

  function updateLine(idx: number, patch: Partial<LineForm>) {
    setForm((prev) => ({
      ...prev,
      lines: prev.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l))
    }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    setSaving(true);
    try {
      const res = await fetch(editingId ? `/api/quotes?id=${editingId}` : "/api/quotes", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          validUntilDate: form.validUntilDate || null,
          projectName: form.projectName || null,
          poNumber: form.poNumber || null,
          notes: form.notes || null
        })
      });
      if (!res.ok) {
        setError(await readError(res, "Could not save document"));
        return;
      }
      setInfo(
        editingId
          ? "Document updated and PDF regenerated."
          : `${form.docType === "QUOTATION" ? "Quotation" : "Proforma"} issued.`
      );
      closeForm();
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(d: QuoteRow) {
    const label = d.documentNumber || d.docType;
    if (!window.confirm(`Delete ${label} for ${d.customer.legalName}? This cannot be undone.`)) {
      return;
    }
    setError("");
    setInfo("");
    const res = await fetch(`/api/quotes?id=${d.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(await readError(res, "Could not delete document"));
      return;
    }
    if (editingId === d.id) closeForm();
    setInfo(`Deleted ${label}.`);
    await loadData();
  }

  async function changeStatus(d: QuoteRow, status: string) {
    setError("");
    setInfo("");
    const res = await fetch(`/api/quotes?id=${d.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });
    if (!res.ok) {
      setError(await readError(res, "Could not update status"));
      return;
    }
    await loadData();
  }

  async function convertToInvoice(salesDocumentId: string) {
    setError("");
    const res = await fetch("/api/quotes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "convert", salesDocumentId })
    });
    const data = (await res.json()) as { invoice?: { id: string }; error?: string };
    if (res.ok && data.invoice) {
      router.push(`/invoices/${data.invoice.id}/edit`);
    } else {
      setError(data.error || "Could not convert to invoice");
    }
  }

  function openQuoteShare(d: QuoteRow, mode: "email" | "whatsapp") {
    setError("");
    setInfo("");
    setWaResultUrl("");
    setShareDoc({ doc: d, mode });
    setShareEmail(d.customer.email || "");
    setSharePhone(d.customer.phone || "");
    setShareNote("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submitQuoteShare(e: React.FormEvent) {
    e.preventDefault();
    if (!shareDoc) return;
    setError("");
    setInfo("");
    setSharing(true);
    try {
      const d = shareDoc.doc;
      const label = d.documentNumber || d.docType;
      if (shareDoc.mode === "email") {
        const res = await fetch("/api/quotes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "email",
            salesDocumentId: d.id,
            recipientEmail: shareEmail.trim(),
            customMessage: shareNote.trim() || undefined
          })
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          log?: { providerMessageId?: string | null };
        };
        if (!res.ok) {
          setError(data.error || "Could not send email");
          return;
        }
        const isOutbox =
          data.log?.providerMessageId?.includes("@exlathena.local") ?? false;
        setInfo(
          isOutbox
            ? `${label} PDF queued in local outbox for ${shareEmail.trim()}.`
            : `Sent ${label} PDF to ${shareEmail.trim()}.`
        );
        setShareDoc(null);
        await loadData();
      } else {
        const res = await fetch("/api/quotes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "whatsapp",
            salesDocumentId: d.id,
            recipientPhone: sharePhone.trim(),
            customMessage: shareNote.trim() || undefined
          })
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          whatsappUrl?: string;
        };
        if (!res.ok || !data.whatsappUrl) {
          setError(data.error || "Could not prepare WhatsApp message");
          return;
        }
        setWaResultUrl(data.whatsappUrl);
        setInfo(`WhatsApp message ready for ${label}.`);
        window.open(data.whatsappUrl, "_blank", "noopener,noreferrer");
        await loadData();
      }
    } finally {
      setSharing(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#0A2540]">Quotations &amp; Proforma Invoices</h1>
          <p className="text-xs text-[#5A6B80]">
            Issue branded Quotations or Proformas, edit them until accepted, and convert accepted
            quotes into Draft Tax Invoices in one click.
          </p>
        </div>
        <Button variant="teal" onClick={startAdd}>
          <Plus className="h-3.5 w-3.5" /> New Quote / Proforma
        </Button>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}
      {info && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {info}
        </div>
      )}

      {shareDoc && (
        <Card className="p-4 border-[#14B39A]/50 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-[#0A2540]">
              {shareDoc.mode === "email"
                ? `Send ${shareDoc.doc.documentNumber || shareDoc.doc.docType} via Email`
                : `Send ${shareDoc.doc.documentNumber || shareDoc.doc.docType} to WhatsApp`}{" "}
              <span className="font-normal text-xs text-[#5A6B80]">
                ({shareDoc.doc.customer.legalName})
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setShareDoc(null);
                setWaResultUrl("");
              }}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <form
            onSubmit={submitQuoteShare}
            className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
          >
            {shareDoc.mode === "email" ? (
              <div>
                <Label>Recipient Email *</Label>
                <Input
                  type="email"
                  placeholder="client@company.in"
                  value={shareEmail}
                  onChange={(e) => setShareEmail(e.target.value)}
                  required
                />
              </div>
            ) : (
              <div>
                <Label>WhatsApp Number</Label>
                <Input
                  type="tel"
                  placeholder="+91 98201 44510 (optional)"
                  value={sharePhone}
                  onChange={(e) => setSharePhone(e.target.value)}
                />
              </div>
            )}
            <div>
              <Label>Optional Note</Label>
              <Input
                placeholder="Sharing our proposal for your review..."
                value={shareNote}
                onChange={(e) => setShareNote(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              {shareDoc.mode === "email" ? (
                <Button type="submit" variant="teal" disabled={sharing || !shareEmail.trim()}>
                  <Mail className="h-3.5 w-3.5" /> {sharing ? "Sending…" : "Send Email (PDF)"}
                </Button>
              ) : (
                <button
                  type="submit"
                  disabled={sharing}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#16A34A] px-4 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-50"
                >
                  <MessageCircle className="h-3.5 w-3.5" />{" "}
                  {sharing ? "Preparing…" : "Send to WhatsApp"}
                </button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setShareDoc(null);
                  setWaResultUrl("");
                }}
              >
                Close
              </Button>
            </div>
          </form>
          {waResultUrl && (
            <div className="flex items-center justify-end">
              <a
                href={waResultUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D]"
              >
                <MessageCircle className="h-3.5 w-3.5" /> Open WhatsApp ↗
              </a>
            </div>
          )}
        </Card>
      )}

      {showAdd && (
        <Card className="p-5">
          <form onSubmit={handleSave} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0A2540]">
                {editingId ? "Edit Document" : "New Quotation / Proforma"}
              </h2>
              {!editingId && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    setForm({
                      ...demoForm(customers.find((c) => c.id === form.customerId) || customers[0]),
                      docType: form.docType
                    })
                  }
                >
                  Fill demo data
                </Button>
              )}
            </div>
            <div>
              <Label>Document Type</Label>
              <SelectNative
                value={form.docType}
                disabled={!!editingId}
                onChange={(e) => setForm({ ...form, docType: e.target.value as DocType })}
              >
                <option value="QUOTATION">Quotation</option>
                <option value="PROFORMA">Proforma Invoice</option>
              </SelectNative>
            </div>
            <div>
              <Label>Customer</Label>
              <SelectNative
                value={form.customerId}
                onChange={(e) => {
                  const c = customers.find((x) => x.id === e.target.value);
                  setForm({
                    ...form,
                    customerId: e.target.value,
                    placeOfSupplyCode: c?.defaultPlaceOfSupplyCode || form.placeOfSupplyCode
                  });
                }}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.legalName}
                  </option>
                ))}
              </SelectNative>
            </div>
            <div>
              <Label>GST Rate (%)</Label>
              <Input
                type="number"
                min="0"
                max="28"
                step="0.5"
                value={form.gstRatePct}
                onChange={(e) => setForm({ ...form, gstRatePct: Number(e.target.value) })}
              />
            </div>
            <div>
              <Label>Issue Date</Label>
              <Input
                type="date"
                value={form.issueDate}
                onChange={(e) => setForm({ ...form, issueDate: e.target.value })}
              />
            </div>
            <div>
              <Label>Valid Until</Label>
              <Input
                type="date"
                value={form.validUntilDate}
                onChange={(e) => setForm({ ...form, validUntilDate: e.target.value })}
              />
            </div>
            <div>
              <Label>PO / RFQ Ref.</Label>
              <Input
                value={form.poNumber}
                onChange={(e) => setForm({ ...form, poNumber: e.target.value })}
              />
            </div>
            <div className="sm:col-span-3">
              <Label>Project Name</Label>
              <Input
                value={form.projectName}
                onChange={(e) => setForm({ ...form, projectName: e.target.value })}
              />
            </div>

            <div className="sm:col-span-3 space-y-2">
              <Label>Line Items</Label>
              {form.lines.map((l, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-12 sm:col-span-5">
                    <Input
                      placeholder="Description"
                      value={l.description}
                      onChange={(e) => updateLine(idx, { description: e.target.value })}
                      required
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-2">
                    <Input
                      placeholder="SAC/HSN"
                      value={l.sacOrHsnCode}
                      onChange={(e) => updateLine(idx, { sacOrHsnCode: e.target.value })}
                      required
                    />
                  </div>
                  <div className="col-span-2 sm:col-span-1">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      title="Quantity"
                      value={l.quantity}
                      onChange={(e) => updateLine(idx, { quantity: Number(e.target.value) })}
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-2">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      title="Rate (₹)"
                      value={l.unitRateRupees}
                      onChange={(e) => updateLine(idx, { unitRateRupees: Number(e.target.value) })}
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-1">
                    <Input
                      type="number"
                      min="0"
                      step="0.01"
                      title="Discount (₹)"
                      value={l.discountRupees}
                      onChange={(e) => updateLine(idx, { discountRupees: Number(e.target.value) })}
                    />
                  </div>
                  <div className="col-span-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      title="Remove line"
                      disabled={form.lines.length === 1}
                      onClick={() =>
                        setForm({ ...form, lines: form.lines.filter((_, i) => i !== idx) })
                      }
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
              <div className="flex items-center justify-between text-[11px] text-[#5A6B80]">
                <span>Columns: description · SAC/HSN · qty · rate (₹) · discount (₹)</span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={form.lines.length >= 20}
                  onClick={() => setForm({ ...form, lines: [...form.lines, { ...EMPTY_LINE }] })}
                >
                  <Plus className="h-3.5 w-3.5" /> Add Line
                </Button>
              </div>
            </div>

            <div className="sm:col-span-3">
              <Label>Notes / Terms</Label>
              <Input
                value={form.notes}
                maxLength={500}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
            <div className="sm:col-span-3 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={closeForm}>
                Cancel
              </Button>
              <Button type="submit" variant="teal" disabled={saving}>
                {saving
                  ? "Saving…"
                  : editingId
                    ? "Update & Regenerate PDF"
                    : `Issue ${form.docType === "QUOTATION" ? "Quotation" : "Proforma"}`}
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
              docs.map((d) => {
                const locked = d.status === "CONVERTED" || !!d.convertedInvoiceId;
                return (
                  <tr key={d.id} className="hover:bg-[#F4F6F9]/60">
                    <td className="px-4 py-3 font-semibold text-[#0A2540]">
                      {d.documentNumber || "DRAFT"}
                    </td>
                    <td className="px-4 py-3">{d.docType}</td>
                    <td className="px-4 py-3">{d.customer.legalName}</td>
                    <td className="px-4 py-3">
                      {locked ? (
                        <StatusBadge status={d.status} />
                      ) : (
                        <SelectNative
                          value={d.status}
                          className="h-7 py-0 text-[11px]"
                          onChange={(e) => void changeStatus(d, e.target.value)}
                        >
                          {MANUAL_STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s.charAt(0) + s.slice(1).toLowerCase()}
                            </option>
                          ))}
                        </SelectNative>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">
                      ₹
                      {(Number(d.totalPaise) / 100).toLocaleString("en-IN", {
                        minimumFractionDigits: 2
                      })}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1.5">
                        <a
                          href={`/api/quotes/${d.id}/pdf`}
                          className="inline-flex items-center gap-1 rounded border border-[#C9D3DF] px-2.5 py-1 text-[11px] font-medium hover:bg-[#F4F6F9]"
                        >
                          <Download className="h-3 w-3" /> PDF
                        </a>
                        <button
                          type="button"
                          title="Send PDF via Email"
                          onClick={() => openQuoteShare(d, "email")}
                          className="inline-flex items-center gap-1 rounded border border-[#C9D3DF] px-2 py-1 text-[11px] font-medium text-[#0A2540] hover:bg-[#F4F6F9]"
                        >
                          <Mail className="h-3 w-3 text-[#14B39A]" /> Email
                        </button>
                        <button
                          type="button"
                          title="Send to WhatsApp"
                          onClick={() => openQuoteShare(d, "whatsapp")}
                          className="inline-flex items-center gap-1 rounded bg-[#16A34A] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#15803D]"
                        >
                          <MessageCircle className="h-3 w-3" /> WhatsApp
                        </button>
                        {locked ? (
                          d.convertedInvoiceId && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => router.push(`/invoices/${d.convertedInvoiceId}`)}
                            >
                              View Invoice <ArrowRight className="h-3 w-3" />
                            </Button>
                          )
                        ) : (
                          <>
                            <Button variant="outline" size="sm" onClick={() => startEdit(d)}>
                              <Pencil className="h-3.5 w-3.5" /> Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="teal"
                              onClick={() => void convertToInvoice(d.id)}
                            >
                              Convert <ArrowRight className="h-3 w-3" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Delete"
                              className="text-red-600 hover:bg-red-50 hover:text-red-700"
                              onClick={() => void handleDelete(d)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label, SelectNative, StatusBadge } from "@/components/ui/primitives";
import { formatDateDdMmYyyy, formatIndianMoneyPaise } from "@/lib/indian-format";
import {
  Copy,
  Download,
  Mail,
  MessageCircle,
  Pencil,
  Plus,
  Search,
  Trash2,
  X
} from "lucide-react";

interface InvoiceRow {
  id: string;
  invoiceNumber: string | null;
  status: string;
  invoiceDate: string;
  dueDate: string | null;
  poNumber: string | null;
  projectName: string | null;
  currencyCode: string;
  totalPaise: string;
  balanceDuePaise: string;
  customer: {
    legalName: string;
    stateName: string;
    email?: string | null;
    phone?: string | null;
  };
}

export default function InvoicesListPage() {
  const router = useRouter();
  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  // Quick Email / WhatsApp panel state
  const [shareTarget, setShareTarget] = useState<{
    invoice: InvoiceRow;
    mode: "email" | "whatsapp";
  } | null>(null);
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientPhone, setRecipientPhone] = useState("");
  const [customMessage, setCustomMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [generatedWa, setGeneratedWa] = useState<{
    shareUrl: string;
    whatsappUrl: string;
  } | null>(null);

  const loadInvoices = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (status) params.set("status", status);
      if (from) params.set("from", from);
      if (to) params.set("to", to);

      const res = await fetch(`/api/invoices?${params.toString()}`);
      const data = (await res.json()) as { invoices?: InvoiceRow[] };
      setInvoices(data.invoices || []);
    } finally {
      setLoading(false);
    }
  }, [q, status, from, to]);

  useEffect(() => {
    void loadInvoices();
  }, [loadInvoices]);

  function openShare(inv: InvoiceRow, mode: "email" | "whatsapp") {
    setError("");
    setInfo("");
    setGeneratedWa(null);
    setShareTarget({ invoice: inv, mode });
    setRecipientEmail(inv.customer.email || "");
    setRecipientPhone(inv.customer.phone || "");
    setCustomMessage("");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function submitShare(e: React.FormEvent) {
    e.preventDefault();
    if (!shareTarget) return;
    setError("");
    setInfo("");
    setSending(true);
    try {
      const inv = shareTarget.invoice;
      if (shareTarget.mode === "email") {
        const res = await fetch(`/api/invoices/${inv.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "email",
            recipientEmail: recipientEmail.trim(),
            customMessage: customMessage.trim() || undefined
          })
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          log?: { providerMessageId?: string | null };
        };
        if (!res.ok) {
          setError(data.error || "Email delivery failed");
          return;
        }
        const isOutbox =
          data.log?.providerMessageId?.includes("@exlathena.local") ?? false;
        setInfo(
          isOutbox
            ? `Invoice ${inv.invoiceNumber} PDF queued in local outbox for ${recipientEmail.trim()}.`
            : `Sent Invoice ${inv.invoiceNumber} PDF & online link to ${recipientEmail.trim()}.`
        );
        setShareTarget(null);
        await loadInvoices();
      } else {
        const res = await fetch(`/api/invoices/${inv.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "whatsapp",
            recipientPhone: recipientPhone.trim(),
            customMessage: customMessage.trim() || undefined,
            expiresInDays: 30,
            allowPaymentLink: true
          })
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          shareUrl?: string;
          whatsappUrl?: string;
        };
        if (!res.ok || !data.whatsappUrl) {
          setError(data.error || "Could not prepare WhatsApp link");
          return;
        }
        setGeneratedWa({
          shareUrl: data.shareUrl || "",
          whatsappUrl: data.whatsappUrl
        });
        setInfo(`WhatsApp message ready for Invoice ${inv.invoiceNumber}.`);
        window.open(data.whatsappUrl, "_blank", "noopener,noreferrer");
        await loadInvoices();
      }
    } finally {
      setSending(false);
    }
  }

  async function duplicateInvoice(id: string) {
    const res = await fetch(`/api/invoices/${id}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "duplicate" })
    });
    const data = (await res.json()) as { invoice?: { id: string } };
    if (res.ok && data.invoice) {
      router.push(`/invoices/${data.invoice.id}/edit`);
    }
  }

  async function deleteDraft(inv: InvoiceRow) {
    if (!window.confirm(`Delete this draft invoice for ${inv.customer.legalName}?`)) return;
    setError("");
    const res = await fetch(`/api/invoices/${inv.id}`, { method: "DELETE" });
    if (!res.ok) {
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      setError(d.error || "Could not delete draft");
      return;
    }
    await loadInvoices();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0A2540]">Saved Invoice History</h1>
          <p className="text-xs text-[#5A6B80]">
            Search by invoice number, customer, project, or PO. Download PDFs or send directly via Email &amp; WhatsApp.
          </p>
        </div>
        <Link
          href="/invoices/new"
          className="inline-flex items-center gap-1.5 rounded-md bg-[#14B39A] px-4 py-2 text-xs font-semibold text-white hover:bg-[#119a84]"
        >
          <Plus className="h-4 w-4" /> Create Invoice
        </Link>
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

      {shareTarget && (
        <Card className="p-4 border-[#14B39A]/50 space-y-3">
          <div className="flex items-center justify-between">
            <div className="text-sm font-bold text-[#0A2540]">
              {shareTarget.mode === "email"
                ? `Send Invoice ${shareTarget.invoice.invoiceNumber} via Email`
                : `Send Invoice ${shareTarget.invoice.invoiceNumber} to WhatsApp`}{" "}
              <span className="font-normal text-xs text-[#5A6B80]">
                ({shareTarget.invoice.customer.legalName})
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setShareTarget(null);
                setGeneratedWa(null);
              }}
            >
              <X className="h-4 w-4" />
            </Button>
          </div>
          <form onSubmit={submitShare} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            {shareTarget.mode === "email" ? (
              <div>
                <Label>Recipient Email *</Label>
                <Input
                  type="email"
                  placeholder="accounts@client.in"
                  value={recipientEmail}
                  onChange={(e) => setRecipientEmail(e.target.value)}
                  required
                />
              </div>
            ) : (
              <div>
                <Label>WhatsApp Number</Label>
                <Input
                  type="tel"
                  placeholder="+91 98201 44510 (optional)"
                  value={recipientPhone}
                  onChange={(e) => setRecipientPhone(e.target.value)}
                />
              </div>
            )}
            <div>
              <Label>Optional Message</Label>
              <Input
                placeholder="Please find your invoice attached..."
                value={customMessage}
                onChange={(e) => setCustomMessage(e.target.value)}
              />
            </div>
            <div className="flex gap-2">
              {shareTarget.mode === "email" ? (
                <Button type="submit" variant="teal" disabled={sending || !recipientEmail.trim()}>
                  <Mail className="h-3.5 w-3.5" /> {sending ? "Sending…" : "Send Email (PDF)"}
                </Button>
              ) : (
                <button
                  type="submit"
                  disabled={sending}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md bg-[#16A34A] px-4 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-50"
                >
                  <MessageCircle className="h-3.5 w-3.5" />{" "}
                  {sending ? "Preparing…" : "Send to WhatsApp"}
                </button>
              )}
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setShareTarget(null);
                  setGeneratedWa(null);
                }}
              >
                Close
              </Button>
            </div>
          </form>

          {generatedWa && (
            <div className="rounded bg-[#F4F6F9] p-2.5 text-xs flex flex-wrap items-center justify-between gap-2 border border-[#C9D3DF]">
              <span className="font-mono text-[11px] break-all">{generatedWa.shareUrl}</span>
              <div className="flex items-center gap-2">
                <a
                  href={generatedWa.shareUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded border border-[#C9D3DF] bg-white px-2.5 py-1 font-medium text-[#0A2540] hover:bg-slate-50"
                >
                  Open Link ↗
                </a>
                <a
                  href={generatedWa.whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded bg-[#16A34A] px-3 py-1 font-semibold text-white hover:bg-[#15803D]"
                >
                  <MessageCircle className="h-3 w-3" /> Open WhatsApp ↗
                </a>
              </div>
            </div>
          )}
        </Card>
      )}

      <Card className="p-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="lg:col-span-2 relative">
            <Search className="h-4 w-4 text-[#5A6B80] absolute left-3 top-2.5" />
            <Input
              placeholder="Search invoice no., customer, project, PO..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="pl-9"
            />
          </div>
          <SelectNative value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="ISSUED">Issued</option>
            <option value="SENT">Sent</option>
            <option value="PARTLY_PAID">Partially Paid</option>
            <option value="PAID">Paid</option>
            <option value="OVERDUE">Overdue</option>
            <option value="CANCELLED">Cancelled</option>
          </SelectNative>
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            aria-label="From date"
          />
          <Input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            aria-label="To date"
          />
        </div>
      </Card>

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F4F6F9] text-[#5A6B80] border-b border-[#C9D3DF]">
              <tr>
                <th className="px-4 py-3 font-semibold">Invoice No.</th>
                <th className="px-4 py-3 font-semibold">Date</th>
                <th className="px-4 py-3 font-semibold">Customer</th>
                <th className="px-4 py-3 font-semibold">Project / PO</th>
                <th className="px-4 py-3 font-semibold">Status</th>
                <th className="px-4 py-3 font-semibold text-right">Total</th>
                <th className="px-4 py-3 font-semibold text-right">Balance</th>
                <th className="px-4 py-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#C9D3DF]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[#5A6B80]">
                    Loading invoices...
                  </td>
                </tr>
              ) : invoices.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[#5A6B80]">
                    No matching invoices found.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => {
                  const canShare = inv.status !== "DRAFT" && inv.status !== "CANCELLED";
                  return (
                    <tr key={inv.id} className="hover:bg-[#F4F6F9]/60">
                      <td className="px-4 py-2.5 font-semibold text-[#0A2540]">
                        <Link href={`/invoices/${inv.id}`} className="hover:underline">
                          {inv.invoiceNumber || "DRAFT"}
                        </Link>
                      </td>
                      <td className="px-4 py-2.5 text-[#5A6B80]">
                        {formatDateDdMmYyyy(new Date(inv.invoiceDate))}
                      </td>
                      <td className="px-4 py-2.5 font-medium">{inv.customer.legalName}</td>
                      <td className="px-4 py-2.5 text-[#5A6B80]">
                        {inv.projectName || "—"}
                        {inv.poNumber ? ` · ${inv.poNumber}` : ""}
                      </td>
                      <td className="px-4 py-2.5">
                        <StatusBadge status={inv.status} />
                      </td>
                      <td className="px-4 py-2.5 text-right font-semibold">
                        {formatIndianMoneyPaise(BigInt(inv.totalPaise), {
                          showCurrencySymbol: true,
                          currencyCode: inv.currencyCode
                        })}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {formatIndianMoneyPaise(BigInt(inv.balanceDuePaise), {
                          showCurrencySymbol: true,
                          currencyCode: inv.currencyCode
                        })}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={`/api/invoices/${inv.id}/pdf?copy=ORIGINAL&download=1`}
                            title="Download Original PDF"
                            className="rounded border border-[#C9D3DF] px-2 py-1 text-[11px] font-medium hover:bg-[#F4F6F9] inline-flex items-center gap-1"
                          >
                            <Download className="h-3 w-3" /> Orig
                          </a>
                          <a
                            href={`/api/invoices/${inv.id}/pdf?copy=DUPLICATE&download=1`}
                            title="Download Duplicate PDF"
                            className="rounded border border-[#C9D3DF] px-2 py-1 text-[11px] font-medium hover:bg-[#F4F6F9] inline-flex items-center gap-1"
                          >
                            <Download className="h-3 w-3" /> Dup
                          </a>
                          {canShare && (
                            <>
                              <button
                                type="button"
                                title="Send Invoice PDF via Email"
                                onClick={() => openShare(inv, "email")}
                                className="rounded border border-[#C9D3DF] px-2 py-1 text-[11px] font-medium text-[#0A2540] hover:bg-[#F4F6F9] inline-flex items-center gap-1"
                              >
                                <Mail className="h-3 w-3 text-[#14B39A]" /> Email
                              </button>
                              <button
                                type="button"
                                title="Send Invoice to WhatsApp"
                                onClick={() => openShare(inv, "whatsapp")}
                                className="rounded bg-[#16A34A] px-2 py-1 text-[11px] font-semibold text-white hover:bg-[#15803D] inline-flex items-center gap-1"
                              >
                                <MessageCircle className="h-3 w-3" /> WhatsApp
                              </button>
                            </>
                          )}
                          {inv.status === "DRAFT" && (
                            <Link
                              href={`/invoices/${inv.id}/edit`}
                              title="Edit draft"
                              className="rounded border border-[#C9D3DF] px-2 py-1 text-[11px] font-medium hover:bg-[#F4F6F9] inline-flex items-center gap-1"
                            >
                              <Pencil className="h-3 w-3" /> Edit
                            </Link>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void duplicateInvoice(inv.id)}
                            title="Duplicate into new draft"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          {inv.status === "DRAFT" && (
                            <Button
                              variant="ghost"
                              size="sm"
                              title="Delete draft"
                              className="text-red-600 hover:bg-red-50 hover:text-red-700"
                              onClick={() => void deleteDraft(inv)}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

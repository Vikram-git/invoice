"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { CopyLabel, InvoiceRenderModel } from "@/lib/pdf/invoice-template-model";
import { InvoicePaperPreview } from "@/components/invoice-paper-preview";
import {
  Button,
  Card,
  Input,
  Label,
  SelectNative,
  StatusBadge
} from "@/components/ui/primitives";
import {
  Ban,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Mail,
  MessageCircle,
  Printer,
  QrCode,
  Share2,
  Trash2
} from "lucide-react";

interface PaymentItem {
  id: string;
  paymentDate: string;
  amountReceivedPaise: string;
  tdsDeductedPaise: string;
  paymentMode: string;
  referenceNumber: string | null;
  isVoided: boolean;
}

interface NoteItem {
  id: string;
  noteNumber: string;
  noteDate: string;
  reason: string;
  totalPaise: string;
}

interface EmailLogItem {
  id: string;
  toEmail: string;
  subject: string;
  status: string;
  sentAt: string;
}

export function InvoiceDetailClient({
  invoiceId,
  invoiceNumber,
  status,
  currencyCode,
  totalPaise,
  balanceDuePaise,
  customerEmail,
  customerPhone = "",
  irn,
  eInvoice,
  modelOriginal,
  modelDuplicate,
  payments,
  creditNotes,
  debitNotes,
  emailLogs,
  linesForNote
}: {
  invoiceId: string;
  invoiceNumber: string | null;
  status: string;
  currencyCode: string;
  totalPaise: string;
  balanceDuePaise: string;
  customerEmail: string;
  customerPhone?: string;
  irn: string | null;
  eInvoice: {
    ackNo: string | null;
    ackDate: string | null;
    qrDataUri: string | null;
    isGenerated: boolean;
    eligibilityIssue: string | null;
  };
  modelOriginal: InvoiceRenderModel;
  modelDuplicate: InvoiceRenderModel;
  payments: PaymentItem[];
  creditNotes: NoteItem[];
  debitNotes: NoteItem[];
  emailLogs: EmailLogItem[];
  linesForNote: Array<{
    description: string;
    sacOrHsnCode: string;
    quantity: number;
    unitRateRupees: number;
  }>;
}) {
  const router = useRouter();
  const [copyLabel, setCopyLabel] = useState<CopyLabel>("ORIGINAL FOR RECIPIENT");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Payment state
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payAmount, setPayAmount] = useState(
    (Number(balanceDuePaise) / 100).toFixed(2)
  );
  const [payTds, setPayTds] = useState("0");
  const [payMode, setPayMode] = useState("NEFT");
  const [payRef, setPayRef] = useState("");

  // Email & WhatsApp state
  const [toEmail, setToEmail] = useState(customerEmail);
  const [emailNote, setEmailNote] = useState("");
  const [waPhone, setWaPhone] = useState(customerPhone);
  const [waNote, setWaNote] = useState("");
  const [shareUrl, setShareUrl] = useState("");
  const [whatsappUrl, setWhatsappUrl] = useState("");
  const [whatsappText, setWhatsappText] = useState("");
  const [copiedShare, setCopiedShare] = useState(false);
  const [copiedWaText, setCopiedWaText] = useState(false);

  // Credit/Debit Note state
  const [noteType, setNoteType] = useState<"CREDIT" | "DEBIT">("CREDIT");
  const [noteReason, setNoteReason] = useState("");
  const [noteRate, setNoteRate] = useState(
    String(linesForNote[0]?.unitRateRupees || 0)
  );

  // Cancel state
  const [cancelReason, setCancelReason] = useState("");

  const activeModel =
    copyLabel === "DUPLICATE FOR SUPPLIER" ? modelDuplicate : modelOriginal;

  async function postInvoiceAction(body: Record<string, unknown>) {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const res = await fetch(`/api/invoices/${invoiceId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = (await res.json()) as {
        error?: string;
        invoice?: { id: string };
        shareUrl?: string;
        whatsappUrl?: string;
        whatsappText?: string;
        log?: { status?: string; providerMessageId?: string | null };
      };
      if (!res.ok) {
        setError(data.error || "Action failed");
        return null;
      }
      router.refresh();
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDraft() {
    if (!window.confirm("Delete this draft invoice? This cannot be undone.")) return;
    setBusy(true);
    const res = await fetch(`/api/invoices/${invoiceId}`, { method: "DELETE" });
    setBusy(false);
    if (res.ok) {
      router.push("/invoices");
      router.refresh();
    } else {
      const d = (await res.json()) as { error?: string };
      setError(d.error || "Could not delete draft");
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId,
          paymentDate: payDate,
          amountReceivedRupees: Number(payAmount || 0),
          tdsDeductedRupees: Number(payTds || 0),
          method: payMode,
          referenceNumber: payRef
        })
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Payment recording failed");
        return;
      }
      setMessage("Payment recorded and invoice balance updated.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleVoidPayment(paymentId: string) {
    const reason = window.prompt(
      "Reason for voiding this payment (kept in the audit log):",
      "Entered in error"
    );
    if (reason === null) return;
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const params = new URLSearchParams({ id: paymentId, reason: reason.trim() || "Voided" });
      const res = await fetch(`/api/payments?${params.toString()}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Could not void payment");
        return;
      }
      setMessage("Payment voided and invoice balance recalculated.");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  async function handleIssueNote(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const firstLine = linesForNote[0] || {
        description: "Adjustment",
        sacOrHsnCode: "998314",
        quantity: 1
      };
      const res = await fetch("/api/notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          noteType,
          invoiceId,
          issueDate: new Date().toISOString().slice(0, 10),
          reason: noteReason || "Commercial / scope adjustment",
          lines: [
            {
              description: firstLine.description,
              sacOrHsnCode: firstLine.sacOrHsnCode,
              quantity: 1,
              unitRateRupees: Number(noteRate || 0)
            }
          ]
        })
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Failed to issue note");
        return;
      }
      setMessage(`${noteType === "CREDIT" ? "Credit" : "Debit"} Note issued and frozen.`);
      setNoteReason("");
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Top Action Bar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-xl font-bold text-[#0A2540]">
            {invoiceNumber || "Draft Invoice"}
          </h1>
          <StatusBadge status={status} />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SelectNative
            value={copyLabel}
            onChange={(e) => setCopyLabel(e.target.value as CopyLabel)}
            className="w-56 text-xs"
            aria-label="Copy label selector"
          >
            <option value="ORIGINAL FOR RECIPIENT">ORIGINAL FOR RECIPIENT</option>
            <option value="DUPLICATE FOR SUPPLIER">DUPLICATE FOR SUPPLIER</option>
          </SelectNative>

          <Button variant="outline" size="sm" onClick={() => window.print()}>
            <Printer className="h-3.5 w-3.5" /> Print
          </Button>

          <a
            href={`/api/invoices/${invoiceId}/pdf?copy=ORIGINAL&download=1`}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#C9D3DF] bg-white px-3 py-1.5 text-xs font-medium text-[#0A2540] hover:bg-[#F4F6F9]"
          >
            <Download className="h-3.5 w-3.5" /> Original PDF
          </a>
          <a
            href={`/api/invoices/${invoiceId}/pdf?copy=DUPLICATE&download=1`}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#C9D3DF] bg-white px-3 py-1.5 text-xs font-medium text-[#0A2540] hover:bg-[#F4F6F9]"
          >
            <Download className="h-3.5 w-3.5" /> Duplicate PDF
          </a>

          {status === "DRAFT" && (
            <>
              <Link
                href={`/invoices/${invoiceId}/edit`}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#C9D3DF] bg-white px-3 py-1.5 text-xs font-medium text-[#0A2540] hover:bg-[#F4F6F9]"
              >
                <Edit3 className="h-3.5 w-3.5" /> Edit Draft
              </Link>
              <Button
                variant="teal"
                size="sm"
                disabled={busy}
                onClick={() => void postInvoiceAction({ action: "issue" })}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Issue Invoice
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={busy}
                onClick={() => void handleDeleteDraft()}
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </Button>
            </>
          )}

          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={async () => {
              const d = await postInvoiceAction({ action: "duplicate" });
              if (d?.invoice) router.push(`/invoices/${d.invoice.id}/edit`);
            }}
          >
            <Copy className="h-3.5 w-3.5" /> Duplicate
          </Button>
        </div>
      </div>

      {error && (
        <div className="no-print rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}
      {message && (
        <div className="no-print rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 2xl:grid-cols-12 gap-6 items-start">
        {/* Rendered Invoice Sheet */}
        <div className="2xl:col-span-8">
          <InvoicePaperPreview model={activeModel} />
        </div>

        {/* Lifecycle, Money, Sharing & E-Invoice Sidebar */}
        {status !== "DRAFT" && (
          <div className="no-print 2xl:col-span-4 space-y-4">
            {/* Money & Payments */}
            {status !== "CANCELLED" && (
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
                    Payments &amp; TDS ({currencyCode})
                  </h2>
                  <span className="text-xs font-bold text-[#0A2540]">
                    Due: {(Number(balanceDuePaise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </span>
                </div>

                {BigInt(balanceDuePaise) > 0n && (
                  <form onSubmit={handleRecordPayment} className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <Label>Date</Label>
                        <Input
                          type="date"
                          value={payDate}
                          onChange={(e) => setPayDate(e.target.value)}
                          required
                        />
                      </div>
                      <div>
                        <Label>Mode</Label>
                        <SelectNative
                          value={payMode}
                          onChange={(e) => setPayMode(e.target.value)}
                        >
                          <option value="NEFT">NEFT</option>
                          <option value="RTGS">RTGS</option>
                          <option value="IMPS">IMPS</option>
                          <option value="UPI">UPI</option>
                          <option value="CHEQUE">Cheque</option>
                          <option value="CASH">Cash</option>
                          <option value="GATEWAY">Card / Gateway</option>
                          <option value="OTHER">Other (Wire, PayPal, Wise, Crypto)</option>
                        </SelectNative>
                      </div>
                      <div>
                        <Label>Amount Received</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={payAmount}
                          onChange={(e) => setPayAmount(e.target.value)}
                        />
                      </div>
                      <div>
                        <Label>TDS Deducted (u/s 194J)</Label>
                        <Input
                          type="number"
                          step="0.01"
                          value={payTds}
                          onChange={(e) => setPayTds(e.target.value)}
                        />
                      </div>
                    </div>
                    <Input
                      placeholder="UTR / Bank Reference Number"
                      value={payRef}
                      onChange={(e) => setPayRef(e.target.value)}
                    />
                    <Button type="submit" variant="teal" size="sm" className="w-full" disabled={busy}>
                      Record Receipt
                    </Button>
                  </form>
                )}

                {payments.length > 0 && (
                  <div className="border-t border-[#C9D3DF] pt-2 space-y-1.5 text-xs">
                    {payments.map((p) => (
                      <div
                        key={p.id}
                        className={`flex items-center justify-between ${
                          p.isVoided ? "line-through text-slate-400" : ""
                        }`}
                      >
                        <span>
                          {p.paymentDate.slice(0, 10)} · {p.paymentMode}{" "}
                          {p.referenceNumber ? `(${p.referenceNumber})` : ""}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <span className="font-semibold">
                            {(
                              (Number(p.amountReceivedPaise) +
                                Number(p.tdsDeductedPaise)) /
                              100
                            ).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                          </span>
                          {!p.isVoided && (
                            <button
                              type="button"
                              disabled={busy}
                              title="Void this payment"
                              onClick={() => void handleVoidPayment(p.id)}
                              className="rounded px-1.5 py-0.5 text-[10px] font-semibold text-red-600 no-underline hover:bg-red-50 disabled:opacity-50"
                            >
                              Void
                            </button>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )}

            {/* Email & WhatsApp Sharing */}
            <Card className="p-4 space-y-3.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
                Send Invoice — Email &amp; WhatsApp
              </h2>

              {status === "DRAFT" && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800">
                  Issue the final GST invoice above first to send it by Email or WhatsApp.
                </div>
              )}

              {/* 1. Send Email */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!toEmail.trim()) return;
                  const res = await postInvoiceAction({
                    action: "email",
                    recipientEmail: toEmail.trim(),
                    customMessage: emailNote.trim() || undefined
                  });
                  if (res) {
                    const isLocalOutbox =
                      res.log?.providerMessageId?.includes("@exlathena.local") ?? false;
                    setMessage(
                      isLocalOutbox
                        ? `Invoice PDF queued for ${toEmail.trim()} (saved to local dev outbox — configure SMTP in .env for external email delivery).`
                        : `Sent invoice PDF & online link to ${toEmail.trim()}`
                    );
                    setEmailNote("");
                  }
                }}
                className="space-y-2"
              >
                <Label className="text-[11px] font-semibold text-[#0A2540]">
                  1. Send PDF via Email
                </Label>
                <div className="flex gap-2">
                  <Input
                    type="email"
                    placeholder="accounts@client.in"
                    value={toEmail}
                    onChange={(e) => setToEmail(e.target.value)}
                    disabled={status === "DRAFT"}
                    required
                  />
                  <Button
                    type="submit"
                    variant="teal"
                    size="sm"
                    disabled={busy || status === "DRAFT" || !toEmail.trim()}
                  >
                    <Mail className="h-3.5 w-3.5" /> {busy ? "Sending..." : "Send Email"}
                  </Button>
                </div>
                <Input
                  placeholder="Optional message to include in email..."
                  value={emailNote}
                  disabled={status === "DRAFT"}
                  onChange={(e) => setEmailNote(e.target.value)}
                />
              </form>

              {/* 2. Send to WhatsApp */}
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  const res = await postInvoiceAction({
                    action: "whatsapp",
                    recipientPhone: waPhone.trim(),
                    customMessage: waNote.trim() || undefined,
                    expiresInDays: 30,
                    allowPaymentLink: true
                  });
                  if (res?.whatsappUrl) {
                    setShareUrl(res.shareUrl || "");
                    setWhatsappUrl(res.whatsappUrl);
                    setWhatsappText(res.whatsappText || "");
                    setCopiedShare(false);
                    setCopiedWaText(false);
                    setMessage(
                      waPhone.trim()
                        ? `Prepared WhatsApp invoice link for ${waPhone.trim()} — opening WhatsApp.`
                        : "Prepared WhatsApp invoice link — choose the recipient in WhatsApp."
                    );
                    window.open(res.whatsappUrl, "_blank", "noopener,noreferrer");
                  }
                }}
                className="space-y-2 border-t border-[#C9D3DF] pt-3"
              >
                <Label className="text-[11px] font-semibold text-[#0A2540]">
                  2. Send to WhatsApp (with 30-day PDF &amp; UPI link)
                </Label>
                <div className="flex gap-2">
                  <Input
                    type="tel"
                    placeholder="+91 98201 44510 (or leave blank to pick chat)"
                    value={waPhone}
                    disabled={status === "DRAFT"}
                    onChange={(e) => setWaPhone(e.target.value)}
                  />
                  <button
                    type="submit"
                    disabled={busy || status === "DRAFT"}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#16A34A] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D] disabled:opacity-50"
                  >
                    <MessageCircle className="h-3.5 w-3.5" /> Send to WhatsApp
                  </button>
                </div>
                <Input
                  placeholder="Optional note for WhatsApp message..."
                  value={waNote}
                  disabled={status === "DRAFT"}
                  onChange={(e) => setWaNote(e.target.value)}
                />
              </form>

              <Button
                variant="outline"
                size="sm"
                className="w-full"
                disabled={busy || status === "DRAFT"}
                onClick={async () => {
                  const res = await postInvoiceAction({
                    action: "share_link",
                    recipientPhone: waPhone.trim() || undefined,
                    expiresInDays: 30,
                    allowPaymentLink: true
                  });
                  if (res?.shareUrl) {
                    setShareUrl(res.shareUrl);
                    setWhatsappUrl(res.whatsappUrl || "");
                    setWhatsappText(res.whatsappText || "");
                    setCopiedShare(false);
                    setMessage("Generated 30-day customer view link.");
                  }
                }}
              >
                <Share2 className="h-3.5 w-3.5" /> Generate 30-Day Customer View Link Only
              </Button>

              {shareUrl && (
                <div className="rounded bg-[#F4F6F9] p-2.5 text-xs space-y-2 border border-[#C9D3DF]">
                  <div className="break-all font-mono text-[11px]">{shareUrl}</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(shareUrl);
                          setCopiedShare(true);
                          setTimeout(() => setCopiedShare(false), 2000);
                        } catch {
                          setCopiedShare(false);
                        }
                      }}
                    >
                      <Copy className="h-3 w-3" /> {copiedShare ? "Copied!" : "Copy Link"}
                    </Button>
                    {whatsappText && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(whatsappText);
                            setCopiedWaText(true);
                            setTimeout(() => setCopiedWaText(false), 2000);
                          } catch {
                            setCopiedWaText(false);
                          }
                        }}
                      >
                        <Copy className="h-3 w-3" /> {copiedWaText ? "Copied!" : "Copy Message"}
                      </Button>
                    )}
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center rounded border border-[#C9D3DF] bg-white px-2.5 py-1 text-[#0A2540] font-medium text-xs hover:bg-slate-50"
                    >
                      Open View Link ↗
                    </a>
                    {whatsappUrl && (
                      <a
                        href={whatsappUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded bg-[#16A34A] px-3 py-1 text-white font-semibold text-xs hover:bg-[#15803D]"
                      >
                        <MessageCircle className="h-3 w-3" /> Open WhatsApp ↗
                      </a>
                    )}
                  </div>
                </div>
              )}

              {emailLogs.length > 0 && (
                <div className="text-[11px] text-[#5A6B80] space-y-1 border-t border-[#C9D3DF] pt-2">
                  <div className="font-semibold">Delivery Log:</div>
                  {emailLogs.map((l) => (
                    <div key={l.id}>
                      {l.status} → {l.toEmail} ({l.sentAt.slice(0, 16).replace("T", " ")})
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* Credit / Debit Notes */}
            {status !== "CANCELLED" && (
              <Card className="p-4 space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
                  Credit / Debit Notes
                </h2>
                <form onSubmit={handleIssueNote} className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <SelectNative
                      value={noteType}
                      onChange={(e) =>
                        setNoteType(e.target.value as "CREDIT" | "DEBIT")
                      }
                    >
                      <option value="CREDIT">Credit Note</option>
                      <option value="DEBIT">Debit Note</option>
                    </SelectNative>
                    <Input
                      type="number"
                      step="0.01"
                      placeholder="Taxable value"
                      value={noteRate}
                      onChange={(e) => setNoteRate(e.target.value)}
                    />
                  </div>
                  <Input
                    placeholder="Reason for Credit/Debit Note"
                    value={noteReason}
                    onChange={(e) => setNoteReason(e.target.value)}
                    required
                  />
                  <Button type="submit" variant="outline" size="sm" className="w-full" disabled={busy}>
                    Issue Linked Note
                  </Button>
                </form>

                {(creditNotes.length > 0 || debitNotes.length > 0) && (
                  <div className="border-t border-[#C9D3DF] pt-2 space-y-1.5 text-xs">
                    {creditNotes.map((cn) => (
                      <div key={cn.id} className="flex items-center justify-between">
                        <span>CN: {cn.noteNumber}</span>
                        <a
                          href={`/api/notes/${cn.id}/pdf?type=CREDIT`}
                          className="text-[#14B39A] font-semibold hover:underline"
                        >
                          Download PDF
                        </a>
                      </div>
                    ))}
                    {debitNotes.map((dn) => (
                      <div key={dn.id} className="flex items-center justify-between">
                        <span>DN: {dn.noteNumber}</span>
                        <a
                          href={`/api/notes/${dn.id}/pdf?type=DEBIT`}
                          className="text-[#14B39A] font-semibold hover:underline"
                        >
                          Download PDF
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )}

            {/* E-Invoicing IRN + QR (Phase 5) */}
            {status !== "CANCELLED" && (
              <Card className="p-4 space-y-2.5">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
                  GST E-Invoicing (IRN &amp; QR)
                </h2>
                {irn ? (
                  <div className="space-y-2">
                    <div className="text-[11px] font-mono break-all bg-[#F4F6F9] p-2 rounded border border-[#C9D3DF]">
                      IRN: {irn}
                    </div>
                    <div className="text-[11px] text-[#5A6B80]">
                      Ack No. {eInvoice.ackNo || "—"}
                      {eInvoice.ackDate
                        ? ` · ${new Date(eInvoice.ackDate).toLocaleDateString("en-GB")}`
                        : ""}
                    </div>
                    {eInvoice.qrDataUri && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={eInvoice.qrDataUri}
                        alt="Signed e-invoice QR code"
                        className="h-32 w-32 rounded border border-[#C9D3DF] bg-white p-1"
                      />
                    )}
                    <p className="text-[11px] text-emerald-700">
                      IRN and Signed QR are embedded in the invoice and PDFs.
                    </p>
                  </div>
                ) : eInvoice.eligibilityIssue ? (
                  <p className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded p-2">
                    {eInvoice.eligibilityIssue}
                  </p>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="w-full"
                    disabled={busy}
                    onClick={async () => {
                      const ok = await postInvoiceAction({ action: "generate_irn" });
                      if (ok) setMessage("IRN and Signed QR generated; PDFs refreshed.");
                    }}
                  >
                    <QrCode className="h-3.5 w-3.5" />{" "}
                    {busy ? "Generating..." : "Generate IRN & Signed QR"}
                  </Button>
                )}
              </Card>
            )}

            {/* Cancel Invoice */}
            {status !== "CANCELLED" && Number(totalPaise) === Number(balanceDuePaise) && (
              <Card className="p-4 space-y-2 border-red-200">
                <h2 className="text-xs font-bold uppercase tracking-wider text-red-600">
                  Cancel Issued Invoice
                </h2>
                <Input
                  placeholder="Cancellation reason (number stays reserved)"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                />
                <Button
                  variant="danger"
                  size="sm"
                  className="w-full"
                  disabled={busy || cancelReason.trim().length < 3}
                  onClick={() =>
                    void postInvoiceAction({
                      action: "cancel",
                      reason: cancelReason
                    })
                  }
                >
                  <Ban className="h-3.5 w-3.5" /> Cancel Invoice
                </Button>
              </Card>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

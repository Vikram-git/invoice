"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { useRouter } from "next/navigation";
import {
  buildInvoiceRenderModel,
  type BankSnapshotData,
  type CopyLabel,
  type CustomerSnapshotData,
  type IssuerSnapshotData
} from "@/lib/pdf/invoice-template-model";
import { parseDateInputToUtc } from "@/lib/indian-format";
import { InvoicePaperPreview } from "@/components/invoice-paper-preview";
import { PaymentMethodsPanel } from "@/components/payment-methods-panel";
import { buildUpiUri, type PaymentMethodsConfig } from "@/lib/payment-methods";
import {
  Button,
  Card,
  Input,
  Label,
  SelectNative,
  Textarea
} from "@/components/ui/primitives";
import { Plus, Trash2 } from "lucide-react";

export interface StudioCustomer {
  id: string;
  legalName: string;
  addressLine1: string;
  addressLine2: string | null;
  addressLine3: string | null;
  country: string;
  stateName: string;
  stateCode: string;
  defaultPlaceOfSupplyState: string;
  defaultPlaceOfSupplyCode: string;
  gstin: string | null;
  pan: string | null;
  contactPerson: string | null;
  contactEmailOrPhone: string | null;
  defaultCurrency: string;
  defaultDueDays: number | null;
}

export interface StudioServiceItem {
  id: string;
  itemType: "SERVICE" | "GOODS";
  name: string;
  description: string;
  sacOrHsnCode: string;
  defaultRatePaise: string;
  defaultQty: string;
  unit: string | null;
  taxRateBps: number;
}

export interface StudioSacRef {
  code: string;
  itemType: "SERVICE" | "GOODS";
  description: string;
  useFor: string | null;
}

export interface StudioStateRef {
  code: string;
  name: string;
  isExportPseudo: boolean;
}

export interface StudioInitialInvoice {
  id?: string;
  customerId: string;
  invoiceDate: string;
  dueDays: string;
  referenceLabel: string;
  poNumber: string;
  poDate: string;
  projectName: string;
  reverseCharge: boolean;
  placeOfSupplyCode: string;
  gstRatePct: number;
  isExportLut: boolean;
  lutNumber: string;
  currencyCode: string;
  exchangeRateInr: number;
  allowMoreThan8Lines: boolean;
  tdsNote: string;
  otherNotes: string;
  paymentMethods: PaymentMethodsConfig;
  lines: Array<{
    serviceItemId?: string | null;
    itemType: "SERVICE" | "GOODS";
    description: string;
    sacOrHsnCode: string;
    unit?: string | null;
    quantity: number;
    unitRateRupees: number;
    discountRupees: number;
    taxRatePct?: number;
  }>;
}

export function InvoiceStudio({
  issuer,
  bank,
  logoDataUri,
  signatureDataUri,
  customers,
  serviceItems,
  states,
  sacCodes,
  initial
}: {
  issuer: IssuerSnapshotData;
  bank: BankSnapshotData;
  logoDataUri: string | null;
  signatureDataUri: string | null;
  customers: StudioCustomer[];
  serviceItems: StudioServiceItem[];
  states: StudioStateRef[];
  sacCodes: StudioSacRef[];
  initial: StudioInitialInvoice;
}) {
  const router = useRouter();
  const [form, setForm] = useState<StudioInitialInvoice>(initial);
  const [copyLabel, setCopyLabel] = useState<CopyLabel>("ORIGINAL FOR RECIPIENT");
  const [advancedMode, setAdvancedMode] = useState<boolean>(
    initial.allowMoreThan8Lines ||
      initial.isExportLut ||
      initial.currencyCode !== "INR" ||
      initial.lines.some((l) => l.discountRupees > 0 || l.itemType === "GOODS")
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === form.customerId) ?? customers[0],
    [customers, form.customerId]
  );

  const selectedPosState = useMemo(
    () =>
      states.find((s) => s.code === form.placeOfSupplyCode)?.name ||
      selectedCustomer?.defaultPlaceOfSupplyState ||
      issuer.stateName,
    [states, form.placeOfSupplyCode, selectedCustomer, issuer.stateName]
  );

  const [paymentQrDataUri, setPaymentQrDataUri] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (form.paymentMethods.qrCode && bank.upiId && form.currencyCode === "INR") {
      void QRCode.toDataURL(
        buildUpiUri({ vpa: bank.upiId, payeeName: issuer.legalName }),
        { margin: 1, width: 200 }
      ).then((uri) => {
        if (!cancelled) setPaymentQrDataUri(uri);
      });
    } else {
      setPaymentQrDataUri(null);
    }
    return () => {
      cancelled = true;
    };
  }, [form.paymentMethods.qrCode, form.currencyCode, bank.upiId, issuer.legalName]);

  const liveModel = useMemo(() => {
    const custSnap: CustomerSnapshotData = selectedCustomer
      ? {
          legalName: selectedCustomer.legalName,
          addressLine1: selectedCustomer.addressLine1,
          addressLine2: selectedCustomer.addressLine2,
          addressLine3: selectedCustomer.addressLine3,
          country: selectedCustomer.country,
          stateName: selectedCustomer.stateName,
          stateCode: selectedCustomer.stateCode,
          gstin: selectedCustomer.gstin,
          pan: selectedCustomer.pan,
          contactPerson: selectedCustomer.contactPerson,
          contactEmailOrPhone: selectedCustomer.contactEmailOrPhone
        }
      : {
          legalName: "Select a customer",
          addressLine1: "—",
          addressLine2: null,
          addressLine3: null,
          stateName: issuer.stateName,
          stateCode: issuer.stateCode,
          gstin: null,
          pan: null,
          contactPerson: null,
          contactEmailOrPhone: null
        };

    let invDate: Date;
    try {
      invDate = parseDateInputToUtc(form.invoiceDate);
    } catch {
      invDate = new Date();
    }
    let poDateParsed: Date | null = null;
    if (form.poDate.trim()) {
      try {
        poDateParsed = parseDateInputToUtc(form.poDate);
      } catch {
        poDateParsed = null;
      }
    }

    const dueDaysVal =
      form.dueDays.trim() === "" ? null : Number(form.dueDays);

    return buildInvoiceRenderModel({
      copyLabel,
      invoiceNumber: null,
      status: "DRAFT",
      invoiceDate: invDate,
      dueDays: Number.isFinite(dueDaysVal as number) ? dueDaysVal : null,
      referenceLabel: form.referenceLabel || "PO / WO no.",
      poNumber: form.poNumber || null,
      poDate: poDateParsed,
      projectName: form.projectName || null,
      reverseCharge: form.reverseCharge,
      placeOfSupplyState: selectedPosState,
      placeOfSupplyCode: form.placeOfSupplyCode,
      gstRateBps: Math.round(Number(form.gstRatePct || 0) * 100),
      isExportLut: form.isExportLut,
      lutNumber: form.lutNumber || null,
      currencyCode: form.currencyCode || "INR",
      exchangeRateInr: form.exchangeRateInr || 1,
      tdsNote: form.tdsNote || null,
      otherNotes: form.otherNotes || null,
      issuer,
      bank: { ...bank, paymentMethods: form.paymentMethods },
      paymentQrDataUri,
      customer: custSnap,
      logoDataUri,
      signatureDataUri,
      lines: form.lines.map((l) => ({
        itemType: l.itemType,
        description: l.description,
        sacOrHsnCode: l.sacOrHsnCode || "998314",
        unit: l.unit || null,
        quantity: l.quantity || 0,
        unitRatePaise: BigInt(Math.round((Number(l.unitRateRupees) || 0) * 100)),
        discountPaise: BigInt(Math.round((Number(l.discountRupees) || 0) * 100)),
        ...(advancedMode && l.taxRatePct !== undefined
          ? { taxRateBps: Math.round(l.taxRatePct * 100) }
          : {})
      }))
    });
  }, [
    form,
    copyLabel,
    selectedCustomer,
    selectedPosState,
    issuer,
    bank,
    paymentQrDataUri,
    logoDataUri,
    signatureDataUri,
    advancedMode
  ]);

  function handleCustomerChange(customerId: string) {
    const cust = customers.find((c) => c.id === customerId);
    setForm((prev) => ({
      ...prev,
      customerId,
      placeOfSupplyCode: cust?.defaultPlaceOfSupplyCode || prev.placeOfSupplyCode,
      dueDays:
        cust?.defaultDueDays !== null && cust?.defaultDueDays !== undefined
          ? String(cust.defaultDueDays)
          : prev.dueDays
    }));
  }

  function applyCatalogueItem(lineIdx: number, itemId: string) {
    const item = serviceItems.find((s) => s.id === itemId);
    if (!item) return;
    setForm((prev) => {
      const nextLines = [...prev.lines];
      const existing = nextLines[lineIdx];
      if (!existing) return prev;
      nextLines[lineIdx] = {
        ...existing,
        serviceItemId: item.id,
        itemType: item.itemType,
        description: item.description,
        sacOrHsnCode: item.sacOrHsnCode,
        unit: item.unit,
        quantity: Number(item.defaultQty || 1),
        unitRateRupees: Number(item.defaultRatePaise) / 100,
        taxRatePct: item.taxRateBps / 100
      };
      return { ...prev, lines: nextLines };
    });
  }

  function addLine() {
    const maxLines = advancedMode ? 50 : 8;
    if (form.lines.length >= maxLines) return;
    setForm((prev) => ({
      ...prev,
      lines: [
        ...prev.lines,
        {
          itemType: "SERVICE",
          description: "",
          sacOrHsnCode: "998314",
          quantity: 1,
          unitRateRupees: 0,
          discountRupees: 0,
          taxRatePct: prev.gstRatePct
        }
      ]
    }));
  }

  function removeLine(idx: number) {
    if (form.lines.length <= 1) return;
    setForm((prev) => ({
      ...prev,
      lines: prev.lines.filter((_, i) => i !== idx)
    }));
  }

  async function saveDraftOrIssue(issueImmediately: boolean) {
    setError("");
    setSaving(true);
    try {
      const payload = {
        ...form,
        allowMoreThan8Lines: advancedMode,
        dueDays: form.dueDays.trim() === "" ? null : Number(form.dueDays)
      };

      const url = form.id ? `/api/invoices/${form.id}` : "/api/invoices";
      const method = form.id ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = (await res.json()) as {
        error?: string;
        invoice?: { id: string };
      };
      if (!res.ok || !data.invoice) {
        setError(data.error || "Failed to save invoice draft");
        return;
      }

      if (issueImmediately) {
        const issueRes = await fetch(`/api/invoices/${data.invoice.id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "issue" })
        });
        const issueData = (await issueRes.json()) as { error?: string };
        if (!issueRes.ok) {
          setError(issueData.error || "Saved draft, but issuing failed");
          router.push(`/invoices/${data.invoice.id}`);
          return;
        }
      }

      router.push(`/invoices/${data.invoice.id}`);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0A2540]">
            {form.id ? "Edit Draft Invoice" : "Create New Invoice"}
          </h1>
          <p className="text-xs text-[#5A6B80]">
            Live preview matches the printed A4 sheet identically. Drafts can be edited; issued invoices are locked.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SelectNative
            value={copyLabel}
            onChange={(e) => setCopyLabel(e.target.value as CopyLabel)}
            className="w-56 text-xs"
            aria-label="Invoice copy label"
          >
            <option value="ORIGINAL FOR RECIPIENT">ORIGINAL FOR RECIPIENT</option>
            <option value="DUPLICATE FOR SUPPLIER">DUPLICATE FOR SUPPLIER</option>
          </SelectNative>
          <Button
            variant="outline"
            onClick={() => void saveDraftOrIssue(false)}
            disabled={saving || customers.length === 0}
          >
            {saving ? "Saving..." : "Save Draft"}
          </Button>
          <Button
            variant="teal"
            onClick={() => void saveDraftOrIssue(true)}
            disabled={saving || customers.length === 0}
          >
            {saving ? "Issuing..." : "Issue & Lock Invoice"}
          </Button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="no-print rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700"
        >
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 2xl:grid-cols-12 gap-6 items-start">
        {/* Form Column */}
        <div className="no-print 2xl:col-span-5 space-y-4">
          <Card className="p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
              1. Customer &amp; Place of Supply
            </h2>
            <div>
              <Label htmlFor="customer-select">Customer (Bill to) *</Label>
              <SelectNative
                id="customer-select"
                value={form.customerId}
                onChange={(e) => handleCustomerChange(e.target.value)}
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.legalName} ({c.stateName})
                  </option>
                ))}
              </SelectNative>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="pos-select">Place of supply *</Label>
                <SelectNative
                  id="pos-select"
                  value={form.placeOfSupplyCode}
                  onChange={(e) =>
                    setForm({ ...form, placeOfSupplyCode: e.target.value })
                  }
                >
                  {states
                    .filter((s) => advancedMode || !s.isExportPseudo)
                    .map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.name} ({s.code})
                      </option>
                    ))}
                </SelectNative>
              </div>
              <div>
                <Label htmlFor="gst-rate">GST Rate (%)</Label>
                <Input
                  id="gst-rate"
                  type="number"
                  step="0.1"
                  min={0}
                  max={28}
                  value={form.gstRatePct}
                  onChange={(e) =>
                    setForm({ ...form, gstRatePct: Number(e.target.value) })
                  }
                />
              </div>
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
              2. Dates, PO &amp; Project
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label htmlFor="inv-date">Invoice Date *</Label>
                <Input
                  id="inv-date"
                  type="date"
                  value={form.invoiceDate}
                  onChange={(e) => setForm({ ...form, invoiceDate: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="due-days">Due in (days) — blank = As per PO</Label>
                <Input
                  id="due-days"
                  type="number"
                  min={0}
                  max={365}
                  placeholder="As per PO"
                  value={form.dueDays}
                  onChange={(e) => setForm({ ...form, dueDays: e.target.value })}
                />
              </div>
              <div>
                <Label>Reference Label</Label>
                <SelectNative
                  value={form.referenceLabel}
                  onChange={(e) =>
                    setForm({ ...form, referenceLabel: e.target.value })
                  }
                >
                  <option value="PO / WO no.">PO / WO no.</option>
                  <option value="Reference">Reference</option>
                </SelectNative>
              </div>
              <div>
                <Label>PO / Reference Number</Label>
                <Input
                  value={form.poNumber}
                  onChange={(e) => setForm({ ...form, poNumber: e.target.value })}
                  placeholder="PO-2026-1045"
                />
              </div>
              <div>
                <Label>PO Date (optional)</Label>
                <Input
                  type="date"
                  value={form.poDate}
                  onChange={(e) => setForm({ ...form, poDate: e.target.value })}
                />
              </div>
              <div>
                <Label>Project</Label>
                <Input
                  value={form.projectName}
                  onChange={(e) => setForm({ ...form, projectName: e.target.value })}
                  placeholder="AI demand forecasting pilot"
                />
              </div>
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
                3. Line Items ({form.lines.length}/{advancedMode ? "50" : "8"})
              </h2>
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-[#5A6B80]">
                <input
                  type="checkbox"
                  checked={advancedMode}
                  onChange={(e) => setAdvancedMode(e.target.checked)}
                  className="accent-[#14B39A]"
                />
                Advanced (HSN / Discounts / &gt;8 lines / FX)
              </label>
            </div>

            {advancedMode && (
              <div className="rounded border border-[#C9D3DF] bg-[#F4F6F9] p-3 grid grid-cols-3 gap-2">
                <div>
                  <Label>Currency</Label>
                  <SelectNative
                    value={form.currencyCode}
                    onChange={(e) =>
                      setForm({ ...form, currencyCode: e.target.value })
                    }
                  >
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </SelectNative>
                </div>
                <div>
                  <Label>FX to INR</Label>
                  <Input
                    type="number"
                    step="0.01"
                    value={form.exchangeRateInr}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        exchangeRateInr: Number(e.target.value || 1)
                      })
                    }
                  />
                </div>
                <div className="flex items-center gap-1.5 pt-5">
                  <input
                    id="lut-export"
                    type="checkbox"
                    checked={form.isExportLut}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        isExportLut: e.target.checked,
                        placeOfSupplyCode: e.target.checked
                          ? "96"
                          : form.placeOfSupplyCode
                      })
                    }
                    className="accent-[#14B39A]"
                  />
                  <label htmlFor="lut-export" className="text-xs font-semibold">
                    LUT Export (0%)
                  </label>
                </div>
              </div>
            )}

            <div className="space-y-3">
              {form.lines.map((ln, idx) => (
                <div
                  key={idx}
                  className="rounded-md border border-[#C9D3DF] bg-[#F4F6F9]/50 p-3 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#0A2540]">
                      Line #{idx + 1}
                    </span>
                    <div className="flex items-center gap-2">
                      {serviceItems.length > 0 && (
                        <SelectNative
                          className="h-7 text-xs w-48"
                          defaultValue=""
                          onChange={(e) => {
                            if (e.target.value) applyCatalogueItem(idx, e.target.value);
                          }}
                        >
                          <option value="">Pick from catalogue...</option>
                          {serviceItems.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </SelectNative>
                      )}
                      {form.lines.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeLine(idx)}
                          className="text-red-600 hover:text-red-700 p-1"
                          aria-label={`Remove line ${idx + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <Input
                      placeholder="Description of service"
                      value={ln.description}
                      onChange={(e) => {
                        const next = [...form.lines];
                        next[idx] = { ...ln, description: e.target.value };
                        setForm({ ...form, lines: next });
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <Label>SAC / HSN</Label>
                      <Input
                        list="sac-options"
                        value={ln.sacOrHsnCode}
                        onChange={(e) => {
                          const next = [...form.lines];
                          next[idx] = { ...ln, sacOrHsnCode: e.target.value };
                          setForm({ ...form, lines: next });
                        }}
                      />
                    </div>
                    <div>
                      <Label>Qty</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0.01"
                        value={ln.quantity}
                        onChange={(e) => {
                          const next = [...form.lines];
                          next[idx] = { ...ln, quantity: Number(e.target.value) };
                          setForm({ ...form, lines: next });
                        }}
                      />
                    </div>
                    <div>
                      <Label>Rate ({form.currencyCode})</Label>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        value={ln.unitRateRupees}
                        onChange={(e) => {
                          const next = [...form.lines];
                          next[idx] = {
                            ...ln,
                            unitRateRupees: Number(e.target.value)
                          };
                          setForm({ ...form, lines: next });
                        }}
                      />
                    </div>
                  </div>

                  {advancedMode && (
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div>
                        <Label>Type</Label>
                        <SelectNative
                          value={ln.itemType}
                          onChange={(e) => {
                            const next = [...form.lines];
                            next[idx] = {
                              ...ln,
                              itemType: e.target.value as "SERVICE" | "GOODS"
                            };
                            setForm({ ...form, lines: next });
                          }}
                        >
                          <option value="SERVICE">Service (SAC)</option>
                          <option value="GOODS">Goods (HSN)</option>
                        </SelectNative>
                      </div>
                      <div>
                        <Label>Discount</Label>
                        <Input
                          type="number"
                          min="0"
                          step="0.01"
                          value={ln.discountRupees}
                          onChange={(e) => {
                            const next = [...form.lines];
                            next[idx] = {
                              ...ln,
                              discountRupees: Number(e.target.value)
                            };
                            setForm({ ...form, lines: next });
                          }}
                        />
                      </div>
                      <div>
                        <Label>Line GST %</Label>
                        <Input
                          type="number"
                          min="0"
                          max="28"
                          value={ln.taxRatePct ?? form.gstRatePct}
                          onChange={(e) => {
                            const next = [...form.lines];
                            next[idx] = {
                              ...ln,
                              taxRatePct: Number(e.target.value)
                            };
                            setForm({ ...form, lines: next });
                          }}
                        />
                      </div>
                    </div>
                  )}
                </div>
              ))}

              <datalist id="sac-options">
                {sacCodes.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} — {s.description}
                  </option>
                ))}
              </datalist>

              <Button
                variant="outline"
                size="sm"
                onClick={addLine}
                disabled={form.lines.length >= (advancedMode ? 50 : 8)}
                className="w-full"
              >
                <Plus className="h-3.5 w-3.5" /> Add Line Item
              </Button>
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
              4. TDS &amp; Optional Notes
            </h2>
            <div>
              <Label>TDS Note</Label>
              <Input
                value={form.tdsNote}
                onChange={(e) => setForm({ ...form, tdsNote: e.target.value })}
              />
            </div>
            <div>
              <Label>Other Notes (optional)</Label>
              <Textarea
                rows={2}
                value={form.otherNotes}
                onChange={(e) => setForm({ ...form, otherNotes: e.target.value })}
              />
            </div>
          </Card>

          <Card className="p-4 space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
              5. Payment Methods Accepted
            </h2>
            <PaymentMethodsPanel
              value={form.paymentMethods}
              onChange={(next) => setForm({ ...form, paymentMethods: next })}
              upiId={bank.upiId}
            />
            <p className="text-[11px] text-[#5A6B80]">
              Selected methods are printed on the invoice. The QR Code toggle adds a UPI payment QR
              (INR invoices only). Frozen when the invoice is issued.
            </p>
          </Card>
        </div>

        {/* Live A4 Sheet Preview Column */}
        <div className="2xl:col-span-7">
          <InvoicePaperPreview model={liveModel} compact />
        </div>
      </div>
    </div>
  );
}

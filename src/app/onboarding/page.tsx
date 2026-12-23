"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label, SelectNative } from "@/components/ui/primitives";

interface StateOption {
  code: string;
  name: string;
  isExportPseudo: boolean;
}

export default function OnboardingPage() {
  const router = useRouter();
  const [states, setStates] = useState<StateOption[]>([]);
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    legalName: "",
    addressLine1: "",
    addressLine2: "",
    stateCode: "27",
    isGstRegistered: true,
    gstin: "",
    pan: "",
    cin: "",
    udyamNumber: "",
    email: "",
    website: "",
    phone: "",
    signingForText: "",
    signatoryName: "",
    signatoryDesignation: "",
    bankAccountName: "",
    bankName: "",
    bankAccountNumber: "",
    bankIfsc: "",
    bankBranch: "",
    invoicePrefix: "INV",
    startingInvoiceNumber: 1,
    defaultGstRatePct: 18,
    defaultDueDays: 15,
    defaultReferenceLabel: "PO / WO no.",
    acknowledgeNoEInvoice: true
  });

  useEffect(() => {
    fetch("/api/reference")
      .then((r) => r.json())
      .then((d: { states?: StateOption[] }) => {
        setStates((d.states || []).filter((s) => !s.isExportPseudo));
      })
      .catch(() => undefined);
  }, []);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setSaving(true);
    try {
      const payload = {
        ...form,
        signingForText: form.signingForText || `For ${form.legalName}`,
        bankAccountName: form.bankAccountName || form.legalName
      };

      const res = await fetch("/api/companies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = (await res.json()) as { error?: string; companyId?: string };
      if (!res.ok) {
        setError(data.error || "Failed to onboard company");
        return;
      }

      if (logoFile) {
        const fd = new FormData();
        fd.append("kind", "logo");
        fd.append("file", logoFile);
        await fetch("/api/companies/upload-branding", { method: "POST", body: fd });
      }

      router.push("/dashboard");
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#F4F6F9] py-10 px-4">
      <div className="mx-auto max-w-3xl space-y-6">
        <div>
          <div className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
            Company Onboarding
          </div>
          <h1 className="text-2xl font-bold text-[#0A2540] mt-1">
            Set up your Indian business profile
          </h1>
          <p className="text-xs text-[#5A6B80] mt-1">
            These details populate the From, Bank, Declaration, and Footer sections of your invoices.
          </p>
        </div>

        <div
          role="note"
          className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-xs text-amber-950"
        >
          <strong className="font-bold">Important GST E-Invoicing Notice:</strong>{" "}
          Not suitable for businesses that must issue GST e-invoices unless Phase 5 GSP credentials are configured in Settings.
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-6">
          <Card className="p-6 space-y-4">
            <h2 className="text-sm font-bold text-[#0A2540] border-b border-[#C9D3DF] pb-2">
              1. Legal Entity &amp; GST Registration
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <Label>Legal name *</Label>
                <Input
                  required
                  value={form.legalName}
                  onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                  placeholder="ExlAthena Technologies Private Limited"
                />
              </div>
              <div>
                <Label>Address line 1 *</Label>
                <Input
                  required
                  value={form.addressLine1}
                  onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
                />
              </div>
              <div>
                <Label>Address line 2 (City &amp; PIN) *</Label>
                <Input
                  required
                  value={form.addressLine2}
                  onChange={(e) => setForm({ ...form, addressLine2: e.target.value })}
                />
              </div>
              <div>
                <Label>State *</Label>
                <SelectNative
                  value={form.stateCode}
                  onChange={(e) => setForm({ ...form, stateCode: e.target.value })}
                >
                  {states.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.code})
                    </option>
                  ))}
                </SelectNative>
              </div>
              <div className="flex items-center gap-2 pt-5">
                <input
                  id="gstReg"
                  type="checkbox"
                  checked={form.isGstRegistered}
                  onChange={(e) =>
                    setForm({ ...form, isGstRegistered: e.target.checked })
                  }
                  className="h-4 w-4 accent-[#14B39A]"
                />
                <label htmlFor="gstReg" className="text-xs font-semibold text-[#0A2540]">
                  Registered under GST (Yes = TAX INVOICE, No = INVOICE)
                </label>
              </div>
              {form.isGstRegistered && (
                <div>
                  <Label>GSTIN (15 characters) *</Label>
                  <Input
                    required
                    maxLength={15}
                    value={form.gstin}
                    onChange={(e) =>
                      setForm({ ...form, gstin: e.target.value.toUpperCase() })
                    }
                    placeholder="27AAKCE0766E1ZN"
                  />
                </div>
              )}
              <div>
                <Label>PAN (10 characters) *</Label>
                <Input
                  required
                  maxLength={10}
                  value={form.pan}
                  onChange={(e) =>
                    setForm({ ...form, pan: e.target.value.toUpperCase() })
                  }
                  placeholder="AAKCE0766E"
                />
              </div>
              <div>
                <Label>CIN (optional)</Label>
                <Input
                  maxLength={21}
                  value={form.cin}
                  onChange={(e) =>
                    setForm({ ...form, cin: e.target.value.toUpperCase() })
                  }
                />
              </div>
              <div>
                <Label>MSME Udyam No. (prints MSMED Act s.16 clause when filled)</Label>
                <Input
                  value={form.udyamNumber}
                  onChange={(e) =>
                    setForm({ ...form, udyamNumber: e.target.value.toUpperCase() })
                  }
                  placeholder="UDYAM-MH-00-0000000"
                />
              </div>
              <div>
                <Label>Company Email *</Label>
                <Input
                  type="email"
                  required
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
              </div>
              <div>
                <Label>Phone</Label>
                <Input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              </div>
              <div>
                <Label>Website</Label>
                <Input
                  value={form.website}
                  onChange={(e) => setForm({ ...form, website: e.target.value })}
                />
              </div>
              <div>
                <Label>Company Logo (PNG/JPEG, max 2 MB)</Label>
                <Input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
                />
              </div>
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="text-sm font-bold text-[#0A2540] border-b border-[#C9D3DF] pb-2">
              2. Bank Account &amp; Authorised Signatory
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Account Name *</Label>
                <Input
                  required
                  value={form.bankAccountName}
                  onChange={(e) =>
                    setForm({ ...form, bankAccountName: e.target.value })
                  }
                />
              </div>
              <div>
                <Label>Bank Name *</Label>
                <Input
                  required
                  value={form.bankName}
                  onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                />
              </div>
              <div>
                <Label>Account Number *</Label>
                <Input
                  required
                  value={form.bankAccountNumber}
                  onChange={(e) =>
                    setForm({ ...form, bankAccountNumber: e.target.value })
                  }
                />
              </div>
              <div>
                <Label>IFSC *</Label>
                <Input
                  required
                  maxLength={11}
                  value={form.bankIfsc}
                  onChange={(e) =>
                    setForm({ ...form, bankIfsc: e.target.value.toUpperCase() })
                  }
                  placeholder="PUNB0023210"
                />
              </div>
              <div className="sm:col-span-2">
                <Label>Branch *</Label>
                <Input
                  required
                  value={form.bankBranch}
                  onChange={(e) => setForm({ ...form, bankBranch: e.target.value })}
                />
              </div>
              <div>
                <Label>Signatory Name (optional)</Label>
                <Input
                  value={form.signatoryName}
                  onChange={(e) => setForm({ ...form, signatoryName: e.target.value })}
                />
              </div>
              <div>
                <Label>Signatory Designation (optional)</Label>
                <Input
                  value={form.signatoryDesignation}
                  onChange={(e) =>
                    setForm({ ...form, signatoryDesignation: e.target.value })
                  }
                />
              </div>
              <div>
                <Label>Invoice Number Prefix (e.g. EXA)</Label>
                <Input
                  required
                  maxLength={8}
                  value={form.invoicePrefix}
                  onChange={(e) =>
                    setForm({ ...form, invoicePrefix: e.target.value.toUpperCase() })
                  }
                />
              </div>
              <div>
                <Label>Starting Invoice Number (Current FY)</Label>
                <Input
                  type="number"
                  min={1}
                  value={form.startingInvoiceNumber}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      startingInvoiceNumber: Number(e.target.value || 1)
                    })
                  }
                />
              </div>
            </div>
          </Card>

          <div className="flex justify-end">
            <Button type="submit" variant="teal" size="lg" disabled={saving}>
              {saving ? "Creating workspace..." : "Complete Company Setup"}
            </Button>
          </div>
        </form>
      </div>
    </main>
  );
}

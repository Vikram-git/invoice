"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Label, SelectNative } from "@/components/ui/primitives";
import { PaymentMethodsPanel } from "@/components/payment-methods-panel";
import { normalizePaymentMethods } from "@/lib/payment-methods";
import { Trash2 } from "lucide-react";

interface CompanyProfile {
  legalName: string;
  addressLine1: string;
  addressLine2: string | null;
  stateName: string;
  stateCode: string;
  isGstRegistered: boolean;
  gstin: string | null;
  pan: string | null;
  cin: string | null;
  udyamNumber: string | null;
  email: string;
  website: string | null;
  phone: string | null;
  bankAccountName: string;
  bankName: string;
  bankAccountNumber: string;
  bankIfsc: string;
  bankBranch: string | null;
  enablePaymentLink: boolean;
  upiId: string | null;
  paymentMethods?: unknown;
  signingForText: string;
  signatoryName: string | null;
  signatoryDesignation: string | null;
  invoicePrefix: string;
  defaultGstRateBps: number;
  defaultDueDays: number | null;
}

interface MemberItem {
  id: string;
  role: string;
  user: { id: string; name: string; email: string };
}

interface InviteItem {
  id: string;
  email: string;
  role: string;
  token: string;
}

interface AuditItem {
  id: string;
  action: string;
  entityType: string;
  createdAt: string;
  actor: { name: string; email: string } | null;
}

interface SubInfo {
  plan?: string;
  planTier?: string;
  seatLimit: number;
  invoicesPerMonthLimit?: number;
  monthlyInvoiceCap?: number;
}

export default function SettingsPage() {
  const router = useRouter();
  const [company, setCompany] = useState<CompanyProfile | null>(null);
  const [members, setMembers] = useState<MemberItem[]>([]);
  const [invites, setInvites] = useState<InviteItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditItem[]>([]);
  const [subscription, setSubscription] = useState<SubInfo | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Team invite
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("ACCOUNTANT");
  const [lastInviteUrl, setLastInviteUrl] = useState("");

  // 2FA setup
  const [totpQr, setTotpQr] = useState("");
  const [totpCode, setTotpCode] = useState("");

  const loadAll = useCallback(async () => {
    const [cRes, tRes, sRes, aRes] = await Promise.all([
      fetch("/api/companies"),
      fetch("/api/team"),
      fetch("/api/subscription"),
      fetch("/api/audit-logs")
    ]);
    const cData = (await cRes.json()) as {
      activeCompany?: CompanyProfile;
      currentCompany?: CompanyProfile;
    };
    const tData = (await tRes.json()) as {
      memberships?: MemberItem[];
      invitations?: InviteItem[];
    };
    const sData = (await sRes.json()) as { subscription?: SubInfo };
    const aData = (await aRes.json()) as { logs?: AuditItem[] };

    const resolvedCompany = cData.activeCompany || cData.currentCompany;
    if (resolvedCompany) setCompany(resolvedCompany);
    setMembers(tData.memberships || []);
    setInvites(tData.invitations || []);
    if (sData.subscription) setSubscription(sData.subscription);
    setAuditLogs(aData.logs || []);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function saveCompany(e: React.FormEvent) {
    e.preventDefault();
    if (!company) return;
    setError("");
    setMessage("");
    const res = await fetch("/api/companies", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...company,
        defaultGstRatePct: company.defaultGstRateBps / 100
      })
    });
    const d = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(d.error || "Failed to update company settings");
      return;
    }
    setMessage("Company settings saved. Previously issued invoices remain unchanged.");
    router.refresh();
  }

  async function uploadBranding(kind: "logo" | "signature", file: File) {
    const fd = new FormData();
    fd.set("kind", kind);
    fd.set("file", file);
    const res = await fetch("/api/companies/upload-branding", {
      method: "POST",
      body: fd
    });
    if (res.ok) {
      setMessage(`Uploaded company ${kind} image.`);
      router.refresh();
    } else {
      const d = (await res.json()) as { error?: string };
      setError(d.error || "Upload failed");
    }
  }

  async function inviteStaff(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/team", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: inviteEmail, role: inviteRole })
    });
    const d = (await res.json()) as { acceptUrl?: string; inviteUrl?: string; error?: string };
    if (!res.ok) {
      setError(d.error || "Invite failed");
      return;
    }
    setLastInviteUrl(d.acceptUrl || d.inviteUrl || "");
    setInviteEmail("");
    await loadAll();
  }

  async function updateMember(m: MemberItem, patch: { role?: string; isActive?: boolean }) {
    if (
      patch.isActive === false &&
      !window.confirm(`Remove ${m.user.name} (${m.user.email}) from this company?`)
    ) {
      return;
    }
    setError("");
    setMessage("");
    const res = await fetch("/api/team", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ membershipId: m.id, ...patch })
    });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(d.error || "Could not update team member");
      return;
    }
    setMessage(
      patch.isActive === false
        ? `Removed ${m.user.name} from the team.`
        : `Updated ${m.user.name}'s role to ${patch.role}.`
    );
    await loadAll();
  }

  async function revokeInvite(inv: InviteItem) {
    if (!window.confirm(`Revoke the pending invitation for ${inv.email}?`)) return;
    setError("");
    setMessage("");
    const res = await fetch(`/api/team?invitationId=${inv.id}`, { method: "DELETE" });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setError(d.error || "Could not revoke invitation");
      return;
    }
    setMessage(`Revoked invitation for ${inv.email}.`);
    await loadAll();
  }

  async function setup2fa() {
    const res = await fetch("/api/auth/2fa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "setup" })
    });
    const d = (await res.json()) as { qrDataUrl?: string };
    if (d.qrDataUrl) setTotpQr(d.qrDataUrl);
  }

  async function enable2fa() {
    const res = await fetch("/api/auth/2fa", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "enable", code: totpCode })
    });
    if (res.ok) {
      setTotpQr("");
      setTotpCode("");
      setMessage("Two-Factor Authentication (TOTP) enabled on your account.");
    } else {
      setError("Invalid 6-digit TOTP verification code.");
    }
  }

  async function changePlan(planTier: string) {
    await fetch("/api/subscription", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ planTier })
    });
    setMessage(`Updated subscription plan to ${planTier}.`);
    await loadAll();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#0A2540]">
          Company Settings, Team RBAC, Security &amp; Audit Log
        </h1>
        <p className="text-xs text-[#5A6B80]">
          Changes apply only to Drafts and future invoices. Issued invoices keep their frozen snapshots.
        </p>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}
      {message && (
        <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {message}
        </div>
      )}

      {company && (
        <Card className="p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#0A2540]">
            1. Legal Entity, GST/MSME &amp; Bank Details
          </h2>
          <form onSubmit={saveCompany} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label>Legal Name</Label>
              <Input
                value={company.legalName}
                onChange={(e) =>
                  setCompany({ ...company, legalName: e.target.value })
                }
              />
            </div>
            <div>
              <Label>GSTIN</Label>
              <Input
                value={company.gstin || ""}
                onChange={(e) =>
                  setCompany({
                    ...company,
                    gstin: e.target.value.toUpperCase() || null
                  })
                }
              />
            </div>
            <div>
              <Label>Udyam MSME Reg. No. (controls s.16 clause)</Label>
              <Input
                value={company.udyamNumber || ""}
                placeholder="Blank hides MSME clause on invoice"
                onChange={(e) =>
                  setCompany({
                    ...company,
                    udyamNumber: e.target.value || null
                  })
                }
              />
            </div>
            <div>
              <Label>Bank Name</Label>
              <Input
                value={company.bankName}
                onChange={(e) =>
                  setCompany({ ...company, bankName: e.target.value })
                }
              />
            </div>
            <div>
              <Label>Bank Account Number</Label>
              <Input
                value={company.bankAccountNumber}
                onChange={(e) =>
                  setCompany({ ...company, bankAccountNumber: e.target.value })
                }
              />
            </div>
            <div>
              <Label>IFSC</Label>
              <Input
                value={company.bankIfsc}
                onChange={(e) =>
                  setCompany({
                    ...company,
                    bankIfsc: e.target.value.toUpperCase()
                  })
                }
              />
            </div>

            <div className="flex items-center gap-2 pt-4">
              <input
                id="upi-toggle"
                type="checkbox"
                checked={company.enablePaymentLink}
                onChange={(e) =>
                  setCompany({ ...company, enablePaymentLink: e.target.checked })
                }
                className="accent-[#14B39A]"
              />
              <label htmlFor="upi-toggle" className="text-xs font-medium">
                Enable UPI QR on Share View (Off by default)
              </label>
            </div>
            <div>
              <Label>UPI VPA (optional)</Label>
              <Input
                value={company.upiId || ""}
                placeholder="billing@bank"
                onChange={(e) =>
                  setCompany({ ...company, upiId: e.target.value || null })
                }
              />
            </div>
            <div className="sm:col-span-2">
              <PaymentMethodsPanel
                title="Payment Methods (default for new invoices)"
                value={normalizePaymentMethods(company.paymentMethods)}
                upiId={company.upiId}
                onChange={(next) => setCompany({ ...company, paymentMethods: next })}
              />
              <p className="mt-1 text-[11px] text-[#5A6B80]">
                You can change these per invoice in the Invoice Studio.
              </p>
            </div>
            <div className="flex items-end justify-end">
              <Button type="submit" variant="teal">
                Save Company Profile
              </Button>
            </div>
          </form>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#C9D3DF]">
            <div>
              <Label>Upload Company Logo (PNG/JPEG, max 2 MB)</Label>
              <Input
                type="file"
                accept="image/png,image/jpeg"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadBranding("logo", f);
                }}
              />
            </div>
            <div>
              <Label>Upload Authorised Signature Image (PNG/JPEG, max 2 MB)</Label>
              <Input
                type="file"
                accept="image/png,image/jpeg"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadBranding("signature", f);
                }}
              />
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Team Members & Invitations */}
        <Card className="p-5 space-y-4">
          <h2 className="text-sm font-bold text-[#0A2540]">
            2. Team Members &amp; Role-Based Access
          </h2>
          <form onSubmit={inviteStaff} className="flex gap-2">
            <Input
              type="email"
              placeholder="ca@firm.in"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              required
            />
            <SelectNative
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value)}
              className="w-40"
            >
              <option value="ADMIN">Admin</option>
              <option value="ACCOUNTANT">Accountant</option>
              <option value="VIEWER">Viewer</option>
            </SelectNative>
            <Button type="submit" variant="teal">
              Invite
            </Button>
          </form>

          {lastInviteUrl && (
            <div className="rounded bg-[#F4F6F9] p-2 text-xs font-mono break-all border border-[#C9D3DF]">
              Invite Link: {lastInviteUrl}
            </div>
          )}

          <div className="divide-y divide-[#C9D3DF] text-xs">
            {members.map((m) => (
              <div key={m.id} className="py-2 flex items-center justify-between gap-2">
                <span className="min-w-0 truncate">
                  <strong className="text-[#0A2540]">{m.user.name}</strong> (
                  {m.user.email})
                </span>
                <span className="flex shrink-0 items-center gap-1.5">
                  <SelectNative
                    value={m.role}
                    className="h-7 w-32 py-0 text-[11px] font-semibold text-[#14B39A]"
                    onChange={(e) => void updateMember(m, { role: e.target.value })}
                  >
                    <option value="OWNER">Owner</option>
                    <option value="ADMIN">Admin</option>
                    <option value="ACCOUNTANT">Accountant</option>
                    <option value="VIEWER">Viewer</option>
                  </SelectNative>
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Remove from team"
                    className="text-red-600 hover:bg-red-50 hover:text-red-700"
                    onClick={() => void updateMember(m, { isActive: false })}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </span>
              </div>
            ))}
            {invites.map((inv) => (
              <div key={inv.id} className="py-2 flex items-center justify-between text-[#5A6B80]">
                <span>Pending invite: {inv.email}</span>
                <span className="flex items-center gap-1.5">
                  {inv.role}
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Revoke invitation"
                    className="text-red-600 hover:bg-red-50 hover:text-red-700"
                    onClick={() => void revokeInvite(inv)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </span>
              </div>
            ))}
          </div>
        </Card>

        {/* Two-Factor Auth & Subscription */}
        <div className="space-y-4">
          <Card className="p-5 space-y-3">
            <h2 className="text-sm font-bold text-[#0A2540]">
              3. Two-Factor Authentication (TOTP)
            </h2>
            {!totpQr ? (
              <Button variant="outline" size="sm" onClick={() => void setup2fa()}>
                Configure Authenticator App (2FA)
              </Button>
            ) : (
              <div className="space-y-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={totpQr} alt="TOTP QR" className="h-36 w-36 border rounded" />
                <div className="flex gap-2">
                  <Input
                    placeholder="6-digit code"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value)}
                  />
                  <Button variant="teal" onClick={() => void enable2fa()}>
                    Verify &amp; Enable
                  </Button>
                </div>
              </div>
            )}
          </Card>

          {subscription && (
            <Card className="p-5 space-y-3">
              <h2 className="text-sm font-bold text-[#0A2540]">
                4. SaaS Workspace Subscription Plan
              </h2>
              <p className="text-xs text-[#5A6B80]">
                Active Tier: <strong>{subscription.plan || subscription.planTier}</strong> · Seats:{" "}
                {subscription.seatLimit} · Monthly Invoice Cap:{" "}
                {subscription.invoicesPerMonthLimit ?? subscription.monthlyInvoiceCap}
              </p>
              <div className="flex flex-wrap gap-2">
                {["STARTER", "GROWTH", "ENTERPRISE"].map((tier) => (
                  <Button
                    key={tier}
                    size="sm"
                    variant={(subscription.plan || subscription.planTier) === tier ? "teal" : "outline"}
                    onClick={() => void changePlan(tier)}
                  >
                    {tier}
                  </Button>
                ))}
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Audit Log */}
      <Card className="p-5">
        <h2 className="text-sm font-bold text-[#0A2540] mb-3">
          5. Immutable Workspace Audit Trail
        </h2>
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F4F6F9] text-[#5A6B80] border-b border-[#C9D3DF]">
              <tr>
                <th className="px-3 py-2">Timestamp</th>
                <th className="px-3 py-2">Actor</th>
                <th className="px-3 py-2">Action</th>
                <th className="px-3 py-2">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#C9D3DF]">
              {auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="px-3 py-2 text-[#5A6B80]">
                    {a.createdAt.slice(0, 19).replace("T", " ")}
                  </td>
                  <td className="px-3 py-2">
                    {a.actor ? a.actor.email : "System"}
                  </td>
                  <td className="px-3 py-2 font-mono font-semibold text-[#0A2540]">
                    {a.action}
                  </td>
                  <td className="px-3 py-2">{a.entityType}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

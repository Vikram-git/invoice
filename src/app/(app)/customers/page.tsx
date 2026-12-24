"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card, Input, Label, SelectNative, Textarea } from "@/components/ui/primitives";
import { FileSpreadsheet, Pencil, Plus, Receipt, Trash2, Upload } from "lucide-react";

interface CustomerRow {
  id: string;
  legalName: string;
  addressLine1: string;
  addressLine2: string | null;
  stateName: string;
  stateCode: string;
  gstin: string | null;
  pan: string | null;
  contactPerson: string | null;
  contactEmailOrPhone: string | null;
  defaultDueDays: number | null;
  email: string | null;
  phone: string | null;
}

interface StateRef {
  code: string;
  name: string;
}

interface StatementLedgerItem {
  date: string;
  type: string;
  reference: string;
  debitPaise: string;
  creditPaise: string;
  runningBalancePaise: string;
}

const DEMO_CSV = [
  "legalName,addressLine1,addressLine2,stateCode,gstin,pan,contactPerson,email,phone",
  'Reliance Retail Ventures Ltd,"4th Floor, Court House","Lokmanya Tilak Marg, Dhobi Talao, Mumbai - 400002",27,27AAACR5055K1Z7,AAACR5055K,Procurement Desk,ap@relianceretail.example,+912261112222',
  'Infra Build Solutions Pvt Ltd,"Tower C, Embassy Tech Village","Outer Ring Road, Bengaluru - 560103",29,29AABCI1234F1ZX,AABCI1234F,Meera Iyer,accounts@infrabuild.example,+918045678900',
  'Delhi Digital Media LLP,"12, Connaught Place","New Delhi - 110001",07,07AAECD7788M1ZV,AAECD7788M,Rohit Malhotra,finance@delhidigital.example,+911143210987',
  'Chennai Textiles Pvt Ltd,"88, Anna Salai","Chennai - 600002",33,33AAHCT4521B1ZV,AAHCT4521B,Lakshmi Narayanan,ap@chennaitextiles.example,+914428765432',
  "Walk-in Consumer (Unregistered),\"Shop 5, MG Road\",\"Ahmedabad - 380009\",24,,,Hitesh Patel,hitesh@example.com,+919825012345"
].join("\n");

const EMPTY_CUSTOMER_FORM = {
  legalName: "",
  addressLine1: "",
  addressLine2: "",
  stateCode: "27",
  gstin: "",
  pan: "",
  contactPerson: "",
  contactEmailOrPhone: "",
  defaultDueDays: "15"
};

const DEMO_CUSTOMER_FORM = {
  legalName: "Gujarat Green Energy Pvt Ltd",
  addressLine1: "5th Floor, Titanium Square, Thaltej",
  addressLine2: "Ahmedabad - 380054",
  stateCode: "24",
  gstin: "24AAFCG9012H1ZT",
  pan: "AAFCG9012H",
  contactPerson: "Nisha Shah",
  contactEmailOrPhone: "accounts@gujaratgreen.example",
  defaultDueDays: "15"
};

export default function CustomersPage() {
  const [customers, setCustomers] = useState<CustomerRow[]>([]);
  const [states, setStates] = useState<StateRef[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState(DEMO_CSV);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [importing, setImporting] = useState(false);
  const [statementCustomer, setStatementCustomer] = useState<CustomerRow | null>(null);
  const [statementRows, setStatementRows] = useState<StatementLedgerItem[]>([]);
  const [closingPaise, setClosingPaise] = useState("0");

  const [form, setForm] = useState(EMPTY_CUSTOMER_FORM);

  const loadData = useCallback(async () => {
    const [custRes, refRes] = await Promise.all([
      fetch("/api/customers"),
      fetch("/api/reference")
    ]);
    const custData = (await custRes.json()) as { customers?: CustomerRow[] };
    const refData = (await refRes.json()) as { states?: StateRef[] };
    setCustomers(custData.customers || []);
    setStates(refData.states || []);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function startAdd() {
    setEditingId(null);
    setForm(EMPTY_CUSTOMER_FORM);
    setShowAdd(!showAdd || editingId !== null);
  }

  function startEdit(c: CustomerRow) {
    setError("");
    setInfo("");
    setEditingId(c.id);
    setForm({
      legalName: c.legalName,
      addressLine1: c.addressLine1,
      addressLine2: c.addressLine2 || "",
      stateCode: c.stateCode,
      gstin: c.gstin || "",
      pan: c.pan || "",
      contactPerson: c.contactPerson || "",
      contactEmailOrPhone: c.contactEmailOrPhone || "",
      defaultDueDays: c.defaultDueDays == null ? "" : String(c.defaultDueDays)
    });
    setShowAdd(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeForm() {
    setShowAdd(false);
    setEditingId(null);
    setForm(EMPTY_CUSTOMER_FORM);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    const contact = form.contactEmailOrPhone.trim();
    const original = editingId ? customers.find((c) => c.id === editingId) : undefined;
    const res = await fetch(editingId ? `/api/customers/${editingId}` : "/api/customers", {
      method: editingId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        email: contact.includes("@") ? contact : original?.email || null,
        phone: contact && !contact.includes("@") ? contact : original?.phone || null,
        defaultPlaceOfSupplyCode: form.stateCode,
        defaultDueDays: form.defaultDueDays ? Number(form.defaultDueDays) : null
      })
    });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error || "Could not save customer");
      return;
    }
    setInfo(editingId ? "Customer updated." : "Customer saved.");
    closeForm();
    await loadData();
  }

  async function handleDelete(c: CustomerRow) {
    if (!window.confirm(`Delete customer "${c.legalName}"? Their existing invoices are kept.`)) return;
    setError("");
    setInfo("");
    const res = await fetch(`/api/customers/${c.id}`, { method: "DELETE" });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error || "Could not delete customer");
      return;
    }
    if (statementCustomer?.id === c.id) setStatementCustomer(null);
    setInfo(`Deleted "${c.legalName}".`);
    await loadData();
  }

  async function handleImportCsv() {
    setError("");
    setInfo("");
    if (!csvText.trim()) {
      setError("Paste CSV rows first, or click \"Fill demo data\".");
      return;
    }
    setImporting(true);
    try {
      const res = await fetch("/api/customers?csv=1", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ csv: csvText })
      });
      const data = (await res.json()) as {
        error?: string;
        importedCount?: number;
        skippedCount?: number;
        errors?: string[];
      };
      if (!res.ok) {
        setError(data.error || "CSV import failed");
        return;
      }
      const parts = [`Imported ${data.importedCount ?? 0} customer(s).`];
      if (data.skippedCount) parts.push(`${data.skippedCount} already existed and were skipped.`);
      if (data.errors?.length) parts.push(`${data.errors.length} row(s) had problems: ${data.errors.join("; ")}`);
      setInfo(parts.join(" "));
      await loadData();
    } finally {
      setImporting(false);
    }
  }

  async function openStatement(cust: CustomerRow) {
    setStatementCustomer(cust);
    setStatementRows([]);
    setClosingPaise("0");
    const res = await fetch(`/api/customers/${cust.id}?mode=statement`);
    const data = (await res.json()) as {
      entries?: StatementLedgerItem[];
      closingBalancePaise?: string;
      error?: string;
    };
    if (!res.ok) {
      setError(data.error || "Could not load statement");
      return;
    }
    setStatementRows(data.entries || []);
    setClosingPaise(String(data.closingBalancePaise ?? "0"));
  }

  function downloadStatementCsv() {
    if (!statementCustomer) return;
    const header = "Date,Type,Reference,Debit(INR),Credit(INR),RunningBalance(INR)\n";
    const rows = statementRows
      .map(
        (r) =>
          `${r.date.slice(0, 10)},${r.type},"${r.reference}",${(
            Number(r.debitPaise) / 100
          ).toFixed(2)},${(Number(r.creditPaise) / 100).toFixed(2)},${(
            Number(r.runningBalancePaise) / 100
          ).toFixed(2)}`
      )
      .join("\n");
    const blob = new Blob([header + rows], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Statement-${statementCustomer.legalName.replace(/\s+/g, "-")}.csv`;
    a.click();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0A2540]">Customers</h1>
          <p className="text-xs text-[#5A6B80]">
            Manage B2B, B2C, and Export client profiles, GSTINs, default Place of Supply, and ledger statements.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setShowImport(!showImport)}>
            <Upload className="h-3.5 w-3.5" /> Import CSV
          </Button>
          <Button variant="teal" onClick={startAdd}>
            <Plus className="h-3.5 w-3.5" /> Add Customer
          </Button>
        </div>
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

      {showImport && (
        <Card className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#0A2540]">Bulk Import Customers via CSV</h2>
            <Button variant="outline" size="sm" onClick={() => setCsvText(DEMO_CSV)}>
              Fill demo data
            </Button>
          </div>
          <p className="text-[11px] text-[#5A6B80]">
            Columns: legalName, addressLine1, addressLine2, stateCode, gstin, pan, contactPerson, email, phone.
            Customers whose name already exists are skipped.
          </p>
          <Textarea
            rows={8}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="font-mono text-xs"
          />
          <Button variant="teal" size="sm" disabled={importing} onClick={() => void handleImportCsv()}>
            {importing ? "Importing..." : "Import Rows"}
          </Button>
        </Card>
      )}

      {showAdd && (
        <Card className="p-5">
          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0A2540]">
                {editingId ? "Edit Customer" : "New Customer"}
              </h2>
              {!editingId && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setForm(DEMO_CUSTOMER_FORM)}
                >
                  Fill demo data
                </Button>
              )}
            </div>
            <div className="sm:col-span-2">
              <Label>Customer Legal Name *</Label>
              <Input
                value={form.legalName}
                onChange={(e) => setForm({ ...form, legalName: e.target.value })}
                required
              />
            </div>
            <div>
              <Label>Address Line 1 *</Label>
              <Input
                value={form.addressLine1}
                onChange={(e) => setForm({ ...form, addressLine1: e.target.value })}
                required
              />
            </div>
            <div>
              <Label>Address Line 2</Label>
              <Input
                value={form.addressLine2}
                onChange={(e) => setForm({ ...form, addressLine2: e.target.value })}
              />
            </div>
            <div>
              <Label>State / UT *</Label>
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
            <div>
              <Label>GSTIN (leave blank if unregistered)</Label>
              <Input
                value={form.gstin}
                maxLength={15}
                onChange={(e) =>
                  setForm({ ...form, gstin: e.target.value.toUpperCase() })
                }
              />
            </div>
            <div>
              <Label>PAN</Label>
              <Input
                value={form.pan}
                maxLength={10}
                onChange={(e) =>
                  setForm({ ...form, pan: e.target.value.toUpperCase() })
                }
              />
            </div>
            <div>
              <Label>Contact Person</Label>
              <Input
                value={form.contactPerson}
                onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
              />
            </div>
            <div>
              <Label>Contact Email / Phone</Label>
              <Input
                value={form.contactEmailOrPhone}
                onChange={(e) =>
                  setForm({ ...form, contactEmailOrPhone: e.target.value })
                }
              />
            </div>
            <div>
              <Label>Default Due Days</Label>
              <Input
                type="number"
                value={form.defaultDueDays}
                onChange={(e) =>
                  setForm({ ...form, defaultDueDays: e.target.value })
                }
              />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={closeForm}>
                Cancel
              </Button>
              <Button type="submit" variant="teal">
                {editingId ? "Update Customer" : "Save Customer"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F4F6F9] text-[#5A6B80] border-b border-[#C9D3DF]">
            <tr>
              <th className="px-4 py-3 font-semibold">Legal Name</th>
              <th className="px-4 py-3 font-semibold">State</th>
              <th className="px-4 py-3 font-semibold">GSTIN / PAN</th>
              <th className="px-4 py-3 font-semibold">Contact</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#C9D3DF]">
            {customers.map((c) => (
              <tr key={c.id} className="hover:bg-[#F4F6F9]/60">
                <td className="px-4 py-3 font-semibold text-[#0A2540]">
                  <div>{c.legalName}</div>
                  <div className="text-[11px] font-normal text-[#5A6B80]">
                    {c.addressLine1}
                  </div>
                </td>
                <td className="px-4 py-3">
                  {c.stateName} ({c.stateCode})
                </td>
                <td className="px-4 py-3 font-mono text-[11px]">
                  {c.gstin || "Unregistered"}
                  {c.pan ? ` · ${c.pan}` : ""}
                </td>
                <td className="px-4 py-3 text-[#5A6B80]">
                  {c.contactPerson || "—"}
                  {c.contactEmailOrPhone ? ` (${c.contactEmailOrPhone})` : ""}
                </td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1.5">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => void openStatement(c)}
                    >
                      <Receipt className="h-3.5 w-3.5" /> Statement
                    </Button>
                    <Button variant="outline" size="sm" title="Edit" onClick={() => startEdit(c)}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      title="Delete"
                      className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => void handleDelete(c)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {statementCustomer && (
        <Card className="p-5 space-y-3 border-[#14B39A]">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-[#0A2540]">
                Account Statement — {statementCustomer.legalName}
              </h2>
              <p className="text-xs text-[#5A6B80]">
                Closing Receivable: ₹
                {(Number(closingPaise) / 100).toLocaleString("en-IN", {
                  minimumFractionDigits: 2
                })}
              </p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={downloadStatementCsv}>
                <FileSpreadsheet className="h-3.5 w-3.5" /> Export CSV
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setStatementCustomer(null)}
              >
                Close
              </Button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#F4F6F9] text-[#5A6B80] border-b border-[#C9D3DF]">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Reference</th>
                  <th className="px-3 py-2 text-right">Debit (₹)</th>
                  <th className="px-3 py-2 text-right">Credit (₹)</th>
                  <th className="px-3 py-2 text-right">Balance (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C9D3DF]">
                {statementRows.map((r, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2">{r.date.slice(0, 10)}</td>
                    <td className="px-3 py-2 font-medium">{r.type}</td>
                    <td className="px-3 py-2">{r.reference}</td>
                    <td className="px-3 py-2 text-right">
                      {(Number(r.debitPaise) / 100).toLocaleString("en-IN", {
                        minimumFractionDigits: 2
                      })}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {(Number(r.creditPaise) / 100).toLocaleString("en-IN", {
                        minimumFractionDigits: 2
                      })}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold">
                      {(Number(r.runningBalancePaise) / 100).toLocaleString("en-IN", {
                        minimumFractionDigits: 2
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card, Input, Label, SelectNative, Textarea } from "@/components/ui/primitives";
import { Pencil, Plus, Trash2, Upload } from "lucide-react";

interface ServiceRow {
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

const EMPTY_ITEM_FORM = {
  itemType: "SERVICE" as "SERVICE" | "GOODS",
  name: "",
  description: "",
  sacOrHsnCode: "998314",
  defaultRateRupees: 50000,
  defaultQty: 1,
  taxRatePct: 18
};

const DEMO_ITEM_FORM = {
  itemType: "SERVICE" as "SERVICE" | "GOODS",
  name: "Data Engineering Sprint",
  description: "Data pipeline build, ETL automation & warehouse modelling – 2-week sprint",
  sacOrHsnCode: "998314",
  defaultRateRupees: 120000,
  defaultQty: 1,
  taxRatePct: 18
};

const DEMO_ITEMS_CSV = [
  "itemType,name,description,sacOrHsnCode,defaultRateRupees,defaultQty,taxRatePct",
  "SERVICE,MLOps Retainer,Managed MLOps & model monitoring retainer,998313,125000,1,18",
  "SERVICE,UI/UX Design Sprint,Product UX research & high-fidelity Figma design sprint,998391,90000,1,18",
  "GOODS,Rugged Field Tablet,10-inch IP67 rugged Android tablet for field teams,847130,38000,5,18"
].join("\n");

interface SacRef {
  code: string;
  description: string;
  useFor: string | null;
}

export default function ServicesCataloguePage() {
  const [items, setItems] = useState<ServiceRow[]>([]);
  const [sacCodes, setSacCodes] = useState<SacRef[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState(DEMO_ITEMS_CSV);
  const [form, setForm] = useState(EMPTY_ITEM_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");

  const loadData = useCallback(async () => {
    const [resItems, resRef] = await Promise.all([
      fetch("/api/service-items"),
      fetch("/api/reference")
    ]);
    const itemData = (await resItems.json()) as { items?: ServiceRow[] };
    const refData = (await resRef.json()) as { sacCodes?: SacRef[] };
    setItems(itemData.items || []);
    setSacCodes(refData.sacCodes || []);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  function startAdd() {
    setEditingId(null);
    setForm(EMPTY_ITEM_FORM);
    setShowAdd(!showAdd || editingId !== null);
  }

  function startEdit(it: ServiceRow) {
    setError("");
    setInfo("");
    setEditingId(it.id);
    setForm({
      itemType: it.itemType,
      name: it.name,
      description: it.description,
      sacOrHsnCode: it.sacOrHsnCode,
      defaultRateRupees: Number(it.defaultRatePaise) / 100,
      defaultQty: Number(it.defaultQty),
      taxRatePct: it.taxRateBps / 100
    });
    setShowAdd(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function closeForm() {
    setShowAdd(false);
    setEditingId(null);
    setForm(EMPTY_ITEM_FORM);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setInfo("");
    const res = await fetch(
      editingId ? `/api/service-items?id=${editingId}` : "/api/service-items",
      {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form)
      }
    );
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error || "Could not save item");
      return;
    }
    setInfo(editingId ? "Item updated." : "Item added to catalogue.");
    closeForm();
    await loadData();
  }

  async function handleDelete(it: ServiceRow) {
    if (!window.confirm(`Delete "${it.name}" from the catalogue? Existing invoices are not affected.`)) return;
    setError("");
    setInfo("");
    const res = await fetch(`/api/service-items?id=${it.id}`, { method: "DELETE" });
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error || "Could not delete item");
      return;
    }
    if (editingId === it.id) closeForm();
    setInfo(`Deleted "${it.name}".`);
    await loadData();
  }

  async function handleImport() {
    setError("");
    setInfo("");
    const res = await fetch("/api/service-items?csv=1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv: csvText })
    });
    const data = (await res.json()) as { error?: string; importedCount?: number; errors?: string[] };
    if (!res.ok) {
      setError(data.error || "CSV import failed");
      return;
    }
    const msg = [`Imported ${data.importedCount ?? 0} item(s).`];
    if (data.errors?.length) msg.push(`Problems: ${data.errors.join("; ")}`);
    setInfo(msg.join(" "));
    await loadData();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#0A2540]">
            Service &amp; Goods Catalogue
          </h1>
          <p className="text-xs text-[#5A6B80]">
            Reusable line items with default SAC / HSN codes, rates, and GST percentages.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setShowImport(!showImport)}>
            <Upload className="h-3.5 w-3.5" /> Import CSV
          </Button>
          <Button variant="teal" onClick={startAdd}>
            <Plus className="h-3.5 w-3.5" /> Add Catalogue Item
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
            <h2 className="text-sm font-bold">Import Catalogue CSV</h2>
            <Button variant="outline" size="sm" onClick={() => setCsvText(DEMO_ITEMS_CSV)}>
              Fill demo data
            </Button>
          </div>
          <Textarea
            rows={4}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="font-mono text-xs"
          />
          <Button variant="teal" size="sm" onClick={() => void handleImport()}>
            Import Items
          </Button>
        </Card>
      )}

      {showAdd && (
        <Card className="p-5">
          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-3 flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0A2540]">
                {editingId ? "Edit Catalogue Item" : "New Catalogue Item"}
              </h2>
              {!editingId && (
                <Button type="button" variant="outline" size="sm" onClick={() => setForm(DEMO_ITEM_FORM)}>
                  Fill demo data
                </Button>
              )}
            </div>
            <div>
              <Label>Type</Label>
              <SelectNative
                value={form.itemType}
                onChange={(e) =>
                  setForm({
                    ...form,
                    itemType: e.target.value as "SERVICE" | "GOODS"
                  })
                }
              >
                <option value="SERVICE">Service (SAC)</option>
                <option value="GOODS">Goods (HSN)</option>
              </SelectNative>
            </div>
            <div>
              <Label>Short Name *</Label>
              <Input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </div>
            <div>
              <Label>SAC / HSN Code *</Label>
              <Input
                value={form.sacOrHsnCode}
                onChange={(e) =>
                  setForm({ ...form, sacOrHsnCode: e.target.value })
                }
                required
              />
            </div>
            <div className="sm:col-span-3">
              <Label>Invoice Line Description *</Label>
              <Input
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                required
              />
            </div>
            <div>
              <Label>Default Rate (₹)</Label>
              <Input
                type="number"
                value={form.defaultRateRupees}
                onChange={(e) =>
                  setForm({
                    ...form,
                    defaultRateRupees: Number(e.target.value)
                  })
                }
              />
            </div>
            <div>
              <Label>Default Qty</Label>
              <Input
                type="number"
                value={form.defaultQty}
                onChange={(e) =>
                  setForm({ ...form, defaultQty: Number(e.target.value) })
                }
              />
            </div>
            <div>
              <Label>GST Rate (%)</Label>
              <Input
                type="number"
                value={form.taxRatePct}
                onChange={(e) =>
                  setForm({ ...form, taxRatePct: Number(e.target.value) })
                }
              />
            </div>
            <div className="sm:col-span-3 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={closeForm}>
                Cancel
              </Button>
              <Button type="submit" variant="teal">
                {editingId ? "Update Item" : "Save Item"}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F4F6F9] text-[#5A6B80] border-b border-[#C9D3DF]">
            <tr>
              <th className="px-4 py-3 font-semibold">Name &amp; Description</th>
              <th className="px-4 py-3 font-semibold">Type</th>
              <th className="px-4 py-3 font-semibold">SAC / HSN</th>
              <th className="px-4 py-3 font-semibold text-right">Default Rate</th>
              <th className="px-4 py-3 font-semibold text-right">GST</th>
              <th className="px-4 py-3 font-semibold text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#C9D3DF]">
            {items.map((it) => (
              <tr key={it.id} className="hover:bg-[#F4F6F9]/60">
                <td className="px-4 py-3">
                  <div className="font-semibold text-[#0A2540]">{it.name}</div>
                  <div className="text-[11px] text-[#5A6B80]">{it.description}</div>
                </td>
                <td className="px-4 py-3">{it.itemType}</td>
                <td className="px-4 py-3 font-mono">{it.sacOrHsnCode}</td>
                <td className="px-4 py-3 text-right font-medium">
                  ₹
                  {(Number(it.defaultRatePaise) / 100).toLocaleString("en-IN", {
                    minimumFractionDigits: 2
                  })}
                </td>
                <td className="px-4 py-3 text-right">{it.taxRateBps / 100}%</td>
                <td className="px-4 py-3">
                  <div className="flex justify-end gap-1.5">
                    <Button variant="outline" size="sm" onClick={() => startEdit(it)}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      title="Delete"
                      className="text-red-600 hover:bg-red-50 hover:text-red-700"
                      onClick={() => void handleDelete(it)}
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

      <Card className="p-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#14B39A] mb-3">
          GST Service Accounting Codes (SAC) Quick Guide
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
          {sacCodes.map((s) => (
            <div
              key={s.code}
              className="rounded border border-[#C9D3DF] bg-[#F4F6F9] px-3 py-2 flex items-start gap-2.5"
            >
              <span className="font-mono font-bold text-[#0A2540]">{s.code}</span>
              <div>
                <div className="font-medium text-[#0A2540]">{s.description}</div>
                {s.useFor && (
                  <div className="text-[11px] text-[#5A6B80]">{s.useFor}</div>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}

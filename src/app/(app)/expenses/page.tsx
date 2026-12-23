"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card, Input, Label } from "@/components/ui/primitives";
import { Plus } from "lucide-react";

interface ExpenseRow {
  id: string;
  expenseDate: string;
  vendorName: string;
  vendorGstin: string | null;
  category: string;
  description: string;
  taxableAmountPaise: string;
  gstAmountPaise: string;
  totalAmountPaise: string;
  itcEligible: boolean;
}

export default function ExpensesPage() {
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState({
    expenseDate: new Date().toISOString().slice(0, 10),
    vendorName: "",
    vendorGstin: "",
    category: "Cloud & GPU Compute",
    description: "",
    taxableAmountRupees: 25000,
    gstRatePct: 18,
    itcEligible: true
  });

  const loadExpenses = useCallback(async () => {
    const res = await fetch("/api/expenses");
    const data = (await res.json()) as { expenses?: ExpenseRow[] };
    setExpenses(data.expenses || []);
  }, []);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...form,
        vendorGstin: form.vendorGstin.trim() || null
      })
    });
    if (res.ok) {
      setShowAdd(false);
      await loadExpenses();
    } else {
      const d = (await res.json()) as { error?: string };
      setError(d.error || "Could not save expense");
    }
  }

  const totalItcPaise = expenses
    .filter((e) => e.itcEligible)
    .reduce((acc, e) => acc + Number(e.gstAmountPaise), 0);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#0A2540]">
            Expenses &amp; Input GST (ITC)
          </h1>
          <p className="text-xs text-[#5A6B80]">
            Track vendor bills and eligible GST Input Tax Credit — Eligible ITC: ₹
            {(totalItcPaise / 100).toLocaleString("en-IN", {
              minimumFractionDigits: 2
            })}
          </p>
        </div>
        <Button variant="teal" onClick={() => setShowAdd(!showAdd)}>
          <Plus className="h-3.5 w-3.5" /> Record Expense
        </Button>
      </div>

      {error && (
        <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {showAdd && (
        <Card className="p-5">
          <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <Label>Date</Label>
              <Input
                type="date"
                value={form.expenseDate}
                onChange={(e) =>
                  setForm({ ...form, expenseDate: e.target.value })
                }
              />
            </div>
            <div>
              <Label>Vendor Name *</Label>
              <Input
                value={form.vendorName}
                onChange={(e) =>
                  setForm({ ...form, vendorName: e.target.value })
                }
                required
              />
            </div>
            <div>
              <Label>Vendor GSTIN</Label>
              <Input
                maxLength={15}
                value={form.vendorGstin}
                onChange={(e) =>
                  setForm({ ...form, vendorGstin: e.target.value.toUpperCase() })
                }
              />
            </div>
            <div>
              <Label>Category</Label>
              <Input
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
              />
            </div>
            <div className="sm:col-span-2">
              <Label>Description *</Label>
              <Input
                value={form.description}
                onChange={(e) =>
                  setForm({ ...form, description: e.target.value })
                }
                required
              />
            </div>
            <div>
              <Label>Taxable Value (₹)</Label>
              <Input
                type="number"
                step="0.01"
                value={form.taxableAmountRupees}
                onChange={(e) =>
                  setForm({ ...form, taxableAmountRupees: Number(e.target.value) })
                }
              />
            </div>
            <div>
              <Label>GST Rate (%)</Label>
              <Input
                type="number"
                min="0"
                max="28"
                step="0.5"
                value={form.gstRatePct}
                onChange={(e) =>
                  setForm({ ...form, gstRatePct: Number(e.target.value) })
                }
              />
            </div>
            <div className="flex items-center gap-2 pt-5">
              <input
                id="itc-check"
                type="checkbox"
                checked={form.itcEligible}
                onChange={(e) =>
                  setForm({ ...form, itcEligible: e.target.checked })
                }
                className="accent-[#14B39A]"
              />
              <label htmlFor="itc-check" className="text-xs font-medium">
                ITC Eligible
              </label>
            </div>
            <div className="sm:col-span-3 flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setShowAdd(false)}>
                Cancel
              </Button>
              <Button type="submit" variant="teal">
                Save Expense
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="overflow-hidden">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#F4F6F9] text-[#5A6B80] border-b border-[#C9D3DF]">
            <tr>
              <th className="px-4 py-3 font-semibold">Date</th>
              <th className="px-4 py-3 font-semibold">Vendor</th>
              <th className="px-4 py-3 font-semibold">Category &amp; Description</th>
              <th className="px-4 py-3 font-semibold text-right">Taxable</th>
              <th className="px-4 py-3 font-semibold text-right">GST (ITC)</th>
              <th className="px-4 py-3 font-semibold text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#C9D3DF]">
            {expenses.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-[#5A6B80]">
                  No expenses logged yet.
                </td>
              </tr>
            ) : (
              expenses.map((ex) => (
                <tr key={ex.id}>
                  <td className="px-4 py-3 text-[#5A6B80]">
                    {ex.expenseDate.slice(0, 10)}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[#0A2540]">
                    {ex.vendorName}
                    {ex.vendorGstin ? (
                      <div className="text-[11px] font-mono font-normal text-[#5A6B80]">
                        {ex.vendorGstin}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <span className="font-medium">{ex.category}</span> —{" "}
                    {ex.description}
                  </td>
                  <td className="px-4 py-3 text-right">
                    ₹{(Number(ex.taxableAmountPaise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-3 text-right">
                    ₹{(Number(ex.gstAmountPaise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
                  </td>
                  <td className="px-4 py-3 text-right font-semibold">
                    ₹{(Number(ex.totalAmountPaise) / 100).toLocaleString("en-IN", { minimumFractionDigits: 2 })}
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

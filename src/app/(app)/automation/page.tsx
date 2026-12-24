"use client";

import { useCallback, useEffect, useState } from "react";
import { Button, Card, Input, Label, SelectNative } from "@/components/ui/primitives";
import { Bell, Pause, Pencil, Play, Plus, RefreshCw, Trash2, X } from "lucide-react";

interface ScheduleRow {
  id: string;
  name: string;
  frequency: string;
  nextRunDate: string;
  isActive: boolean;
  customerId: string;
  dueDays: number | null;
  gstRateBps: number;
  linesTemplate: Array<{
    description?: string;
    sacOrHsnCode?: string;
    unitRateRupees?: number;
  }>;
  customer: { legalName: string };
}

const DEFAULT_SCHED_FORM = {
  customerId: "",
  name: "Monthly AI Retainer",
  frequency: "MONTHLY",
  nextRunDate: new Date().toISOString().slice(0, 10),
  dueDays: 15,
  gstRatePct: 18,
  description: "Monthly AI & MLOps advisory retainer",
  sacOrHsnCode: "998313",
  amountRupees: 125000
};

const DEFAULT_RULE_FORM = {
  label: "3 Days Before Due Date",
  daysOffset: -3
};

interface ReminderRuleRow {
  id: string;
  label: string;
  daysOffset: number;
  isEnabled: boolean;
}

interface EmailLogRow {
  id: string;
  recipientEmail: string;
  subject: string;
  status: string;
  createdAt: string;
}

interface CustomerOpt {
  id: string;
  legalName: string;
}

export default function AutomationPage() {
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [rules, setRules] = useState<ReminderRuleRow[]>([]);
  const [logs, setLogs] = useState<EmailLogRow[]>([]);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [editingSchedId, setEditingSchedId] = useState<string | null>(null);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);

  const [schedForm, setSchedForm] = useState(DEFAULT_SCHED_FORM);
  const [ruleForm, setRuleForm] = useState(DEFAULT_RULE_FORM);

  const loadData = useCallback(async () => {
    const [rRes, remRes, cRes] = await Promise.all([
      fetch("/api/recurring"),
      fetch("/api/reminders"),
      fetch("/api/customers")
    ]);
    const rData = (await rRes.json()) as { schedules?: ScheduleRow[] };
    const remData = (await remRes.json()) as {
      rules?: ReminderRuleRow[];
      emailLogs?: EmailLogRow[];
    };
    const cData = (await cRes.json()) as { customers?: CustomerOpt[] };
    const custList = cData.customers || [];

    setSchedules(rData.schedules || []);
    setRules(remData.rules || []);
    setLogs(remData.emailLogs || []);
    setCustomers(custList);
    if (custList[0]) {
      setSchedForm((prev) => ({
        ...prev,
        customerId: prev.customerId || custList[0]!.id
      }));
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function readError(res: Response, fallback: string) {
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    return d.error || fallback;
  }

  function resetScheduleForm() {
    setEditingSchedId(null);
    setSchedForm({ ...DEFAULT_SCHED_FORM, customerId: customers[0]?.id || "" });
  }

  function startEditSchedule(s: ScheduleRow) {
    setError("");
    setMessage("");
    const first = s.linesTemplate?.[0] || {};
    setEditingSchedId(s.id);
    setSchedForm({
      customerId: s.customerId,
      name: s.name,
      frequency: s.frequency,
      nextRunDate: s.nextRunDate.slice(0, 10),
      dueDays: s.dueDays ?? 15,
      gstRatePct: s.gstRateBps / 100,
      description: first.description || DEFAULT_SCHED_FORM.description,
      sacOrHsnCode: first.sacOrHsnCode || DEFAULT_SCHED_FORM.sacOrHsnCode,
      amountRupees: Number(first.unitRateRupees || 0)
    });
  }

  async function createSchedule(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    const res = editingSchedId
      ? await fetch(`/api/recurring?id=${editingSchedId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(schedForm)
        })
      : await fetch("/api/recurring", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            customerId: schedForm.customerId,
            name: schedForm.name,
            frequency: schedForm.frequency,
            nextRunDate: schedForm.nextRunDate,
            dueDays: schedForm.dueDays,
            gstRatePct: schedForm.gstRatePct,
            lines: [
              {
                description: schedForm.description,
                sacOrHsnCode: schedForm.sacOrHsnCode,
                quantity: 1,
                unitRateRupees: schedForm.amountRupees
              }
            ]
          })
        });
    if (!res.ok) {
      setError(await readError(res, "Could not save schedule"));
      return;
    }
    setMessage(editingSchedId ? "Schedule updated." : "Schedule added.");
    resetScheduleForm();
    await loadData();
  }

  async function toggleSchedule(s: ScheduleRow) {
    setError("");
    const res = await fetch(`/api/recurring?id=${s.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !s.isActive })
    });
    if (!res.ok) {
      setError(await readError(res, "Could not update schedule"));
      return;
    }
    setMessage(`"${s.name}" ${s.isActive ? "paused" : "resumed"}.`);
    await loadData();
  }

  async function deleteSchedule(s: ScheduleRow) {
    if (!window.confirm(`Delete recurring schedule "${s.name}"? Invoices already generated are kept.`)) return;
    setError("");
    const res = await fetch(`/api/recurring?id=${s.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(await readError(res, "Could not delete schedule"));
      return;
    }
    if (editingSchedId === s.id) resetScheduleForm();
    setMessage(`Deleted schedule "${s.name}".`);
    await loadData();
  }

  async function runRecurringNow() {
    const res = await fetch("/api/recurring", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "run_due" })
    });
    const d = (await res.json()) as { generatedCount?: number };
    setMessage(
      `Generated ${d.generatedCount || 0} draft invoice(s) for review (never auto-issued silently).`
    );
    await loadData();
  }

  function resetRuleForm() {
    setEditingRuleId(null);
    setRuleForm(DEFAULT_RULE_FORM);
  }

  function startEditRule(r: ReminderRuleRow) {
    setError("");
    setMessage("");
    setEditingRuleId(r.id);
    setRuleForm({ label: r.label, daysOffset: r.daysOffset });
  }

  async function createRule(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setMessage("");
    const res = await fetch("/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(
        editingRuleId
          ? { action: "update_rule", ruleId: editingRuleId, ...ruleForm }
          : { action: "create_rule", ...ruleForm }
      )
    });
    if (!res.ok) {
      setError(await readError(res, "Could not save reminder rule"));
      return;
    }
    setMessage(editingRuleId ? "Reminder rule updated." : "Reminder rule added.");
    resetRuleForm();
    await loadData();
  }

  async function toggleRule(r: ReminderRuleRow) {
    setError("");
    const res = await fetch("/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "toggle_rule", ruleId: r.id, isEnabled: !r.isEnabled })
    });
    if (!res.ok) {
      setError(await readError(res, "Could not update reminder rule"));
      return;
    }
    await loadData();
  }

  async function deleteRule(r: ReminderRuleRow) {
    if (!window.confirm(`Delete reminder rule "${r.label}"?`)) return;
    setError("");
    const res = await fetch(`/api/reminders?id=${r.id}`, { method: "DELETE" });
    if (!res.ok) {
      setError(await readError(res, "Could not delete reminder rule"));
      return;
    }
    if (editingRuleId === r.id) resetRuleForm();
    setMessage(`Deleted reminder rule "${r.label}".`);
    await loadData();
  }

  async function runRemindersNow() {
    const res = await fetch("/api/reminders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "run_now" })
    });
    const d = (await res.json()) as { sentCount?: number };
    setMessage(`Dispatched ${d.sentCount || 0} scheduled payment reminder email(s).`);
    await loadData();
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#0A2540]">
          Recurring Retainers &amp; Payment Reminders
        </h1>
        <p className="text-xs text-[#5A6B80]">
          Recurring schedules create Draft invoices for review rather than silently issuing legal GST numbers.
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

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Recurring Draft Schedules */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0A2540] flex items-center gap-2">
              <RefreshCw className="h-4 w-4 text-[#14B39A]" /> Recurring Retainer Schedules
            </h2>
            <Button variant="outline" size="sm" onClick={() => void runRecurringNow()}>
              <Play className="h-3.5 w-3.5" /> Generate Due Drafts
            </Button>
          </div>

          <form onSubmit={createSchedule} className="grid grid-cols-2 gap-2.5 text-xs">
            {editingSchedId && (
              <div className="col-span-2 rounded-md bg-amber-50 border border-amber-200 px-3 py-1.5 text-amber-800">
                Editing schedule — change the fields and click Update Schedule.
              </div>
            )}
            <div>
              <Label>Schedule Name</Label>
              <Input
                value={schedForm.name}
                onChange={(e) =>
                  setSchedForm({ ...schedForm, name: e.target.value })
                }
                required
              />
            </div>
            <div>
              <Label>Customer</Label>
              <SelectNative
                value={schedForm.customerId}
                onChange={(e) =>
                  setSchedForm({ ...schedForm, customerId: e.target.value })
                }
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.legalName}
                  </option>
                ))}
              </SelectNative>
            </div>
            <div>
              <Label>Frequency</Label>
              <SelectNative
                value={schedForm.frequency}
                onChange={(e) =>
                  setSchedForm({ ...schedForm, frequency: e.target.value })
                }
              >
                <option value="WEEKLY">Weekly</option>
                <option value="MONTHLY">Monthly</option>
                <option value="QUARTERLY">Quarterly</option>
                <option value="YEARLY">Yearly</option>
              </SelectNative>
            </div>
            <div>
              <Label>Next Run Date</Label>
              <Input
                type="date"
                value={schedForm.nextRunDate}
                onChange={(e) =>
                  setSchedForm({ ...schedForm, nextRunDate: e.target.value })
                }
              />
            </div>
            <div>
              <Label>Retainer Amount (₹)</Label>
              <Input
                type="number"
                value={schedForm.amountRupees}
                onChange={(e) =>
                  setSchedForm({
                    ...schedForm,
                    amountRupees: Number(e.target.value)
                  })
                }
              />
            </div>
            <div className="flex items-end gap-2">
              <Button type="submit" variant="teal" className="flex-1">
                {editingSchedId ? (
                  "Update Schedule"
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" /> Add Schedule
                  </>
                )}
              </Button>
              {editingSchedId && (
                <Button type="button" variant="outline" onClick={resetScheduleForm} title="Cancel edit">
                  <X className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </form>

          <div className="divide-y divide-[#C9D3DF] border-t border-[#C9D3DF] pt-2 text-xs">
            {schedules.length === 0 && (
              <div className="py-3 text-center text-[#5A6B80]">No recurring schedules yet.</div>
            )}
            {schedules.map((s) => (
              <div key={s.id} className="py-2 flex items-center justify-between gap-2">
                <div className={s.isActive ? "" : "opacity-60"}>
                  <span className="font-semibold text-[#0A2540]">{s.name}</span> ·{" "}
                  {s.customer.legalName}
                  <div className="text-[#5A6B80]">
                    {s.frequency} · Next: {s.nextRunDate.slice(0, 10)}
                    {!s.isActive && <span className="ml-1 font-semibold text-amber-700">· Paused</span>}
                  </div>
                </div>
                <div className="flex shrink-0 gap-1">
                  <Button variant="outline" size="sm" onClick={() => startEditSchedule(s)}>
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    title={s.isActive ? "Pause" : "Resume"}
                    onClick={() => void toggleSchedule(s)}
                  >
                    {s.isActive ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Delete"
                    className="text-red-600 hover:bg-red-50 hover:text-red-700"
                    onClick={() => void deleteSchedule(s)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>

        {/* Payment Reminder Rules */}
        <Card className="p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-[#0A2540] flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#14B39A]" /> Payment Reminder Rules
            </h2>
            <Button variant="outline" size="sm" onClick={() => void runRemindersNow()}>
              <Play className="h-3.5 w-3.5" /> Run Reminders Now
            </Button>
          </div>

          <form onSubmit={createRule} className="grid grid-cols-3 gap-2.5 text-xs">
            <div className="col-span-2">
              <Label>Rule Name</Label>
              <Input
                value={ruleForm.label}
                onChange={(e) =>
                  setRuleForm({ ...ruleForm, label: e.target.value })
                }
                required
              />
            </div>
            <div>
              <Label>Days from Due Date</Label>
              <Input
                type="number"
                value={ruleForm.daysOffset}
                onChange={(e) =>
                  setRuleForm({
                    ...ruleForm,
                    daysOffset: Number(e.target.value)
                  })
                }
              />
            </div>
            <div className="col-span-3 flex gap-2">
              <Button type="submit" variant="teal" size="sm">
                {editingRuleId ? "Update Reminder Rule" : "Add Reminder Cadence"}
              </Button>
              {editingRuleId && (
                <Button type="button" variant="outline" size="sm" onClick={resetRuleForm}>
                  Cancel
                </Button>
              )}
            </div>
          </form>

          <div className="divide-y divide-[#C9D3DF] border-t border-[#C9D3DF] pt-2 text-xs">
            {rules.length === 0 && (
              <div className="py-3 text-center text-[#5A6B80]">No reminder rules yet.</div>
            )}
            {rules.map((r) => (
              <div key={r.id} className="py-2 flex items-center justify-between gap-2">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={r.isEnabled}
                    onChange={() => void toggleRule(r)}
                    className="accent-[#14B39A]"
                    title={r.isEnabled ? "Enabled — click to disable" : "Disabled — click to enable"}
                  />
                  <span className={r.isEnabled ? "font-semibold" : "font-semibold opacity-50 line-through"}>
                    {r.label}
                  </span>
                </label>
                <div className="flex items-center gap-1">
                  <span className="mr-2 text-[#5A6B80]">
                    {r.daysOffset < 0
                      ? `${Math.abs(r.daysOffset)} days before due`
                      : r.daysOffset === 0
                        ? "On due date"
                        : `${r.daysOffset} days overdue`}
                  </span>
                  <Button variant="outline" size="sm" onClick={() => startEditRule(r)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    title="Delete"
                    className="text-red-600 hover:bg-red-50 hover:text-red-700"
                    onClick={() => void deleteRule(r)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="text-sm font-bold text-[#0A2540] mb-3">
          Recent Email Delivery Log
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#F4F6F9] text-[#5A6B80] border-b border-[#C9D3DF]">
              <tr>
                <th className="px-3 py-2">Sent At</th>
                <th className="px-3 py-2">Recipient</th>
                <th className="px-3 py-2">Subject</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#C9D3DF]">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2 text-[#5A6B80]">
                    {l.createdAt.slice(0, 19).replace("T", " ")}
                  </td>
                  <td className="px-3 py-2 font-medium">{l.recipientEmail}</td>
                  <td className="px-3 py-2">{l.subject}</td>
                  <td className="px-3 py-2 font-semibold text-emerald-700">
                    {l.status}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

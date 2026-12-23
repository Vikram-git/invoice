"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import {
  LayoutDashboard,
  FileText,
  Users,
  Briefcase,
  FileSpreadsheet,
  Repeat,
  Receipt,
  BarChart3,
  Settings,
  PlusCircle,
  LogOut,
  Building2
} from "lucide-react";

interface MembershipItem {
  companyId: string;
  role: string;
  companyName: string;
  companySlug: string;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard & Ageing", icon: LayoutDashboard },
  { href: "/invoices", label: "Invoices", icon: FileText },
  { href: "/invoices/new", label: "New Invoice", icon: PlusCircle },
  { href: "/customers", label: "Customers & Statements", icon: Users },
  { href: "/services", label: "Service & Goods Catalogue", icon: Briefcase },
  { href: "/quotes", label: "Quotes & Proformas", icon: FileSpreadsheet },
  { href: "/automation", label: "Recurring & Reminders", icon: Repeat },
  { href: "/expenses", label: "Expenses & ITC", icon: Receipt },
  { href: "/reports", label: "GSTR-1 & Backup", icon: BarChart3 },
  { href: "/settings", label: "Company, Team & 2FA", icon: Settings }
];

export function AppShell({
  user,
  activeCompanyId,
  activeRole,
  memberships,
  children
}: {
  user: { name: string; email: string };
  activeCompanyId: string;
  activeRole: string;
  memberships: MembershipItem[];
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();

  async function handleSwitchCompany(nextCompanyId: string) {
    if (nextCompanyId === "__new__") {
      router.push("/onboarding");
      return;
    }
    await fetch("/api/companies", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ switchCompanyId: nextCompanyId })
    });
    router.refresh();
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col lg:flex-row">
      <aside className="no-print w-full lg:w-64 bg-[#0A2540] text-white flex flex-col justify-between shrink-0">
        <div>
          <div className="p-4 border-b border-white/10">
            <div className="flex items-center justify-between">
              <span className="font-bold text-base tracking-tight">
                ExlAthena Invoice
              </span>
              <span className="rounded bg-[#14B39A]/20 border border-[#14B39A]/50 px-1.5 py-0.5 text-[10px] font-bold text-[#14B39A]">
                {activeRole}
              </span>
            </div>

            <div className="mt-3">
              <label
                htmlFor="company-switcher"
                className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-300 mb-1"
              >
                <Building2 className="h-3 w-3" /> Active Company
              </label>
              <select
                id="company-switcher"
                value={activeCompanyId}
                onChange={(e) => void handleSwitchCompany(e.target.value)}
                className="w-full rounded bg-white/10 border border-white/20 px-2.5 py-1.5 text-xs text-white focus:outline-none focus:ring-1 focus:ring-[#14B39A]"
              >
                {memberships.map((m) => (
                  <option
                    key={m.companyId}
                    value={m.companyId}
                    className="text-[#0A2540]"
                  >
                    {m.companyName}
                  </option>
                ))}
                <option value="__new__" className="text-[#0A2540] font-semibold">
                  + Onboard New Company...
                </option>
              </select>
            </div>
          </div>

          <nav className="p-2 flex lg:flex-col gap-1 overflow-x-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active =
                pathname === item.href ||
                (item.href !== "/invoices" && pathname.startsWith(item.href));
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  prefetch={false}
                  className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors ${
                    active
                      ? "bg-[#14B39A] text-white"
                      : "text-slate-200 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="hidden lg:block p-4 border-t border-white/10 text-xs">
          <div className="font-semibold truncate">{user.name}</div>
          <div className="text-slate-300 truncate text-[11px]">{user.email}</div>
          <button
            type="button"
            onClick={() => void signOut({ callbackUrl: "/login" })}
            className="mt-3 inline-flex items-center gap-1.5 text-slate-300 hover:text-white text-xs"
          >
            <LogOut className="h-3.5 w-3.5" /> Sign out
          </button>
        </div>
      </aside>

      <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 print:p-0">{children}</main>
    </div>
  );
}

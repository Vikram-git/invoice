import { redirect } from "next/navigation";
import Link from "next/link";
import { auth } from "@/lib/auth";
import { getSessionMemberships } from "@/lib/rbac";

export default async function HomePage() {
  const session = await auth();
  if (session?.user?.id) {
    const memberships = await getSessionMemberships(session.user.id);
    if (memberships.length === 0) {
      redirect("/onboarding");
    }
    redirect("/dashboard");
  }

  return (
    <main className="min-h-screen bg-[#F4F6F9] flex flex-col justify-between">
      <header className="border-b border-[#C9D3DF] bg-white">
        <div className="mx-auto max-w-6xl px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-8 w-8 rounded bg-[#0A2540] flex items-center justify-center text-white font-bold">
              E
            </div>
            <div>
              <span className="font-bold text-lg text-[#0A2540]">ExlAthena Invoice</span>
              <span className="ml-2 text-xs font-semibold text-[#14B39A] uppercase tracking-wider">
                India GST SaaS
              </span>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-md border border-[#C9D3DF] bg-white px-4 py-2 text-sm font-medium text-[#0A2540] hover:bg-[#F4F6F9]"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="rounded-md bg-[#0A2540] px-4 py-2 text-sm font-medium text-white hover:bg-[#0A2540]/90"
            >
              Get started
            </Link>
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-5xl px-6 py-20 text-center">
        <p className="inline-block rounded-full border border-[#14B39A]/40 bg-[#14B39A]/10 px-3 py-1 text-xs font-semibold text-[#0A2540] mb-4">
          Built for Indian IT, Consulting &amp; Service Businesses
        </p>
        <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-[#0A2540] leading-tight">
          Audit-grade GST invoicing with strict A4 print fidelity
        </h1>
        <p className="mt-4 text-base sm:text-lg text-[#5A6B80] max-w-2xl mx-auto">
          Multi-company isolation with PostgreSQL RLS, per-FY sequential numbering, CGST/SGST &amp; IGST precision, TDS &amp; ageing ledgers, GSTR-1 Excel exports, and immutable PDFs.
        </p>
        <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
          <Link
            href="/signup"
            className="rounded-md bg-[#14B39A] px-6 py-3 text-sm font-semibold text-white hover:bg-[#119a84]"
          >
            Create company workspace
          </Link>
          <Link
            href="/login"
            className="rounded-md border border-[#C9D3DF] bg-white px-6 py-3 text-sm font-semibold text-[#0A2540] hover:bg-[#F4F6F9]"
          >
            Sign in to existing workspace
          </Link>
        </div>
      </section>

      <footer className="border-t border-[#C9D3DF] bg-white py-5 text-center text-xs text-[#5A6B80]">
        ExlAthena Invoice · Private S3 Storage (ap-south-1) · PostgreSQL Row-Level Security
      </footer>
    </main>
  );
}

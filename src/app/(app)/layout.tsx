import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { ALL_ROLES, HttpError, requireCompanyContext } from "@/lib/rbac";
import { AppShell } from "@/components/app-shell";

export const dynamic = "force-dynamic";

export default async function AuthenticatedAppLayout({
  children
}: {
  children: React.ReactNode;
}) {
  const session = await auth();
  if (!session?.user?.id) {
    redirect("/login");
  }

  let ctx;
  try {
    ctx = await requireCompanyContext(ALL_ROLES);
  } catch (err) {
    if (err instanceof HttpError && err.message === "ONBOARDING_REQUIRED") {
      redirect("/onboarding");
    }
    redirect("/login");
  }

  return (
    <AppShell
      user={{ name: ctx.name, email: ctx.email }}
      activeCompanyId={ctx.companyId}
      activeRole={ctx.role}
      memberships={ctx.memberships}
    >
      {children}
    </AppShell>
  );
}

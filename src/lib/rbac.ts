import { cookies, headers } from "next/headers";
import { NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { auth } from "./auth";
import { prismaSystem, withCompanyRls, type TenantTx } from "./db";

export const ACTIVE_COMPANY_COOKIE = "exl_active_company";

export const WRITE_ROLES: Role[] = ["OWNER", "ADMIN", "ACCOUNTANT"];
export const ADMIN_ROLES: Role[] = ["OWNER", "ADMIN"];
export const ALL_ROLES: Role[] = ["OWNER", "ADMIN", "ACCOUNTANT", "VIEWER"];

export class HttpError extends Error {
  public readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface AuthenticatedCompanyContext {
  userId: string;
  email: string;
  name: string;
  companyId: string;
  role: Role;
  memberships: Array<{
    companyId: string;
    role: Role;
    companyName: string;
    companySlug: string;
  }>;
}

export async function getSessionMemberships(userId: string) {
  const rows = await prismaSystem.membership.findMany({
    where: { userId, isActive: true },
    orderBy: { createdAt: "asc" }
  });

  const enriched: Array<{
    companyId: string;
    role: Role;
    companyName: string;
    companySlug: string;
  }> = [];

  for (const m of rows) {
    const comp = await withCompanyRls(m.companyId, (tx) =>
      tx.company.findUnique({
        where: { id: m.companyId },
        select: { id: true, legalName: true, slug: true }
      })
    );
    if (comp) {
      enriched.push({
        companyId: comp.id,
        role: m.role,
        companyName: comp.legalName,
        companySlug: comp.slug
      });
    }
  }

  return enriched;
}

export async function requireAuthenticatedUser() {
  const session = await auth();
  if (!session?.user?.id) {
    throw new HttpError(401, "Authentication required");
  }
  return session.user;
}

export async function requireCompanyContext(
  allowedRoles: Role[] = ALL_ROLES,
  explicitCompanyId?: string | null
): Promise<AuthenticatedCompanyContext> {
  const user = await requireAuthenticatedUser();
  const memberships = await getSessionMemberships(user.id);

  if (memberships.length === 0) {
    throw new HttpError(403, "ONBOARDING_REQUIRED");
  }

  const hdrs = await headers();
  const cookieStore = await cookies();
  const requestedId =
    explicitCompanyId ||
    hdrs.get("x-company-id") ||
    cookieStore.get(ACTIVE_COMPANY_COOKIE)?.value ||
    memberships[0]?.companyId;

  const matched = memberships.find((m) => m.companyId === requestedId) ??
    (explicitCompanyId || hdrs.get("x-company-id") ? undefined : memberships[0]);

  if (!matched) {
    throw new HttpError(403, "Access denied to the requested company workspace");
  }

  if (!allowedRoles.includes(matched.role)) {
    throw new HttpError(
      403,
      `Role ${matched.role} does not have permission for this action`
    );
  }

  return {
    userId: user.id,
    email: user.email,
    name: user.name,
    companyId: matched.companyId,
    role: matched.role,
    memberships
  };
}

export async function runTenantAction<T>(
  allowedRoles: Role[],
  fn: (ctx: AuthenticatedCompanyContext, tx: TenantTx) => Promise<T>,
  explicitCompanyId?: string | null
): Promise<T> {
  const ctx = await requireCompanyContext(allowedRoles, explicitCompanyId);
  return withCompanyRls(ctx.companyId, (tx) => fn(ctx, tx));
}

export function jsonErrorResponse(err: unknown): NextResponse {
  if (err instanceof HttpError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  const message = err instanceof Error ? err.message : "Internal server error";
  const isValidation =
    message.includes("locked and immutable") ||
    message.includes("cannot be deleted") ||
    message.includes("Invalid") ||
    message.includes("exceed");
  return NextResponse.json(
    { error: message },
    { status: isValidation ? 400 : 500 }
  );
}

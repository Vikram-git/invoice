import { Prisma, PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prismaSystem?: PrismaClient;
};

/**
 * System-level PrismaClient used ONLY for:
 * 1. Global non-tenant tables (`User`, `Membership`, `VerificationToken`, `GstState`, `SacCode`)
 * 2. Opening tenant-isolated transactions via `withCompanyRls(companyId, fn)`
 */
function resolveRuntimeDbUrl(): string {
  const base = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL || "";
  if (!base) return "";
  // When using pooled / PGLiteSocketServer port 5433, enable pgbouncer statement mode
  // so named prepared statements never collide across multiplexed connections.
  if (/:543[3-9]\//.test(base) && !base.includes("pgbouncer=true")) {
    const sep = base.includes("?") ? "&" : "?";
    return `${base}${sep}pgbouncer=true&connection_limit=1`;
  }
  return base;
}

export const prismaSystem: PrismaClient =
  globalForPrisma.prismaSystem ??
  new PrismaClient({
    datasources: {
      db: {
        url: resolveRuntimeDbUrl()
      }
    },
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"]
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prismaSystem = prismaSystem;
}

export type TenantTx = Prisma.TransactionClient;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Executes `fn(tx)` inside a PostgreSQL transaction bound to:
 *   1. `SET LOCAL ROLE invoice_app` (non-superuser NOBYPASSRLS role)
 *   2. `SELECT set_config('app.current_company_id', companyId, true)`
 * Every business table has `FORCE ROW LEVEL SECURITY`, guaranteeing at the
 * database engine level that Company A can never read or mutate Company B's rows.
 */
export async function withCompanyRls<T>(
  companyId: string,
  fn: (tx: TenantTx) => Promise<T>,
  options?: { timeout?: number; maxWait?: number }
): Promise<T> {
  if (!UUID_RE.test(companyId)) {
    throw new Error("Invalid companyId UUID for tenant RLS context");
  }

  return prismaSystem.$transaction(
    async (tx) => {
      await tx.$executeRawUnsafe(`SET LOCAL ROLE invoice_app`);
      await tx.$executeRaw`SELECT set_config('app.current_company_id', ${companyId}, true)`;
      return fn(tx);
    },
    {
      maxWait: options?.maxWait ?? 15000,
      timeout: options?.timeout ?? 30000
    }
  );
}

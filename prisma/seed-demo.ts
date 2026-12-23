import { hash } from "@node-rs/argon2";
import { prismaSystem } from "../src/lib/db";
import { DEMO_EMAIL, DEMO_PASSWORD } from "../src/lib/demo";

/**
 * Creates (or resets) the public demo user and attaches it to the seeded ExlAthena workspace.
 * Run after `pnpm db:seed`:  pnpm db:seed:demo
 */
const EXL_COMPANY_ID = "11111111-2222-4333-8444-555555555555";

async function main() {
  const company = await prismaSystem.company.findUnique({ where: { id: EXL_COMPANY_ID } });
  if (!company) {
    throw new Error("Seeded ExlAthena company not found. Run `pnpm db:seed` first.");
  }

  const passwordHash = await hash(DEMO_PASSWORD);
  const user = await prismaSystem.user.upsert({
    where: { email: DEMO_EMAIL },
    update: { passwordHash, emailVerifiedAt: new Date() },
    create: {
      email: DEMO_EMAIL,
      name: "Demo User",
      passwordHash,
      emailVerifiedAt: new Date()
    }
  });

  await prismaSystem.membership.upsert({
    where: { companyId_userId: { companyId: EXL_COMPANY_ID, userId: user.id } },
    update: { role: "OWNER", isActive: true },
    create: { companyId: EXL_COMPANY_ID, userId: user.id, role: "OWNER", isActive: true }
  });

  process.stdout.write(`Demo user ready: ${DEMO_EMAIL} -> ${company.legalName}\n`);
  await prismaSystem.$disconnect();
}

main().catch((err) => {
  process.stderr.write(`Demo seed failed: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});

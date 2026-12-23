# ExlAthena Invoice — Multi-Company Indian GST Invoicing SaaS

Production-grade multi-tenant Indian GST invoicing web application built with **Next.js App Router**, **TypeScript (`strict: true`)**, **Tailwind CSS**, **Prisma**, **PostgreSQL 16 Row-Level Security (`FORCE ROW LEVEL SECURITY`)**, **Auth.js v5 (Argon2 + TOTP 2FA)**, **S3 Private Object Storage (`ap-south-1`)**, and **Playwright Headless Chromium PDF Rendering**.

Every rendered invoice matches the **ExlAthena-Invoice-Template.xlsx** (`Invoice` sheet) layout, A4 `0.4 in` margins, exact column proportions (`6 : 40 : 11 : 14 : 15 : 18`), colour palette (`#0A2540`, `#14B39A`, `#5A6B80`, `#C9D3DF`, `#F4F6F9`), embedded transparent PNG logo (`1.69 in × 0.35 in`), Indian lakh/crore grouping, exact unhyphenated `Amount in words` formula, conditional MSME Section 16 clause, and dual frozen copies (`ORIGINAL FOR RECIPIENT` & `DUPLICATE FOR SUPPLIER`).

---

## Feature Matrix (Phases 1–5 Complete)

### Phase 1 — Core Multi-Tenant Invoicing
- **Authentication & Security:** Email/password signup & login (Argon2id), email verification, password reset, optional TOTP 2FA, workspace RBAC (`OWNER`, `ADMIN`, `ACCOUNTANT`, `VIEWER`), staff invitations, and login/reset rate limiting.
- **Company Onboarding & Switcher:** Create unlimited company workspaces with independent GSTIN, PAN, CIN, Udyam MSME number, bank account, logo, signature, and invoice prefix (`PREFIX/YY-YY/NNN`).
- **PostgreSQL Row-Level Security:** Every tenant table enforces `ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY` under the `invoice_app` (`NOBYPASSRLS`) role using transaction-local `app.current_company_id`.
- **Customers & Service/Goods Catalogue:** Full CRUD + bulk CSV import + workbook SAC quick guide (`998314`, `998313`, `998315`, `998316`, `998311`, `998399`) and all 36 Indian States/UTs (`Lists` sheet).
- **Live-Preview Invoice Studio:** Split-screen editor with real-time pixel-accurate `<InvoicePaperPreview />`, atomic `SELECT ... FOR UPDATE` per-company per-Financial-Year (`Apr 1 – Mar 31`) sequential numbering, immutable JSON snapshots, PostgreSQL `BEFORE UPDATE OR DELETE` immutability triggers, and frozen Original + Duplicate PDFs in private storage.

### Phase 2 — Money, Receivables & Adjustments
- **Invoice Lifecycle:** `DRAFT`, `ISSUED`, `SENT`, `PARTIALLY_PAID`, `PAID`, `OVERDUE`, and `CANCELLED` (preserving legal invoice number sequence).
- **Receipts & TDS Tracking:** Record full/partial payments (`NEFT`, `RTGS`, `IMPS`, `UPI`, `CHEQUE`, `WIRE`) plus TDS withheld u/s `194J`.
- **Credit Notes & Debit Notes:** Linked to issued invoices with GST adjustment, frozen PDFs, and automatic receivable recalculation.
- **Cashflow & Ageing Dashboard:** Total billed, cash received, TDS withheld, outstanding, overdue, and 5-bucket ageing (`Current`, `1–30`, `31–60`, `61–90`, `90+` days) + downloadable Customer Account Statements.

### Phase 3 — Sharing, Quotations & Automation
- **Email PDF & Delivery Logs:** Transactional email dispatch attaching the frozen `ORIGINAL FOR RECIPIENT` PDF with audit & delivery status logs.
- **Expiring Share View & WhatsApp:** Token-hashed expiring public view URLs (`/share/[token]`), WhatsApp prefilled share links, and opt-in UPI QR links (disabled by default).
- **Scheduled Payment Reminders & Recurring Retainers:** Configurable reminder rules (`-3`, `0`, `+7` days from due date) and recurring retainer schedules that generate **Draft** invoices for human review rather than silently issuing legal GST numbers.
- **Quotations & Proforma Invoices:** Dedicated series (`PREFIX-QT/YY-YY/NNN`, `PREFIX-PF/YY-YY/NNN`), PDFs, and 1-click conversion into Draft Tax Invoices.

### Phase 4 — Team, Compliance Reports & SaaS Operations
- **GSTR-1 & Sales Register Exports:** Multi-sheet `.xlsx` workbook (`Sales Register`, `B2B`, `B2CL`, `B2CS`, `EXP`, `CDNR`, `HSN_SAC_Summary` Table 12) and `.csv` export.
- **Full Tenant Backup & Portability:** 1-click JSON export of all company records, invoices, payments, notes, expenses, and audit logs.
- **Expenses, Audit Logs & SaaS Plans:** Input GST / ITC expense ledger, workspace subscription tiers (`STARTER`, `GROWTH`, `SCALE`, `ENTERPRISE`), and append-only audit log viewer.

### Phase 5 — Advanced Indian & Global Billing
- **GST E-Invoicing (IRN + Signed QR):** NIC schema payload generation, 64-char IRN, Ack No/Date, and signed QR embedded on regenerated PDFs.
- **Extended Invoice Modes:** Goods (`HSN`), per-line discounts, mixed GST rates per line with SAC/HSN tax breakup table, `>8` line multi-page pagination with repeating table headers, and zero-rated LUT Export / multi-currency (`USD`, `EUR`, `GBP`) invoices with `INR` exchange conversion.

---

## Quick Start (Local Zero-Docker Sandbox / macOS / Linux)

1. Copy environment variables (already configured in `.env` for local dev):
   ```bash
   cp .env.example .env
   pnpm install
   ```
2. Start the local PostgreSQL 16 + SMTP capture daemon:
   ```bash
   pnpm db:local:start
   ```
3. Run Prisma migrations (including PostgreSQL RLS policies & immutability triggers) and seed from `./reference/ExlAthena-Invoice-Template.xlsx`:
   ```bash
   pnpm db:migrate
   pnpm db:seed
   ```
4. Launch the app:
   ```bash
   pnpm dev
   ```
   Open `http://localhost:3000`. Seeded ExlAthena owner credentials are read from `SEED_ADMIN_EMAIL` (workbook email `billing@exlathena.com` by default) and `SEED_ADMIN_PASSWORD` (`ExlAthena@2026!Secure` by default in `.env.example`).

---

## Demo Login

The login page has a **Try live demo (one click)** button, and `/login?demo=1` signs in automatically.

- Create the demo user on a fresh setup (after `pnpm db:seed`): `pnpm db:seed:demo`
- Credentials: `showcase@apexlabs.in` / `Showcase@2026!` (public demo only; see `src/lib/demo.ts`)
- Hide the button on a real production tenant with `NEXT_PUBLIC_DEMO_LOGIN="false"`

## Docker Compose Stack (PostgreSQL 16 + MinIO S3 + Mailpit + Daily Backup)

```bash
docker compose up --build -d
```
- Web App: `http://localhost:3000`
- MinIO Console: `http://localhost:9001`
- Mailpit Web UI: `http://localhost:8025`

### Database Backup & Restore
- **Automated Daily Backup:** `pg-backup` runs `scripts/backup-db.sh` every 24 hours into `./backups` with 30-day retention.
- **Manual Backup:** `PGDATABASE=exlathena_invoice ./scripts/backup-db.sh`
- **Restore:** `PGDATABASE=exlathena_invoice ./scripts/restore-db.sh ./backups/<dump-file>.dump`

---

## Production Deployment (`ap-south-1` Mumbai)

1. Provision **Amazon RDS for PostgreSQL 16** (or Neon/Supabase in `ap-south-1` Mumbai) with daily automated snapshots + PITR enabled.
2. Provision a **private Amazon S3 bucket** in `ap-south-1` (`BlockPublicAcls=true`, SSE-S3 or KMS encryption).
3. Run migrations using `DATABASE_URL_ADMIN` (`pnpm db:migrate`), and configure the runtime application with `DATABASE_URL` pointing to the `invoice_app` (`NOBYPASSRLS`) role so PostgreSQL enforces tenant isolation on every query.
4. Deploy the `Dockerfile` to AWS ECS Fargate / App Runner / Railway (`ap-south-1`) with `AUTH_SECRET`, `S3_*`, and `SMTP_*` (Amazon SES Mumbai) secrets injected via Secret Manager.

---

## Quality & Test Commands

```bash
pnpm typecheck     # Strict TypeScript check (0 errors)
pnpm lint          # ESLint (--max-warnings=0)
pnpm test          # Vitest unit, PostgreSQL RLS, concurrency, immutability & workbook parity tests
pnpm build         # Production Next.js standalone build
```

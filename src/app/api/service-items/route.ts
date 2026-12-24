import { NextRequest, NextResponse } from "next/server";
import Papa from "papaparse";
import { Prisma } from "@prisma/client";
import {
  ALL_ROLES,
  jsonErrorResponse,
  runTenantAction,
  WRITE_ROLES
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import { serviceItemSchema } from "@/lib/validation";
import { writeAuditLog } from "@/lib/audit";

export async function GET() {
  try {
    const items = await runTenantAction(ALL_ROLES, (_ctx, tx) =>
      tx.serviceItem.findMany({
        where: { isArchived: false },
        orderBy: { name: "asc" }
      })
    );
    return jsonSafe({ items });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    if (req.nextUrl.searchParams.get("csv") === "1") {
      const body = (await req.json()) as { csv?: string };
      const parsedCsv = Papa.parse<Record<string, string>>(body.csv || "", {
        header: true,
        skipEmptyLines: true
      });

      const res = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
        let count = 0;
        const errors: string[] = [];

        for (let idx = 0; idx < parsedCsv.data.length; idx++) {
          const row = parsedCsv.data[idx] || {};
          const candidate = serviceItemSchema.safeParse({
            itemType:
              (row.itemType || "SERVICE").toUpperCase() === "GOODS"
                ? "GOODS"
                : "SERVICE",
            name: row.name || row.description || "",
            description: row.description || row.name || "",
            sacOrHsnCode: row.sacOrHsnCode || row.sac || "998314",
            defaultRateRupees: Number(row.rate || row.defaultRateRupees || 0),
            defaultQty: Number(row.qty || row.defaultQty || 1),
            unit: row.unit || null,
            taxRatePct: Number(row.taxRatePct || 18)
          });

          if (!candidate.success) {
            errors.push(
              `Row ${idx + 2}: ${candidate.error.issues[0]?.message || "Invalid item"}`
            );
            continue;
          }
          const d = candidate.data;
          await tx.serviceItem.create({
            data: {
              companyId: ctx.companyId,
              itemType: d.itemType,
              name: d.name,
              description: d.description,
              sacOrHsnCode: d.sacOrHsnCode,
              defaultRatePaise: BigInt(Math.round(d.defaultRateRupees * 100)),
              defaultQty: new Prisma.Decimal(String(d.defaultQty)),
              unit: d.unit || null,
              taxRateBps: Math.round(d.taxRatePct * 100)
            }
          });
          count += 1;
        }

        await writeAuditLog(tx, {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          action: "SERVICE_ITEMS_CSV_IMPORTED",
          entityType: "ServiceItem",
          entityId: "bulk",
          metadata: { importedCount: count }
        });

        return { importedCount: count, errors };
      });

      return jsonSafe(res, 201);
    }

    const body = await req.json();
    const parsed = serviceItemSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid item" },
        { status: 400 }
      );
    }
    const d = parsed.data;
    const created = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const item = await tx.serviceItem.create({
        data: {
          companyId: ctx.companyId,
          itemType: d.itemType,
          name: d.name,
          description: d.description,
          sacOrHsnCode: d.sacOrHsnCode,
          defaultRatePaise: BigInt(Math.round(d.defaultRateRupees * 100)),
          defaultQty: new Prisma.Decimal(String(d.defaultQty)),
          unit: d.unit || null,
          taxRateBps: Math.round(d.taxRatePct * 100)
        }
      });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "SERVICE_ITEM_CREATED",
        entityType: "ServiceItem",
        entityId: item.id
      });
      return item;
    });

    return jsonSafe({ item: created }, 201);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing item id" }, { status: 400 });
    }
    const parsed = serviceItemSchema.safeParse(await req.json());
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid item" },
        { status: 400 }
      );
    }
    const d = parsed.data;
    const item = await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const existing = await tx.serviceItem.findFirst({
        where: { id, companyId: ctx.companyId, isArchived: false }
      });
      if (!existing) throw new Error("Service item not found");
      const updated = await tx.serviceItem.update({
        where: { id: existing.id },
        data: {
          itemType: d.itemType,
          name: d.name,
          description: d.description,
          sacOrHsnCode: d.sacOrHsnCode,
          defaultRatePaise: BigInt(Math.round(d.defaultRateRupees * 100)),
          defaultQty: new Prisma.Decimal(String(d.defaultQty)),
          unit: d.unit || null,
          taxRateBps: Math.round(d.taxRatePct * 100)
        }
      });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "SERVICE_ITEM_UPDATED",
        entityType: "ServiceItem",
        entityId: updated.id
      });
      return updated;
    });
    return jsonSafe({ item });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Missing item id" }, { status: 400 });
    }
    await runTenantAction(WRITE_ROLES, async (ctx, tx) => {
      const existing = await tx.serviceItem.findFirst({
        where: { id, companyId: ctx.companyId }
      });
      if (!existing) throw new Error("Service item not found");
      await tx.serviceItem.update({
        where: { id: existing.id },
        data: { isArchived: true }
      });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "SERVICE_ITEM_ARCHIVED",
        entityType: "ServiceItem",
        entityId: existing.id
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

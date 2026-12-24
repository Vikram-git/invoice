import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { prismaSystem, withCompanyRls } from "@/lib/db";
import {
  ADMIN_ROLES,
  ALL_ROLES,
  jsonErrorResponse,
  requireAuthenticatedUser,
  requireCompanyContext,
  runTenantAction
} from "@/lib/rbac";
import { jsonSafe } from "@/lib/serializers";
import {
  acceptStaffInvitation,
  createStaffInvitation
} from "@/lib/services/business-service";
import { inviteStaffSchema } from "@/lib/validation";
import { writeAuditLog } from "@/lib/audit";

export async function GET() {
  try {
    // Query prismaSystem OUTSIDE withCompanyRls so single-connection pools (PGlite) never self-deadlock.
    const ctx = await requireCompanyContext(ALL_ROLES);
    const memberships = await prismaSystem.membership.findMany({
      where: { companyId: ctx.companyId, isActive: true },
      include: {
        user: {
          select: { id: true, name: true, email: true, totpEnabled: true }
        }
      },
      orderBy: { createdAt: "asc" }
    });
    const invitations = await withCompanyRls(ctx.companyId, (tx) =>
      tx.companyInvitation.findMany({
        where: { companyId: ctx.companyId, acceptedAt: null },
        orderBy: { createdAt: "desc" }
      })
    );
    return jsonSafe({ memberships, invitations });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    if (body && typeof body === "object" && "acceptToken" in body) {
      const user = await requireAuthenticatedUser();
      const membership = await acceptStaffInvitation({
        rawToken: String(body.acceptToken),
        userId: user.id,
        userEmail: user.email
      });
      return jsonSafe({ ok: true, membership });
    }

    const parsed = inviteStaffSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid invite" },
        { status: 400 }
      );
    }

    const res = await runTenantAction(ADMIN_ROLES, (ctx, tx) =>
      createStaffInvitation(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        input: parsed.data
      })
    );

    return jsonSafe(res, 201);
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      membershipId: string;
      role?: Role;
      isActive?: boolean;
    };

    const ctx = await requireCompanyContext(["OWNER"]);
    const target = await prismaSystem.membership.findFirst({
      where: { id: body.membershipId, companyId: ctx.companyId }
    });
    if (!target) {
      return NextResponse.json({ error: "Member not found" }, { status: 404 });
    }
    if (target.userId === ctx.userId && body.role && body.role !== target.role) {
      return NextResponse.json(
        { error: "You cannot change your own role" },
        { status: 400 }
      );
    }
    if (target.userId === ctx.userId && body.isActive === false) {
      return NextResponse.json(
        { error: "Owner cannot deactivate their own membership" },
        { status: 400 }
      );
    }

    const row = await prismaSystem.membership.update({
      where: { id: target.id },
      data: {
        ...(body.role ? { role: body.role } : {}),
        ...(body.isActive !== undefined ? { isActive: body.isActive } : {})
      }
    });

    await withCompanyRls(ctx.companyId, (tx) =>
      writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "MEMBER_PERMISSION_UPDATED",
        entityType: "Membership",
        entityId: row.id,
        metadata: { role: row.role, isActive: row.isActive }
      })
    );

    return jsonSafe({ membership: row });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const invitationId = req.nextUrl.searchParams.get("invitationId");
    if (!invitationId) {
      return NextResponse.json({ error: "Missing invitation id" }, { status: 400 });
    }
    await runTenantAction(ADMIN_ROLES, async (ctx, tx) => {
      const inv = await tx.companyInvitation.findFirst({
        where: { id: invitationId, companyId: ctx.companyId, acceptedAt: null }
      });
      if (!inv) throw new Error("Invitation not found");
      await tx.companyInvitation.delete({ where: { id: inv.id } });
      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "INVITATION_REVOKED",
        entityType: "CompanyInvitation",
        entityId: inv.id,
        metadata: { email: inv.email, role: inv.role }
      });
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

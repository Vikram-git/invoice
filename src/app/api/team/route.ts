import { NextRequest, NextResponse } from "next/server";
import type { Role } from "@prisma/client";
import { prismaSystem } from "@/lib/db";
import {
  ADMIN_ROLES,
  ALL_ROLES,
  jsonErrorResponse,
  requireAuthenticatedUser,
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
    const data = await runTenantAction(ALL_ROLES, async (ctx, tx) => {
      const [memberships, invitations] = await Promise.all([
        prismaSystem.membership.findMany({
          where: { companyId: ctx.companyId, isActive: true },
          include: {
            user: {
              select: { id: true, name: true, email: true, totpEnabled: true }
            }
          },
          orderBy: { createdAt: "asc" }
        }),
        tx.companyInvitation.findMany({
          where: { companyId: ctx.companyId, acceptedAt: null },
          orderBy: { createdAt: "desc" }
        })
      ]);
      return { memberships, invitations };
    });
    return jsonSafe(data);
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

    const updated = await runTenantAction(["OWNER"], async (ctx, tx) => {
      const target = await prismaSystem.membership.findFirst({
        where: { id: body.membershipId, companyId: ctx.companyId }
      });
      if (!target) throw new Error("Member not found");
      if (target.userId === ctx.userId && body.isActive === false) {
        throw new Error("Owner cannot deactivate their own membership");
      }

      const row = await prismaSystem.membership.update({
        where: { id: target.id },
        data: {
          ...(body.role ? { role: body.role } : {}),
          ...(body.isActive !== undefined ? { isActive: body.isActive } : {})
        }
      });

      await writeAuditLog(tx, {
        companyId: ctx.companyId,
        actorUserId: ctx.userId,
        action: "MEMBER_PERMISSION_UPDATED",
        entityType: "Membership",
        entityId: row.id,
        metadata: { role: row.role, isActive: row.isActive }
      });

      return row;
    });

    return jsonSafe({ membership: updated });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

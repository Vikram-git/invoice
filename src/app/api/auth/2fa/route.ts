import { NextRequest, NextResponse } from "next/server";
import { prismaSystem } from "@/lib/db";
import { jsonErrorResponse, requireAuthenticatedUser } from "@/lib/rbac";
import {
  confirmTotpEnrollment,
  disableTotp,
  prepareTotpEnrollment
} from "@/lib/services/business-service";

export async function GET() {
  try {
    const user = await requireAuthenticatedUser();
    const row = await prismaSystem.user.findUniqueOrThrow({
      where: { id: user.id },
      select: { totpEnabled: true }
    });
    return NextResponse.json({ totpEnabled: row.totpEnabled });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuthenticatedUser();
    const body = (await req.json()) as {
      action: "setup" | "confirm" | "enable" | "disable";
      code?: string;
    };
    if (body.action === "setup") {
      const setup = await prepareTotpEnrollment(user.id);
      return NextResponse.json({ ...setup, qrDataUrl: setup.qrDataUri });
    }
    if (body.action === "confirm" || body.action === "enable") {
      const res = await confirmTotpEnrollment(user.id, body.code || "");
      return NextResponse.json(res);
    }
    if (body.action === "disable") {
      const res = await disableTotp(user.id);
      return NextResponse.json(res);
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (err) {
    return jsonErrorResponse(err);
  }
}

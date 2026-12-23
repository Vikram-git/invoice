import { NextRequest, NextResponse } from "next/server";
import { prismaSystem } from "@/lib/db";
import { sha256Hex } from "@/lib/crypto";

export async function POST(req: NextRequest) {
  try {
    const { token } = (await req.json()) as { token?: string };
    if (!token) {
      return NextResponse.json({ error: "Missing verification token" }, { status: 400 });
    }
    const tokenHash = sha256Hex(token);
    const record = await prismaSystem.verificationToken.findUnique({
      where: { tokenHash }
    });
    if (
      !record ||
      record.purpose !== "EMAIL_VERIFY" ||
      record.usedAt ||
      record.expiresAt.getTime() < Date.now()
    ) {
      return NextResponse.json(
        { error: "Verification link is invalid or has expired" },
        { status: 400 }
      );
    }

    await prismaSystem.$transaction([
      prismaSystem.verificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() }
      }),
      prismaSystem.user.update({
        where: { email: record.email },
        data: { emailVerifiedAt: new Date() }
      })
    ]);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Verification failed" },
      { status: 500 }
    );
  }
}

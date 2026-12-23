import { NextRequest, NextResponse } from "next/server";
import { hash } from "@node-rs/argon2";
import { prismaSystem } from "@/lib/db";
import { generateRandomToken, sha256Hex } from "@/lib/crypto";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { sendSystemEmail } from "@/lib/email";

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`pwreset:${ip}`, 8, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const body = (await req.json()) as {
    action?: "request" | "confirm";
    email?: string;
    token?: string;
    newPassword?: string;
  };

  if (body.action === "request") {
    const email = (body.email || "").trim().toLowerCase();
    if (!email) {
      return NextResponse.json({ error: "Email is required" }, { status: 400 });
    }
    const user = await prismaSystem.user.findUnique({ where: { email } });
    if (user) {
      const rawToken = generateRandomToken(32);
      await prismaSystem.verificationToken.create({
        data: {
          email,
          tokenHash: sha256Hex(rawToken),
          purpose: "PASSWORD_RESET",
          expiresAt: new Date(Date.now() + 60 * 60 * 1000)
        }
      });
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
      const resetUrl = `${baseUrl}/reset-password?token=${encodeURIComponent(rawToken)}`;
      await sendSystemEmail({
        to: email,
        subject: "Reset your ExlAthena Invoice password",
        text: `Reset your password (valid 60 minutes): ${resetUrl}`,
        html: `<p>Reset your ExlAthena Invoice password (valid 60 minutes):</p><p><a href="${resetUrl}">${resetUrl}</a></p>`
      });
    }
    return NextResponse.json({
      ok: true,
      message: "If an account exists for that email, a password reset link has been sent."
    });
  }

  if (body.action === "confirm") {
    if (!body.token || !body.newPassword || body.newPassword.length < 10) {
      return NextResponse.json(
        { error: "Valid token and password (min 10 chars) required" },
        { status: 400 }
      );
    }
    const record = await prismaSystem.verificationToken.findUnique({
      where: { tokenHash: sha256Hex(body.token) }
    });
    if (
      !record ||
      record.purpose !== "PASSWORD_RESET" ||
      record.usedAt ||
      record.expiresAt.getTime() < Date.now()
    ) {
      return NextResponse.json(
        { error: "Reset token is invalid or has expired" },
        { status: 400 }
      );
    }

    const passwordHash = await hash(body.newPassword);
    await prismaSystem.$transaction([
      prismaSystem.verificationToken.update({
        where: { id: record.id },
        data: { usedAt: new Date() }
      }),
      prismaSystem.user.update({
        where: { email: record.email },
        data: { passwordHash }
      })
    ]);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 });
}

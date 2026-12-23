import { NextRequest, NextResponse } from "next/server";
import { hash } from "@node-rs/argon2";
import { prismaSystem } from "@/lib/db";
import { signUpSchema } from "@/lib/validation";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";
import { generateRandomToken, sha256Hex } from "@/lib/crypto";
import { sendSystemEmail } from "@/lib/email";

export async function POST(req: NextRequest) {
  const ip = getClientIp(req.headers);
  const rl = checkRateLimit(`signup:${ip}`, 10, 15 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many sign-up attempts. Please try again shortly." },
      { status: 429, headers: { "Retry-After": String(rl.retryAfterSec) } }
    );
  }

  try {
    const body = await req.json();
    const parsed = signUpSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid input" },
        { status: 400 }
      );
    }

    const email = parsed.data.email.toLowerCase();
    const existing = await prismaSystem.user.findUnique({ where: { email } });
    if (existing) {
      return NextResponse.json(
        { error: "An account with this email already exists" },
        { status: 409 }
      );
    }

    const passwordHash = await hash(parsed.data.password);
    const user = await prismaSystem.user.create({
      data: {
        email,
        name: parsed.data.name,
        passwordHash
      }
    });

    const rawVerifyToken = generateRandomToken(32);
    await prismaSystem.verificationToken.create({
      data: {
        email,
        tokenHash: sha256Hex(rawVerifyToken),
        purpose: "EMAIL_VERIFY",
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
      }
    });

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const verifyUrl = `${baseUrl}/verify-email?token=${encodeURIComponent(rawVerifyToken)}`;

    await sendSystemEmail({
      to: email,
      subject: "Verify your ExlAthena Invoice email",
      text: `Welcome ${user.name}! Verify your email here: ${verifyUrl}`,
      html: `<p>Welcome <strong>${user.name}</strong>,</p><p>Click below to verify your email address:</p><p><a href="${verifyUrl}">${verifyUrl}</a></p>`
    });

    return NextResponse.json(
      { ok: true, userId: user.id, message: "Account created. Please sign in to set up your company." },
      { status: 201 }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to sign up" },
      { status: 500 }
    );
  }
}

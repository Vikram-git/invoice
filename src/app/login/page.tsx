"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button, Card, Input, Label } from "@/components/ui/primitives";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [needsTotp, setNeedsTotp] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await signIn("credentials", {
        email,
        password,
        totpCode,
        redirect: false
      });

      if (res?.error) {
        if (res.code === "TOTP_REQUIRED") {
          setNeedsTotp(true);
          setError("Enter the 6-digit code from your authenticator app.");
        } else if (res.code === "TOTP_INVALID") {
          setNeedsTotp(true);
          setError("That two-factor code is incorrect or expired. Try the latest code.");
        } else if (res.code === "RATE_LIMITED") {
          setError("Too many sign-in attempts. Please wait 15 minutes and try again.");
        } else {
          setError("Invalid email, password, or two-factor code.");
        }
        return;
      }

      router.push("/dashboard");
      router.refresh();
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-4">
      <Card className="w-full max-w-md p-6 sm:p-8">
        <div className="mb-6">
          <div className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
            ExlAthena Invoice
          </div>
          <h1 className="text-2xl font-bold text-[#0A2540] mt-1">Sign in to workspace</h1>
          <p className="text-xs text-[#5A6B80] mt-1">
            Enter your email and password to manage your company&apos;s GST billing.
          </p>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Label htmlFor="email">Work email</Label>
            <Input
              id="email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="founders@exlathena.com"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <Label htmlFor="password">Password</Label>
              <Link
                href="/reset-password"
                className="text-xs text-[#14B39A] hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <Input
              id="password"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <div>
            <Label htmlFor="totp">
              2FA Authenticator Code {needsTotp ? "(Required)" : "(If enabled)"}
            </Label>
            <Input
              id="totp"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={totpCode}
              onChange={(e) => setTotpCode(e.target.value)}
              placeholder="6-digit TOTP code"
            />
          </div>

          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Signing in..." : "Sign in"}
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-[#5A6B80]">
          New business?{" "}
          <Link href="/signup" className="font-semibold text-[#0A2540] hover:underline">
            Create an account
          </Link>
        </p>
      </Card>
    </main>
  );
}

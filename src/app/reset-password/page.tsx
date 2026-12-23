"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Button, Card, Input, Label } from "@/components/ui/primitives";

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");

  const [email, setEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleRequest(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setMsg("");
    try {
      const res = await fetch("/api/auth/password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request", email })
      });
      const d = (await res.json()) as { message?: string; error?: string };
      if (!res.ok) setError(d.error || "Request failed");
      else setMsg(d.message || "Reset link sent.");
    } finally {
      setLoading(false);
    }
  }

  async function handleConfirm(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError("");
    setMsg("");
    try {
      const res = await fetch("/api/auth/password-reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "confirm", token, newPassword })
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) setError(d.error || "Password reset failed");
      else setMsg("Password updated. You may now sign in.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Card className="w-full max-w-md p-6 sm:p-8">
      <h1 className="text-xl font-bold text-[#0A2540]">
        {token ? "Set a new password" : "Reset your password"}
      </h1>

      {msg && (
        <div className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
          {msg}
        </div>
      )}
      {error && (
        <div className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {token ? (
        <form onSubmit={handleConfirm} className="mt-4 space-y-4">
          <div>
            <Label htmlFor="newPassword">New password (min 10 characters)</Label>
            <Input
              id="newPassword"
              type="password"
              minLength={10}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Saving..." : "Update password"}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleRequest} className="mt-4 space-y-4">
          <div>
            <Label htmlFor="email">Account email</Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Sending..." : "Send reset link"}
          </Button>
        </form>
      )}

      <div className="mt-6 text-center text-xs">
        <Link href="/login" className="text-[#0A2540] font-semibold hover:underline">
          Back to sign in
        </Link>
      </div>
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <main className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-4">
      <Suspense fallback={<div className="text-sm text-[#5A6B80]">Loading...</div>}>
        <ResetPasswordInner />
      </Suspense>
    </main>
  );
}

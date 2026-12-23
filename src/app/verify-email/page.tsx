"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Card } from "@/components/ui/primitives";

function VerifyEmailInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token");
  const [status, setStatus] = useState<"verifying" | "ok" | "error">("verifying");
  const [message, setMessage] = useState("Verifying your email address...");

  useEffect(() => {
    if (!token) {
      setStatus("error");
      setMessage("Verification token missing from URL.");
      return;
    }
    fetch("/api/auth/verify-email", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token })
    })
      .then(async (res) => {
        if (res.ok) {
          setStatus("ok");
          setMessage("Your email address has been verified.");
        } else {
          const d = (await res.json()) as { error?: string };
          setStatus("error");
          setMessage(d.error || "Verification failed.");
        }
      })
      .catch(() => {
        setStatus("error");
        setMessage("Unable to verify email right now.");
      });
  }, [token]);

  return (
    <Card className="w-full max-w-md p-8 text-center">
      <h1 className="text-xl font-bold text-[#0A2540]">Email Verification</h1>
      <p
        className={`mt-3 text-sm ${
          status === "ok"
            ? "text-emerald-700"
            : status === "error"
              ? "text-red-600"
              : "text-[#5A6B80]"
        }`}
      >
        {message}
      </p>
      <div className="mt-6">
        <Link
          href="/dashboard"
          className="inline-block rounded-md bg-[#0A2540] px-4 py-2 text-sm font-medium text-white"
        >
          Continue to workspace
        </Link>
      </div>
    </Card>
  );
}

export default function VerifyEmailPage() {
  return (
    <main className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-4">
      <Suspense fallback={<div className="text-sm text-[#5A6B80]">Loading...</div>}>
        <VerifyEmailInner />
      </Suspense>
    </main>
  );
}

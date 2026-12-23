"use client";

import { use, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button, Card } from "@/components/ui/primitives";

export default function AcceptInvitePage({
  params
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);
  const router = useRouter();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleAccept() {
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ acceptToken: token })
      });
      const d = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(d.error || "Failed to accept invitation");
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
      <Card className="w-full max-w-md p-6 sm:p-8 text-center">
        <div className="text-xs font-bold uppercase tracking-wider text-[#14B39A]">
          Team Invitation
        </div>
        <h1 className="text-xl font-bold text-[#0A2540] mt-1">
          Join Company Workspace
        </h1>
        <p className="text-xs text-[#5A6B80] mt-2">
          Sign in with the invited email address first, then click below to join the workspace.
        </p>

        {error && (
          <div className="mt-4 rounded border border-red-200 bg-red-50 p-2.5 text-xs text-red-700">
            {error}
          </div>
        )}

        <div className="mt-6 flex flex-col gap-2">
          <Button variant="teal" onClick={handleAccept} disabled={loading}>
            {loading ? "Joining..." : "Accept Invitation"}
          </Button>
          <Link href="/login" className="text-xs text-[#5A6B80] hover:underline mt-2">
            Need to sign in or create an account first?
          </Link>
        </div>
      </Card>
    </main>
  );
}

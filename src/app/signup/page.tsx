"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button, Card, Input, Label } from "@/components/ui/primitives";

export default function SignUpPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password })
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setError(data.error || "Sign-up failed");
        return;
      }

      const loginRes = await signIn("credentials", {
        email,
        password,
        redirect: false
      });
      if (!loginRes?.error) {
        router.push("/onboarding");
        router.refresh();
      } else {
        router.push("/login");
      }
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
          <h1 className="text-2xl font-bold text-[#0A2540] mt-1">Create your account</h1>
          <p className="text-xs text-[#5A6B80] mt-1">
            Set up your owner login, then onboard your Indian company profile.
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
            <Label htmlFor="name">Full name</Label>
            <Input
              id="name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Dr. Aurthur Vimalachandran"
            />
          </div>

          <div>
            <Label htmlFor="email">Work email</Label>
            <Input
              id="email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="founder@yourcompany.in"
            />
          </div>

          <div>
            <Label htmlFor="password">
              Password (min 10 chars, upper + lower + number)
            </Label>
            <Input
              id="password"
              type="password"
              required
              minLength={10}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <Button type="submit" variant="teal" className="w-full" disabled={loading}>
            {loading ? "Creating account..." : "Create account & continue"}
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-[#5A6B80]">
          Already registered?{" "}
          <Link href="/login" className="font-semibold text-[#0A2540] hover:underline">
            Sign in
          </Link>
        </p>
      </Card>
    </main>
  );
}

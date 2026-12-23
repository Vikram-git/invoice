import { NextResponse } from "next/server";
import { prismaSystem } from "@/lib/db";

export async function GET() {
  const [states, sacCodes] = await Promise.all([
    prismaSystem.gstState.findMany({ orderBy: { code: "asc" } }),
    prismaSystem.sacCode.findMany({ orderBy: { code: "asc" } })
  ]);
  return NextResponse.json({ states, sacCodes });
}

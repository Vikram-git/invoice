import { NextRequest, NextResponse } from "next/server";
import { ALL_ROLES, requireCompanyContext } from "@/lib/rbac";
import { getPrivateObjectBuffer, verifyInternalDownload } from "@/lib/storage";

export async function GET(req: NextRequest) {
  const { searchParams } = req.nextUrl;
  const companyId = searchParams.get("companyId") || "";
  const key = searchParams.get("key") || "";
  const expires = Number(searchParams.get("expires") || "0");
  const sig = searchParams.get("sig") || "";
  const filename = searchParams.get("filename") || "document";

  if (!key || !companyId) {
    return NextResponse.json({ error: "Missing file parameters" }, { status: 400 });
  }

  // Enforce strict tenant key prefix isolation
  if (!key.startsWith(`companies/${companyId}/`)) {
    return NextResponse.json({ error: "Forbidden storage key scope" }, { status: 403 });
  }

  let authorized = false;
  if (sig && expires > 0 && verifyInternalDownload(companyId, key, expires, sig)) {
    authorized = true;
  } else {
    try {
      const ctx = await requireCompanyContext(ALL_ROLES, companyId);
      if (ctx.companyId === companyId) {
        authorized = true;
      }
    } catch {
      authorized = false;
    }
  }

  if (!authorized) {
    return NextResponse.json(
      { error: "Signed link expired or unauthorized" },
      { status: 403 }
    );
  }

  try {
    const buf = await getPrivateObjectBuffer(key);
    const contentType = key.endsWith(".pdf")
      ? "application/pdf"
      : key.endsWith(".jpg") || key.endsWith(".jpeg")
        ? "image/jpeg"
        : "image/png";

    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `inline; filename="${filename.replace(/[^A-Za-z0-9._-]/g, "_")}"`,
        "Cache-Control": "private, max-age=60"
      }
    });
  } catch {
    return NextResponse.json({ error: "File not found" }, { status: 404 });
  }
}

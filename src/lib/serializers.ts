import { NextResponse } from "next/server";

export function toSerializable<T>(data: T): unknown {
  return JSON.parse(
    JSON.stringify(data, (_, val) => {
      if (typeof val === "bigint") {
        return val.toString();
      }
      if (
        val !== null &&
        typeof val === "object" &&
        "d" in (val as Record<string, unknown>) &&
        "e" in (val as Record<string, unknown>) &&
        "s" in (val as Record<string, unknown>) &&
        typeof (val as { toString?: () => string }).toString === "function"
      ) {
        return (val as { toString: () => string }).toString();
      }
      return val;
    })
  );
}

export function jsonSafe(data: unknown, status = 200): NextResponse {
  return NextResponse.json(toSerializable(data), { status });
}

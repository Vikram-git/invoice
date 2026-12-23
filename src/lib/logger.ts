type LogLevel = "debug" | "info" | "warn" | "error";

const SENSITIVE_KEY_PATTERNS = [
  /password/i,
  /secret/i,
  /token/i,
  /cookie/i,
  /authorization/i,
  /accountnumber/i,
  /bankaccount/i,
  /banksnapshot/i,
  /ifsc/i,
  /totp/i,
  /signature/i
];

function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEY_PATTERNS.some((re) => re.test(key))) {
    return "[REDACTED]";
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message),
      stack: process.env.NODE_ENV === "development" ? value.stack : undefined
    };
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactValue("", item));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = redactValue(k, v);
    }
    return out;
  }
  if (typeof value === "string") {
    return redactString(value);
  }
  return value;
}

function redactString(input: string): string {
  // Mask standalone 9-18 digit numbers that could be bank account numbers
  return input.replace(/\b\d{9,18}\b/g, "[REDACTED_DIGITS]");
}

function writeLog(level: LogLevel, msg: string, meta?: Record<string, unknown>) {
  if (process.env.NODE_ENV === "test" && level !== "error") {
    return;
  }
  const payload = {
    ts: new Date().toISOString(),
    level,
    msg: redactString(msg),
    ...(meta ? (redactValue("root", meta) as Record<string, unknown>) : {})
  };
  const line = JSON.stringify(payload);
  if (level === "error" || level === "warn") {
    process.stderr.write(line + "\n");
  } else {
    process.stdout.write(line + "\n");
  }
}

export const logger = {
  debug: (msg: string, meta?: Record<string, unknown>) => writeLog("debug", msg, meta),
  info: (msg: string, meta?: Record<string, unknown>) => writeLog("info", msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => writeLog("warn", msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => writeLog("error", msg, meta)
};

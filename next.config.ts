import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  // File tracing misses the require.mjs files of these packages (loaded via package
  // "exports" from exceljs' dependency tree); without them every route importing exceljs crashes.
  // Never bundle local runtime data (embedded Postgres, MinIO, mail outbox, uploaded files) into the build.
  outputFileTracingExcludes: {
    "/**": ["./.data/**", "./storage-local/**", "./.git/**", "./tests/**", "./reference/**"]
  },
  outputFileTracingIncludes: {
    "/**": [
      "./node_modules/.pnpm/generator-function@*/node_modules/generator-function/**",
      "./node_modules/.pnpm/async-function@*/node_modules/async-function/**"
    ]
  },
  serverExternalPackages: [
    "@node-rs/argon2",
    "playwright",
    "exceljs",
    "@napi-rs/canvas"
  ],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()"
          },
          ...(process.env.NODE_ENV === "production" &&
          (process.env.AUTH_URL || "").startsWith("https://")
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=63072000; includeSubDomains"
                }
              ]
            : [])
        ]
      }
    ];
  }
};

export default nextConfig;

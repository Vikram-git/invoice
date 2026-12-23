/**
 * Public demo credentials. These are intentionally not secret: the demo account is meant to be
 * entered with one click from the login page. Never reuse them for a real workspace.
 * Set NEXT_PUBLIC_DEMO_LOGIN="false" to hide the demo button (e.g. on a real production tenant).
 */
export const DEMO_EMAIL = "showcase@apexlabs.in";
export const DEMO_PASSWORD = "Showcase@2026!";
export const DEMO_LOGIN_ENABLED = process.env.NEXT_PUBLIC_DEMO_LOGIN !== "false";

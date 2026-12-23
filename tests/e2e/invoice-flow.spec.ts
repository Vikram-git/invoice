import { expect, test } from "@playwright/test";

test.describe("ExlAthena Invoice Multi-Tenant E2E Flow", () => {
  test("logs into showcase workspace, previews acceptance invoice, toggles Original/Duplicate copy, and verifies live layout", async ({
    page
  }) => {
    await page.goto("/login");
    await expect(page.getByText("Sign in to workspace")).toBeVisible();

    await page.getByLabel("Work email").fill("showcase@apexlabs.in");
    await page.getByLabel("Password").fill("Showcase@2026!");
    await page.getByRole("button", { name: "Sign in" }).click();

    await page.waitForURL("**/dashboard");
    await expect(page.getByText("ExlAthena Demo Workspace Pvt Ltd")).toBeVisible();

    // Navigate to New Invoice Studio and check live paper preview
    await page.goto("/invoices/new");
    await expect(page.getByText("TAX INVOICE")).toBeVisible();
    await expect(page.getByText("ORIGINAL FOR RECIPIENT")).toBeVisible();

    // Switch preview to DUPLICATE FOR SUPPLIER
    await page
      .getByLabel("Invoice copy label")
      .selectOption("DUPLICATE FOR SUPPLIER");
    await expect(page.getByText("DUPLICATE FOR SUPPLIER")).toBeVisible();
  });
});

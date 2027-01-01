import { expect, test } from "@playwright/test";

test.describe("KARO mobile", () => {
  test("phone layout uses bottom navigation, a drawer, and keeps key pages usable", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (error) => pageErrors.push(error.message));

    const login = await page.request.post("/api/auth/demo");
    expect(login.ok()).toBeTruthy();
    await page.goto("/dashboard");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();

    // Bottom navigation is visible on a phone; the desktop sidebar is hidden.
    const bottomNav = page.locator('nav[aria-label="Primary navigation"]');
    await expect(bottomNav).toBeVisible();
    await expect(bottomNav.getByRole("link", { name: "Home" })).toBeVisible();
    await expect(page.locator('nav[aria-label="Primary navigation"] >> xpath=ancestor::aside')).toHaveCount(0);

    // No horizontal page overflow on the dashboard.
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // Navigate through the bottom bar.
    await bottomNav.getByRole("link", { name: "Apps" }).click();
    await page.waitForURL("**/applications");
    await expect(page.getByRole("heading", { level: 1, name: "Applications" })).toBeVisible();
    const overflowApps = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowApps).toBeLessThanOrEqual(1);

    // Open the "More" drawer and reach Settings.
    await bottomNav.getByRole("button", { name: /More/i }).click();
    const drawer = page.locator('div[role="dialog"][aria-label="Navigation menu"]');
    await expect(drawer).toBeVisible();
    await drawer.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL("**/settings");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();

    await page.goto("/calendar");
    await expect(page.getByRole("heading", { level: 1, name: "Calendar" })).toBeVisible();
    const overflowCal = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflowCal).toBeLessThanOrEqual(1);

    expect(pageErrors).toEqual([]);
  });
});

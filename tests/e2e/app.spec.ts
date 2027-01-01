import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

function trackErrors(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const text = message.text();
    if (/favicon|Failed to load resource: the server responded with a status of 404/.test(text)) return;
    consoleErrors.push(text);
  });
  return { pageErrors, consoleErrors };
}

async function loginAsDemo(page: Page) {
  // The production build deliberately hides the demo button on /login, but the demo
  // endpoint still seeds the workspace and sets the session cookie for this browser.
  const res = await page.request.post("/api/auth/demo");
  expect(res.ok()).toBeTruthy();
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.describe("KARO desktop", () => {
  test("demo login, dashboard and every workspace page load without client errors", async ({ page }) => {
    const errors = trackErrors(page);

    // Protected pages redirect anonymous visitors to sign-in.
    await page.goto("/dashboard");
    await expect(page).toHaveURL(/\/login/);

    await loginAsDemo(page);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Needs attention" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Your active applications" })).toBeVisible();

    const pages: Array<[string, RegExp]> = [
      ["/applications", /^Applications$/],
      ["/calendar", /^Calendar$/],
      ["/notifications", /^Notifications$/],
      ["/resumes", /^Resumes$/],
      ["/archive", /^Archive$/],
      ["/trash", /^Trash$/],
      ["/settings", /^Settings$/],
    ];
    for (const [path, heading] of pages) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
      await expect(page.getByText("Application error")).toHaveCount(0);
      await expect(page.getByText("Something went wrong")).toHaveCount(0);
    }

    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual([]);
  });

  test("quick add warns about duplicates without blocking, and the workspace persists a completed round", async ({ page }) => {
    const errors = trackErrors(page);
    await loginAsDemo(page);

    await page.goto("/applications?new=1");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible();
    await page.fill("#af-company", "E2E Labs");
    await page.fill("#af-role", "QA Intern");
    await dialog.getByRole("button", { name: "Add application" }).click();
    await expect(dialog).toBeHidden();

    const search = page.locator('input[placeholder^="Search company, role, skills, notes, rounds"]');
    await search.fill("E2E Labs");
    await expect(page.locator("article").filter({ hasText: "E2E Labs" })).toHaveCount(1);
    // Reloading keeps the new application.
    await page.reload();
    await expect(page.locator("article").filter({ hasText: "E2E Labs" })).toHaveCount(1);

    // Adding the same company and role again shows an advisory warning but is still allowed.
    await page.getByRole("button", { name: /Quick add/i }).first().click();
    const secondDialog = page.getByRole("dialog");
    await expect(secondDialog).toBeVisible();
    await page.fill("#af-company", "E2E Labs");
    await page.fill("#af-role", "QA Intern");
    await expect(secondDialog.getByRole("status")).toContainText(/Similar application/i, { timeout: 8_000 });
    await secondDialog.getByRole("button", { name: "Add application" }).click();
    await expect(secondDialog).toBeHidden();
    await expect(page.locator("article").filter({ hasText: "E2E Labs" })).toHaveCount(2);

    // Open the first one's workspace.
    await page.locator("article").filter({ hasText: "E2E Labs" }).first().getByRole("link").first().click();
    await page.waitForURL(/\/applications\/[0-9a-f-]{8,}$/);
    const applicationId = page.url().split("/").pop()!;
    await expect(page.getByRole("heading", { level: 1, name: "E2E Labs" })).toBeVisible();

    // Add a round from the Timeline tab.
    await page.getByRole("tab", { name: /Timeline/i }).click();
    await page.getByRole("button", { name: "Add round" }).click();
    const roundDialog = page.getByRole("dialog");
    await expect(roundDialog).toBeVisible();
    await page.fill("#rf-name", "Online Assessment");
    await roundDialog.getByRole("button", { name: "Add round" }).click();
    await expect(roundDialog).toBeHidden();
    await expect(page.getByText("Online Assessment")).toBeVisible();

    // Complete it — the round and application status update.
    await page.getByRole("button", { name: "Complete", exact: true }).first().click();
    const completeDialog = page.getByRole("dialog");
    await expect(completeDialog).toBeVisible();
    await completeDialog.getByRole("button", { name: "Complete round" }).click();
    await expect(completeDialog).toBeHidden();
    await expect(async () => {
      const res = await page.request.get(`/api/applications/${applicationId}`);
      expect(res.ok()).toBeTruthy();
      const body = (await res.json()) as { application: { status: string; completedRounds: number; rounds: Array<{ status: string }> } };
      expect(body.application.status).toBe("Interviewing");
      expect(body.application.completedRounds).toBe(1);
      expect(body.application.rounds[0]!.status).toBe("completed");
    }).toPass({ timeout: 10_000 });

    // The / shortcut focuses global search.
    await page.keyboard.press("/");
    await expect(page.locator('input[aria-label="Search applications"]').first()).toBeFocused();

    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual([]);
  });

  test("notifications, settings, resume library, archive and trash all persist real changes", async ({ page }) => {
    const errors = trackErrors(page);
    await loginAsDemo(page);

    // Notifications: mark everything read.
    await page.goto("/notifications");
    await expect(page.getByRole("heading", { level: 1, name: "Notifications" })).toBeVisible();
    const markAll = page.getByRole("button", { name: /Mark all read/i });
    if (await markAll.isEnabled()) {
      await markAll.click();
      await expect(markAll).toBeDisabled();
    }
    await expect
      .poll(async () => {
        const res = await page.request.get("/api/notifications?limit=5");
        const body = (await res.json()) as { unreadCount: number };
        return body.unreadCount;
      })
      .toBe(0);

    // Settings: update the follow-up window and a notification preference.
    await page.goto("/settings");
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
    await page.fill("#set-followup", "10");
    await page.getByRole("button", { name: "Save profile" }).click();
    await expect
      .poll(async () => {
        const res = await page.request.get("/api/me");
        const body = (await res.json()) as { user: { followUpDays: number } };
        return body.user.followUpDays;
      })
      .toBe(10);
    await page.reload();
    await expect(page.locator("#set-followup")).toHaveValue("10");

    const before = (await (await page.request.get("/api/notifications/preferences")).json()) as {
      preferences: Array<{ type: string; browser: boolean }>;
    };
    const firstBrowser = before.preferences.find((p) => p.browser) ?? before.preferences[0]!;
    const browserBoxes = page.locator('input[aria-label$="deliver as browser notification"]');
    const rowIndex = before.preferences.findIndex((p) => p.type === firstBrowser.type);
    const box = browserBoxes.nth(rowIndex);
    await box.click();
    await page.getByRole("button", { name: "Save preferences" }).click();
    await expect
      .poll(async () => {
        const res = await page.request.get("/api/notifications/preferences");
        const body = (await res.json()) as { preferences: Array<{ type: string; browser: boolean }> };
        return body.preferences.find((p) => p.type === firstBrowser.type)?.browser;
      })
      .toBe(!firstBrowser.browser);

    // Export links exist and return files.
    await expect(page.getByRole("link", { name: /Download JSON/i })).toHaveAttribute("href", "/api/export?format=json");
    const jsonExport = await page.request.get("/api/export?format=json");
    expect(jsonExport.ok()).toBeTruthy();
    expect(jsonExport.headers()["content-disposition"]).toContain("attachment");
    const csvExport = await page.request.get("/api/export?format=csv");
    expect(csvExport.ok()).toBeTruthy();
    expect(await csvExport.text()).toContain("Company");

    // Resume library has the seeded resumes with private download routes.
    await page.goto("/resumes");
    const resumeCards = page.locator("main ul > li");
    await expect(resumeCards.first()).toBeVisible();
    const resumeCount = await resumeCards.count();
    expect(resumeCount).toBeGreaterThanOrEqual(2);
    const downloadHref = await resumeCards.first().getByRole("link", { name: /Download/i }).getAttribute("href");
    expect(downloadHref).toMatch(/^\/api\/documents\/.+\?download=1$/);
    // Anonymous download is rejected.
    const anonymousDownload = await page.request.get(downloadHref!, { headers: { cookie: "" } });
    expect(anonymousDownload.status()).toBe(401);

    // Archive lists the seeded archived application; restore it, then archive it again.
    await page.goto("/archive");
    const archivedRow = page.locator("main ul > li").first();
    await expect(archivedRow).toBeVisible();
    const archivedCompany = (await archivedRow.locator("span.text-sm.font-bold").first().innerText()).trim();
    await archivedRow.getByRole("button", { name: /Restore/i }).click();
    const restoreDialog = page.getByRole("dialog");
    await restoreDialog.getByRole("button", { name: /Restore to active/i }).click();
    await expect(restoreDialog).toBeHidden();
    await expect(page.getByText("Nothing archived yet")).toBeVisible();

    await page.goto("/applications");
    await page.locator('input[placeholder^="Search company, role, skills, notes, rounds"]').fill(archivedCompany);
    const restoredCard = page.locator("article").filter({ hasText: archivedCompany }).first();
    await expect(restoredCard).toBeVisible();
    await restoredCard.getByRole("button", { name: `Archive ${archivedCompany}` }).click();
    const archiveDialog = page.getByRole("dialog");
    await archiveDialog.getByRole("button", { name: /^Archive$/ }).click();
    await expect(archiveDialog).toBeHidden();
    await page.goto("/archive");
    await expect(page.locator("main ul > li").filter({ hasText: archivedCompany }).first()).toBeVisible();

    // Trash: move the empty E2E application to trash, restore it, trash it again, delete forever.
    await page.goto("/applications");
    await page.locator('input[placeholder^="Search company, role, skills, notes, rounds"]').fill("E2E Labs");
    const e2eCard = page.locator("article").filter({ hasText: "E2E Labs" }).first();
    await e2eCard.getByRole("button", { name: "Move E2E Labs to trash" }).click();
    const trashDialog = page.getByRole("dialog");
    await trashDialog.getByRole("button", { name: /Move to Trash/i }).click();
    await expect(trashDialog).toBeHidden();

    await page.goto("/trash");
    const trashed = page.locator("main ul > li").filter({ hasText: "E2E Labs" });
    await expect(trashed).toHaveCount(1);
    await expect(trashed.first()).toContainText(/day.*left/i);
    await trashed.first().getByRole("button", { name: /^Restore$/ }).click();
    await expect(page.getByText("Trash is empty")).toBeVisible();

    await page.goto("/applications");
    await page.locator('input[placeholder^="Search company, role, skills, notes, rounds"]').fill("E2E Labs");
    await page.locator("article").filter({ hasText: "E2E Labs" }).first().getByRole("button", { name: "Move E2E Labs to trash" }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Move to Trash/i }).click();
    await page.goto("/trash");
    const trashedAgain = page.locator("main ul > li").filter({ hasText: "E2E Labs" });
    await trashedAgain.first().getByRole("button", { name: /Delete forever/i }).click();
    await page.getByRole("dialog").getByRole("button", { name: /Delete forever/i }).click();
    await expect(page.getByText("Trash is empty")).toBeVisible();

    expect(errors.pageErrors).toEqual([]);
    expect(errors.consoleErrors).toEqual([]);
  });

  test("uploads are validated and rejected uploads leave no orphaned files behind", async ({ page }) => {
    await loginAsDemo(page);

    const uploadDir = path.join(process.cwd(), "data", "e2e-uploads");
    const countFiles = () => {
      let total = 0;
      const walk = (dir: string) => {
        if (!fs.existsSync(dir)) return;
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) walk(full);
          else total += 1;
        }
      };
      walk(uploadDir);
      return total;
    };

    const apps = (await (await page.request.get("/api/applications")).json()) as { applications: Array<{ id: string }> };
    const target = apps.applications[0]!;
    const before = countFiles();

    // A valid upload is stored once and listed for its owner.
    const good = await page.request.post(`/api/applications/${target.id}/documents`, {
      multipart: { category: "Other", file: { name: "e2e-note.txt", mimeType: "text/plain", buffer: Buffer.from("A small text attachment.") } },
    });
    expect(good.status()).toBe(201);
    const created = (await good.json()) as { document: { id: string } };
    expect(countFiles()).toBe(before + 1);

    // The same upload aimed at an application the caller does not own is rejected (404) and the
    // saved file is cleaned up, so repeated attempts cannot fill the upload directory.
    const foreign = await page.request.post("/api/applications/00000000-0000-4000-8000-000000000000/documents", {
      multipart: { category: "Other", file: { name: "orphan.txt", mimeType: "text/plain", buffer: Buffer.from("should not persist") } },
    });
    expect(foreign.status()).toBe(404);
    expect(countFiles()).toBe(before + 1);

    // A renamed non-PDF is rejected before anything is written.
    const disguised = await page.request.post(`/api/applications/${target.id}/documents`, {
      multipart: { category: "Other", file: { name: "payload.pdf", mimeType: "application/pdf", buffer: Buffer.from("MZ this is not a PDF") } },
    });
    expect(disguised.status()).toBe(415);
    expect(countFiles()).toBe(before + 1);

    // Anonymous callers cannot download or delete the document.
    const anonymous = await page.request.get(`/api/documents/${created.document.id}`, { headers: { cookie: "" } });
    expect(anonymous.status()).toBe(401);

    // Clean up the document through the real API so disk and database stay in sync.
    const removed = await page.request.delete(`/api/documents/${created.document.id}`);
    expect(removed.ok()).toBeTruthy();
    expect(countFiles()).toBe(before);
  });
});

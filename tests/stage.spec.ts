import { expect, test, type Page } from "@playwright/test";

async function skipVoiceDownload(page: Page) {
  await page.addInitScript(`(() => {
    const file = { size: 241357257 };
    const root = { getFileHandle: async () => ({ getFile: async () => file }) };
    const storage = navigator.storage || {};
    storage.getDirectory = async () => root;
    Object.defineProperty(navigator, "storage", { configurable: true, value: storage });
  })()`);
}

test("stage shows the guide and answers from campus notes", async ({ page }) => {
  await skipVoiceDownload(page);
  await page.goto("/en");
  await expect(page.getByTestId("live2d-stage").locator("canvas")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("mic")).toBeVisible();
  await page.getByTestId("keyboard-mode").click();
  await page.getByTestId("composer").fill("Where is the Music Library?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByTestId("caption")).toContainText("Run Run Shaw", { timeout: 20_000 });
});

test("settings keeps appearance only", async ({ page }) => {
  await page.goto("/en/settings");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByText("Chat model")).toHaveCount(0);
});

test("admin stays behind sign-in", async ({ page }) => {
  await page.goto("/en/admin");
  await expect(page.getByTestId("admin-email")).toBeVisible();
  await expect(page.getByRole("button", { name: "Ingest" })).toHaveCount(0);
});

test("mobile keeps the microphone reachable", async ({ page }) => {
  await skipVoiceDownload(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/en");
  await expect(page.getByTestId("mic")).toBeVisible();
  await expect(page.getByTestId("live2d-stage").locator("canvas")).toBeVisible();
});

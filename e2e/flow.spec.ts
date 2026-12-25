import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import sharp from "sharp";

/**
 * Sign-up -> connection -> AI post -> publish, on desktop and phone, with
 * Meta and OpenAI mocked inside the app and worker processes.
 */

const PASSWORD = "e2e-password-123";

function latestVerifyLink(email: string): string {
  const dir = path.join(process.cwd(), ".dev-mail");
  const files = readdirSync(dir)
    .map((f) => path.join(dir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const f of files) {
    const html = readFileSync(f, "utf8");
    if (!html.includes(`to: ${email}`)) continue;
    const m = /href="(http:\/\/localhost:3100\/verify-email\?token=[A-Za-z0-9_-]+)"/.exec(html);
    if (m) return m[1]!;
  }
  throw new Error(`No verification email for ${email}`);
}

async function expectNoSeriousA11yIssues(page: Page) {
  // The dev server may reload a page right after its first compile: wait, and retry once if it does.
  const analyze = async () => {
    await page.waitForLoadState("networkidle");
    return new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  };
  const results = await analyze().catch(async (err: unknown) => {
    if (!String(err).includes("Execution context was destroyed")) throw err;
    return analyze();
  });
  const serious = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

test("sign up, connect Meta, create an AI post and publish it", async ({ page }, info) => {
  const email = `e2e-${info.project.name}-${Date.now()}@example.test`;

  // Sign up and verify.
  await page.goto("/signup");
  await expectNoSeriousA11yIssues(page);
  await page.getByLabel("Your name").fill("Asha Tester");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Check your email")).toBeVisible();
  await page.goto(latestVerifyLink(email));
  await page.getByRole("button", { name: "Verify my email" }).click();
  await expect(page.getByText("Your email is verified")).toBeVisible();

  // Sign in.
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL("**/app");
  await expect(page.getByRole("heading", { name: /Welcome, Asha/ })).toBeVisible();
  await expectNoSeriousA11yIssues(page);

  // Connection wizard against the mocked Graph API.
  await page.goto("/app/connections");
  await page.getByRole("button", { name: "Start setup" }).click();
  for (const label of [/Admin access to a Meta Business portfolio/, /A Facebook Page in that Business portfolio/, /An Instagram professional/]) await page.getByLabel(label).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "I have created the app" }).click();
  await page.getByRole("button", { name: "Save and continue" }).click();
  await page.getByLabel("App ID").fill("1234567890123");
  await page.getByLabel("App Secret").fill("0123456789abcdef0123456789abcdef");
  await page.getByLabel("System User token").fill(`EAA${"T".repeat(60)}`);
  await page.getByRole("button", { name: "Save and validate" }).click();
  await expect(page.getByRole("heading", { name: "Select accounts" })).toBeVisible();
  await page.getByRole("checkbox", { name: /Second Page/ }).uncheck();
  await page.getByRole("button", { name: "Save selection" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Run capability test" }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();

  // Upload an image.
  await page.goto("/app/media");
  const png = await sharp({ create: { width: 1080, height: 1080, channels: 3, background: "#d97706" } }).png().toBuffer();
  await page.locator("#media-upload").setInputFiles({ name: "chai.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("button", { name: "Delete: chai.png" })).toBeVisible();

  // AI studio -> composer.
  await page.goto("/app/studio");
  await page.getByLabel("Topic").fill("Winter masala chai");
  await page.getByRole("button", { name: "Generate" }).click();
  await expect(page.getByRole("tab", { name: "Variant 1" })).toBeVisible();
  await page.getByRole("button", { name: "Open in composer" }).click();
  await page.waitForURL(/\/app\/compose\?post=/);

  await page.getByRole("button", { name: "Add from library" }).click();
  await page.getByRole("button", { name: "Select: chai.png" }).click();
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Publish now", pressed: false }).click();
  await page.getByRole("button", { name: "Publish now" }).last().click();
  await page.waitForURL(/\/app\/posts\//);

  // The worker publishes to both accounts (mocked Meta).
  await expect(async () => {
    await page.reload();
    await expect(page.getByText("Published", { exact: true }).first()).toBeVisible({ timeout: 2_000 });
    await expect(page.getByText("Publishing", { exact: true })).toHaveCount(0);
  }).toPass({ timeout: 120_000, intervals: [3_000] });
  await expect(page.getByRole("link", { name: "View post" }).first()).toBeVisible();
  await expect(page.getByText("Failed", { exact: true })).toHaveCount(0);

  // Disconnect, so the next run can connect the same fake accounts.
  await page.goto("/app/connections");
  await page.getByRole("button", { name: "Disconnect" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByRole("button", { name: "Start setup" })).toBeVisible();
});

test("protected pages redirect and admin pages are refused", async ({ page }) => {
  await page.goto("/app/settings");
  await page.waitForURL(/\/login\?next=/);
  const res = await page.request.get("/admin");
  expect(res.url()).toContain("/login");
});

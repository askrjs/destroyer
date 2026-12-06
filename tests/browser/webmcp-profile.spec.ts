import { webMcpBrowser } from "@askrjs/askr/testing";
import { chromium, type Page, type Response } from "@playwright/test";
import { expect, test } from "./fixture";

test.use({ launchOptions: { args: ["--enable-features=WebMCP,WebMCPTesting"] } });

async function createOperator(page: Page, email: string): Promise<void> {
  await page.goto("/signup");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill("correct horse battery staple");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/logs$/);
}

function profilePost(response: Response): boolean {
  return response.request().method() === "POST" && new URL(response.url()).pathname === "/settings";
}

async function savedProfile(page: Page) {
  const response = await page.request.get("/api/settings");
  expect(response.ok()).toBe(true);
  const { displayName, profileVisibility } = (await response.json()) as {
    displayName: string;
    profileVisibility: string;
  };
  return { displayName, profileVisibility };
}

test.describe("Profile Settings with native WebMCP", () => {
  test("should discover profile tools only on the signed-in Profile Settings page and save after review", async ({
    page,
    principalEmail,
  }) => {
    const agent = webMcpBrowser(page);
    await page.goto("/settings");
    await expect(page).toHaveURL(/\/login\?/);
    expect(await agent.list()).toEqual([]);

    await createOperator(page, `read-${principalEmail}`);
    await page.goto("/settings");
    const toolNames = async () => (await agent.list()).map(({ name }) => name).sort();
    await expect.poll(toolNames).toEqual(["edit_profile", "read_profile_settings"]);
    const inspection = await agent.inspectForm('form[toolname="edit_profile"]');
    expect(inspection).toMatchObject({
      status: "discovered",
      parameters: ["displayName", "profileVisibility"],
      fields: expect.arrayContaining([
        { name: "version", control: "hidden", status: "hidden" },
        { name: "profileVisibility", control: "select-one", status: "exposed" },
      ]),
    });
    const form = (await agent.list()).find(({ name }) => name === "edit_profile");
    expect(Object.keys(form?.inputSchema?.properties ?? {}).sort()).toEqual([
      "displayName",
      "profileVisibility",
    ]);
    expect(form?.inputSchema?.properties?.profileVisibility).toMatchObject({
      enum: expect.arrayContaining(["workspace", "private"]),
    });
    await expect(agent.invoke("read_profile_settings", {})).resolves.toEqual(
      await savedProfile(page),
    );

    let posts = 0;
    page.on("response", (response) => {
      if (profilePost(response)) posts += 1;
    });
    const before = await savedProfile(page);
    const invocation = agent.invoke("edit_profile", {
      displayName: "Reviewed WebMCP name",
      profileVisibility: "private",
    });
    void invocation.catch(() => {});
    await expect(page.getByLabel("Display name")).toHaveValue("Reviewed WebMCP name");
    await expect(page.getByLabel("Profile visibility")).toHaveValue("private");
    expect(posts).toBe(0);
    expect(await savedProfile(page)).toEqual(before);

    const response = page.waitForResponse(profilePost);
    await page.getByRole("button", { name: "Save profile" }).click();
    expect((await response).status()).toBe(200);
    await expect(invocation).resolves.toEqual({ kind: "updated" });
    await expect
      .poll(() => agent.invoke("read_profile_settings", {}))
      .toEqual({
        displayName: "Reviewed WebMCP name",
        profileVisibility: "private",
      });
    expect(posts).toBe(1);

    const profileMenu = page.getByRole("button", { name: "Open profile menu" });
    await profileMenu.press("ArrowDown");
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(profileMenu).toHaveAttribute("aria-controls", (await menu.getAttribute("id"))!);
    await menu.getByRole("menuitem", { name: "Profile", exact: true }).press("Escape");
    await expect(menu).toBeHidden();
    await expect(profileMenu).toBeFocused();

    await page.getByRole("link", { name: "Preferences", exact: true }).click();
    await expect(page).toHaveURL(/\/settings\/preferences$/);
    await expect.poll(toolNames).toEqual([]);
  });

  test("should return a recoverable server validation error on mobile and save the corrected profile", async ({
    page,
    principalEmail,
  }) => {
    const agent = webMcpBrowser(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await createOperator(page, `fix-${principalEmail}`);
    await page.goto("/settings");
    await expect
      .poll(async () => (await agent.list()).map(({ name }) => name))
      .toContain("edit_profile");

    const originalName = (await savedProfile(page)).displayName;
    const invalid = agent.invoke("edit_profile", { displayName: "x" });
    void invalid.catch(() => {});
    await expect(page.getByLabel("Display name")).toHaveValue("x");
    const invalidPost = page.waitForResponse(profilePost);
    await page.getByRole("button", { name: "Save profile" }).press("Enter");
    expect((await invalidPost).status()).toBe(422);
    await expect(page.getByText(/at least 2/i)).toBeVisible();
    await expect(page.getByLabel("Display name")).toHaveAccessibleDescription(/at least 2/i);
    await expect(invalid).resolves.toEqual({
      kind: "invalid",
      fieldErrors: { displayName: expect.stringMatching(/at least 2/i) },
    });
    expect((await savedProfile(page)).displayName).toBe(originalName);

    const retry = agent.invoke("edit_profile", { displayName: "Corrected on mobile" });
    void retry.catch(() => {});
    await expect(page.getByLabel("Display name")).toHaveValue("Corrected on mobile");
    await page.getByRole("button", { name: "Save profile" }).press("Enter");
    await expect(retry).resolves.toEqual({ kind: "updated" });
    expect((await savedProfile(page)).displayName).toBe("Corrected on mobile");
  });
});

test("should save the existing profile form with JavaScript and WebMCP disabled", async ({
  page,
  baseURL,
  principalEmail,
}) => {
  await createOperator(page, principalEmail);
  const ordinaryBrowser = await chromium.launch({
    args: ["--disable-features=WebMCP,WebMCPTesting"],
  });
  try {
    const native = await ordinaryBrowser.newPage({
      baseURL,
      javaScriptEnabled: false,
      storageState: await page.context().storageState(),
    });
    await native.goto("/settings");
    expect(await native.evaluate(() => "modelContext" in document)).toBe(false);
    await expect(
      webMcpBrowser(native).inspectForm('form[toolname="edit_profile"]'),
    ).resolves.toMatchObject({ status: "unsupported", parameters: [] });
    const name = native.getByLabel("Display name");
    const visibility = native.getByLabel("Profile visibility");
    const save = native.getByRole("button", { name: "Save profile" });
    await name.fill("x");
    await visibility.selectOption("private");
    const invalid = native.waitForResponse(profilePost);
    await save.click();
    expect((await invalid).status()).toBe(422);
    await expect(native.getByText(/at least 2/i)).toBeVisible();
    await expect(name).toHaveAccessibleDescription(/at least 2/i);
    await expect(visibility).toHaveValue("private");

    await name.fill("Saved without JavaScript");
    const response = native.waitForResponse(profilePost);
    await save.click();
    expect((await response).status()).toBe(303);
    await expect(name).toHaveValue("Saved without JavaScript");
    expect(await savedProfile(native)).toEqual({
      displayName: "Saved without JavaScript",
      profileVisibility: "private",
    });
  } finally {
    await ordinaryBrowser.close();
  }
});

import { test, expect } from "@playwright/test";

test.describe("Navigation System", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
  });

  test("should load projects and sessions from fixtures", async ({ page }) => {
    // Wait for and verify the test project is visible
    const projectsList = page.locator(".sidebar-projects .sidebar-item");
    await expect(projectsList.first()).toBeVisible({ timeout: 10000 });

    // Click the test project
    const testProject = projectsList.first();
    await testProject.click();

    // Verify sessions load
    const sessionsList = page.locator(".sidebar-sessions .sidebar-item");
    await expect(sessionsList.first()).toBeVisible({ timeout: 10000 });

    // We should see our test sessions
    await expect(page.locator("text=Test Session with Subagent")).toBeVisible();
    await expect(page.locator("text=Minimal Test Session")).toBeVisible();
  });

  test("should display session messages and parts", async ({ page }) => {
    // Select project and session
    await page.locator(".sidebar-projects .sidebar-item").first().click();
    await page.locator("text=Test Session with Subagent").click();

    // Wait for messages to load
    const messagesContainer = page.locator(".messages-container");
    await expect(messagesContainer).toBeVisible({ timeout: 10000 });

    // Verify the user prompt text appears
    await expect(
      page.locator("text=Fix the login bug in the authentication module. Check the error handling"),
    ).toBeVisible();
  });

  test("should show tool calls in messages", async ({ page }) => {
    await page.locator(".sidebar-projects .sidebar-item").first().click();
    await page.locator("text=Test Session with Subagent").click();

    // Wait for the bash tool to be visible
    await expect(
      page.locator('[data-tool="bash"], .tool-bash').first(),
    ).toBeVisible({ timeout: 10000 });
  });

  test("should navigate to subagent session via Jump to session", async ({
    page,
  }) => {
    await page.locator(".sidebar-projects .sidebar-item").first().click();
    await page.locator("text=Test Session with Subagent").click();

    // Look for the Task tool which should have a "Jump to session" link
    const jumpLink = page.locator('button:has-text("Jump to session")').first();

    // If visible, test the navigation
    if (await jumpLink.isVisible({ timeout: 5000 }).catch(() => false)) {
      await jumpLink.click();

      // Should now show the subagent session with back to parent button
      await expect(page.locator(".back-to-parent")).toBeVisible();

      // Click back to parent
      await page.locator(".back-to-parent").click();

      // Should be back in parent session
      await expect(
        page.locator("text=Test Session with Subagent"),
      ).toBeVisible();
    }
  });

  test("should scroll to top when jumping to subagent session and scroll back to jump button on return", async ({
    page,
  }) => {
    await page.goto("/");
    await page.locator(".sidebar-projects .sidebar-item").first().click();
    await page.locator("text=Test Session with Subagent").click();

    // Wait for messages to load
    const messagesContainer = page.locator(".messages-container");
    await expect(messagesContainer).toBeVisible({ timeout: 10000 });

    // Wait for parent session content to fully render
    await page.waitForTimeout(500);

    // Find the Jump to session button
    const jumpButton = page.locator('button:has-text("Jump to session")').first();
    await expect(jumpButton).toBeVisible({ timeout: 5000 });

    // Get the task tool part element that contains the jump button
    const taskToolPart = jumpButton.locator("xpath=ancestor::*[starts-with(@id, 'part-')]").first();
    const partId = await taskToolPart.getAttribute("id");
    expect(partId).toBeTruthy();

    // Scroll down so the jump button is not at the top (simulating a longer page)
    await messagesContainer.evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    
    // Capture initial scroll position
    const initialScrollTop = await messagesContainer.evaluate((el) => el.scrollTop);
    expect(initialScrollTop).toBeGreaterThan(0);

    // Click the Jump to session button
    await jumpButton.click();

    // Should now show the subagent session
    await expect(page.locator(".back-to-parent")).toBeVisible({ timeout: 5000 });

    // Wait for the subagent session content to load
    await expect(page.locator(".message-group").first()).toBeVisible({ timeout: 5000 });
    
    // Verify we navigated to the subagent session (different session ID in URL)
    await expect(page).toHaveURL(/session=ses_test_subagent_session/, { timeout: 2000 });
    
    // Wait for scroll animation and verify scroll is near the top
    await expect(async () => {
      const scrollTop = await messagesContainer.evaluate((el) => el.scrollTop);
      expect(scrollTop).toBeLessThanOrEqual(50);
    }).toPass({ timeout: 3000 });

    // Click back to parent
    await page.locator(".back-to-parent").click();

    // Wait for parent session to load
    await expect(page).toHaveURL(/session=ses_test_parent_session/, { timeout: 5000 });
    
    // Wait for the task tool part to be visible (indicating messages loaded)
    const taskToolPartAfterBack = page.locator(`#${partId}`);
    await expect(taskToolPartAfterBack).toBeVisible({ timeout: 5000 });

    // Wait for scroll to complete and verify the element is in viewport
    await expect(async () => {
      const isInViewport = await taskToolPartAfterBack.evaluate((el) => {
        const container = document.querySelector(".messages-container");
        if (!container) return false;
        
        const containerRect = container.getBoundingClientRect();
        const elRect = el.getBoundingClientRect();
        
        // Check if the element is at least partially within the container's visible area
        return (
          elRect.top < containerRect.bottom &&
          elRect.bottom > containerRect.top
        );
      });
      expect(isInViewport).toBe(true);
    }).toPass({ timeout: 3000 });

    // Verify the jump button is still accessible
    const jumpButtonAfterBack = page.locator('button:has-text("Jump to session")').first();
    await expect(jumpButtonAfterBack).toBeVisible();
  });

  test("should identify subagent sessions in sidebar", async ({ page }) => {
    await page.locator(".sidebar-projects .sidebar-item").first().click();

    // Wait for sessions to load
    const sessionsList = page.locator(".sidebar-sessions .sidebar-item");
    await expect(sessionsList.first()).toBeVisible({ timeout: 10000 });

    // The subagent session should have a visual indicator
    const subagentSession = page.locator("text=Explore codebase (@explore subagent)");
    if (await subagentSession.isVisible({ timeout: 3000 }).catch(() => false)) {
      // Subagent sessions typically have a badge or different styling
      const sessionItem = subagentSession.locator("..");
      await expect(sessionItem).toBeVisible();
    }
  });

  test("should display subagent sessions immediately after their parent and in correct order", async ({
    page,
  }) => {
    // Click the test project
    await page.locator(".sidebar-projects .sidebar-item").first().click();

    // Wait for sessions to load
    const sessionItems = page.locator(".sidebar-sessions .sidebar-item");
    await expect(sessionItems.first()).toBeVisible({ timeout: 10000 });

    // Get all session titles in order
    const sessionTitles = await sessionItems.locator(".item-title").allTextContents();

    // The expected order based on our fixtures:
    // 1. "Minimal Test Session" (updated: 1700000120000) - newest parent, no subagents
    // 2. "Test Session with Subagent" (updated: 1700000060000) - parent session
    // 3. "Search for patterns (@general subagent)" (updated: 1700000050000) - subagent, newest
    // 4. "Explore codebase (@explore subagent)" (updated: 1700000040000) - subagent, older

    expect(sessionTitles.length).toBeGreaterThanOrEqual(4);

    // Find indices of key sessions
    const minimalIndex = sessionTitles.findIndex((t) =>
      t.includes("Minimal Test Session"),
    );
    const parentIndex = sessionTitles.findIndex((t) =>
      t.includes("Test Session with Subagent"),
    );
    const subagent2Index = sessionTitles.findIndex((t) =>
      t.includes("Search for patterns"),
    );
    const subagent1Index = sessionTitles.findIndex((t) =>
      t.includes("Explore codebase"),
    );

    // Verify all sessions were found
    expect(minimalIndex).toBeGreaterThanOrEqual(0);
    expect(parentIndex).toBeGreaterThanOrEqual(0);
    expect(subagent1Index).toBeGreaterThanOrEqual(0);
    expect(subagent2Index).toBeGreaterThanOrEqual(0);

    // Verify ordering:
    // 1. Minimal session should come before parent session (it has a more recent update time)
    expect(minimalIndex).toBeLessThan(parentIndex);

    // 2. Both subagents should come immediately after their parent
    expect(subagent1Index).toBeGreaterThan(parentIndex);
    expect(subagent2Index).toBeGreaterThan(parentIndex);

    // 3. Subagents should come before the next parent session would appear
    //    (in this case, there's no session after them, but we can verify they're consecutive)
    expect(subagent2Index).toBe(parentIndex + 1); // First subagent (newer) right after parent
    expect(subagent1Index).toBe(parentIndex + 2); // Second subagent (older) after first

    // 4. Verify subagent sessions have the indentation class
    const subagentSessionItems = page.locator(
      ".sidebar-sessions .sidebar-item.subagent-session",
    );
    const subagentCount = await subagentSessionItems.count();
    expect(subagentCount).toBe(2); // We have 2 subagent sessions in fixtures

    // 5. Verify parent sessions don't have the subagent-session class
    const parentSessionItem = sessionItems.nth(parentIndex);
    await expect(parentSessionItem).not.toHaveClass(/subagent-session/);

    const minimalSessionItem = sessionItems.nth(minimalIndex);
    await expect(minimalSessionItem).not.toHaveClass(/subagent-session/);
  });

  test("search should find sessions by title", async ({ page }) => {
    const searchInput = page.locator(".search-input");

    // Skip if search input doesn't exist
    if (await searchInput.isVisible({ timeout: 3000 }).catch(() => false)) {
      await searchInput.fill("fix");
      await expect(page.locator(".search-result").first()).toBeVisible({
        timeout: 5000,
      });

      const firstResult = page.locator(".search-result").first();
      await firstResult.click();

      // Should navigate to the session
      await page.waitForTimeout(500);
      const scrollTop = await page.evaluate(() => {
        return document.querySelector(".messages-container")?.scrollTop;
      });
      expect(scrollTop).toBe(0);
    }
  });
});

test.describe("Hide Subagents Feature", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/");
    // Select the test project
    await page.locator(".sidebar-projects .sidebar-item").first().click();
    // Wait for sessions to load
    await expect(
      page.locator(".sidebar-sessions .sidebar-item").first(),
    ).toBeVisible({ timeout: 10000 });
  });

  test("should display hide subagents dropdown with correct options", async ({
    page,
  }) => {
    const dropdown = page.locator(".filter-select");
    await expect(dropdown).toBeVisible();

    // Verify default value is "none"
    await expect(dropdown).toHaveValue("none");

    // Verify all options exist
    const options = dropdown.locator("option");
    await expect(options).toHaveCount(4);
    await expect(options.nth(0)).toHaveText("None");
    await expect(options.nth(1)).toHaveText("In session list");
    await expect(options.nth(2)).toHaveText("In messages");
    await expect(options.nth(3)).toHaveText("Both");
  });

  test("should hide subagent sessions in list when 'In session list' is selected", async ({
    page,
  }) => {
    // Initially, subagent sessions should be visible
    const subagentSessions = page.locator(
      ".sidebar-sessions .sidebar-item.subagent-session",
    );
    await expect(subagentSessions.first()).toBeVisible();
    const initialCount = await subagentSessions.count();
    expect(initialCount).toBeGreaterThan(0);

    // Select "In session list" option
    await page.locator(".filter-select").selectOption("list");

    // Verify URL parameter is set
    await expect(page).toHaveURL(/hideSubagents=list/);

    // Subagent sessions should now be hidden
    await expect(subagentSessions).toHaveCount(0);

    // Parent sessions should still be visible
    await expect(
      page.locator("text=Test Session with Subagent"),
    ).toBeVisible();
    await expect(page.locator("text=Minimal Test Session")).toBeVisible();
  });

  test("should hide subagent parts in messages when 'In messages' is selected", async ({
    page,
  }) => {
    // Select the parent session that has a task tool
    await page.locator("text=Test Session with Subagent").click();

    // Wait for messages to load
    await expect(page.locator(".messages-container")).toBeVisible({
      timeout: 10000,
    });

    // Initially, the subagent task should be visible
    const subagentRow = page.locator(".subagent-row").first();
    await expect(subagentRow).toBeVisible({ timeout: 5000 });

    // Select "In messages" option
    await page.locator(".filter-select").selectOption("messages");

    // Verify URL parameter is set
    await expect(page).toHaveURL(/hideSubagents=messages/);

    // Subagent task parts should now be hidden
    await expect(page.locator(".subagent-row")).toHaveCount(0);

    // But subagent sessions should still be visible in the list
    const subagentSessions = page.locator(
      ".sidebar-sessions .sidebar-item.subagent-session",
    );
    expect(await subagentSessions.count()).toBeGreaterThan(0);
  });

  test("should hide subagents in both list and messages when 'Both' is selected", async ({
    page,
  }) => {
    // Select the parent session
    await page.locator("text=Test Session with Subagent").click();

    // Wait for messages to load
    await expect(page.locator(".messages-container")).toBeVisible({
      timeout: 10000,
    });

    // Initially, subagent content should be visible
    const subagentSessions = page.locator(
      ".sidebar-sessions .sidebar-item.subagent-session",
    );
    const initialSessionCount = await subagentSessions.count();
    expect(initialSessionCount).toBeGreaterThan(0);

    const subagentRow = page.locator(".subagent-row").first();
    await expect(subagentRow).toBeVisible({ timeout: 5000 });

    // Select "Both" option
    await page.locator(".filter-select").selectOption("both");

    // Verify URL parameter is set
    await expect(page).toHaveURL(/hideSubagents=both/);

    // Both should now be hidden
    await expect(page.locator(".subagent-row")).toHaveCount(0);
    await expect(subagentSessions).toHaveCount(0);
  });

  test("should show all subagents when 'None' is selected after hiding", async ({
    page,
  }) => {
    // First hide everything
    await page.locator(".filter-select").selectOption("both");
    await expect(page).toHaveURL(/hideSubagents=both/);

    // Select the parent session
    await page.locator("text=Test Session with Subagent").click();

    // Wait for messages to load
    await expect(page.locator(".messages-container")).toBeVisible({
      timeout: 10000,
    });

    // Verify subagents are hidden
    const subagentSessions = page.locator(
      ".sidebar-sessions .sidebar-item.subagent-session",
    );
    await expect(subagentSessions).toHaveCount(0);

    // Now select "None" to show everything again
    await page.locator(".filter-select").selectOption("none");

    // URL parameter should be removed or set to none
    await expect(page).not.toHaveURL(/hideSubagents=both/);

    // Subagent sessions should be visible again
    await expect(subagentSessions.first()).toBeVisible({ timeout: 5000 });

    // Subagent task parts should also be visible
    const subagentRow = page.locator(".subagent-row").first();
    await expect(subagentRow).toBeVisible({ timeout: 5000 });
  });

  test("should persist hide subagents mode via URL", async ({ page }) => {
    // Navigate directly with hideSubagents=list in URL
    await page.goto("/?hideSubagents=list");

    // Select the test project
    await page.locator(".sidebar-projects .sidebar-item").first().click();

    // Wait for sessions to load
    await expect(
      page.locator(".sidebar-sessions .sidebar-item").first(),
    ).toBeVisible({ timeout: 10000 });

    // Verify dropdown has the correct value
    await expect(page.locator(".filter-select")).toHaveValue("list");

    // Subagent sessions should be hidden
    const subagentSessions = page.locator(
      ".sidebar-sessions .sidebar-item.subagent-session",
    );
    await expect(subagentSessions).toHaveCount(0);
  });

  test("should allow navigation to subagent session even when hidden in list", async ({
    page,
  }) => {
    // Hide subagents in session list only
    await page.locator(".filter-select").selectOption("list");

    // Select parent session
    await page.locator("text=Test Session with Subagent").click();

    // Wait for messages to load
    await expect(page.locator(".messages-container")).toBeVisible({
      timeout: 10000,
    });

    // The subagent task should still be visible in messages (only list is hidden)
    const subagentRow = page.locator(".subagent-row").first();
    await expect(subagentRow).toBeVisible({ timeout: 5000 });

    // Click "Jump to session" to navigate to subagent
    const jumpButton = page.locator('button:has-text("Jump to session")').first();
    if (await jumpButton.isVisible({ timeout: 3000 }).catch(() => false)) {
      await jumpButton.click();

      // Should navigate to subagent session
      await expect(page.locator(".back-to-parent")).toBeVisible({ timeout: 5000 });
    }
  });
});

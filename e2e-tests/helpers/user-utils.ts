/*
 * Copyright (C)  Online-Go.com
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as
 * published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 */

import { actAndWaitForResponse } from "@helpers/requests";
import { expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { Page, BrowserContext, Locator } from "@playwright/test";

import { expectOGSClickableByName } from "./matchers";
import { load, CreateContextOptions } from "@helpers";
import { log } from "./logger";
import { dismissWarningDialogs } from "./report-utils";
import { waitForGameViewReady } from "./game-utils";

/**
 * User Management Utilities for E2E Tests
 *
 * This file provides utility functions for managing users in end-to-end tests:
 *
 * User Creation & Registration:
 * - newTestUsername(): Generate distinct test usernames with numeric suffixes
 * - generateUniqueTestIPv6(): Generate unique IPv6 addresses for test users
 * - registerNewUser(): Register a new user account
 * - prepareNewUser(): Register and set up a new user with basic preferences
 * - setStartingRank(): Set the starting rank of the signed-in user
 *
 * Authentication & Session Management:
 * - loginAsUser(): Log in as an existing user
 * - logoutUser(): Log out the current user
 * - setupSeededUser(): Set up a pre-existing seeded user account
 * - setupSeededCM(): Set up a seeded Community Moderator account
 *
 * Profile & Navigation:
 * - goToProfile(): Navigate to the current user's profile page
 * - goToUsersProfile(): Navigate to another user's profile page
 * - goToUsersGame(): Navigate to a specific game for a user
 *
 * Player Interactions:
 * - openUserDropdownFromOmniSearch(): Open user's dropdown menu from via omnisearch
 *
 * Moderation & Reporting:
 * - reportUser(): Submit a user report with specified type and notes
 * - reportPlayerByColor(): Report a player by their game color
 * - assertIncidentReportIndicatorActive(): Verify incident report indicator is active
 * - assertIncidentReportIndicatorInactive(): Verify incident report indicator is inactive
 * - turnOffModerationQuota(): Disable moderation quota for CM accounts
 *
 * Notification Indicators:
 * - assertNotificationIndicatorActive(): Verify notification indicator is active with count
 * - assertNotificationIndicatorInactive(): Verify notification indicator is inactive
 *
 * UI Preferences:
 * - turnOffDynamicHelp(): Disable dynamic help popups
 *
 * Navigation:
 * - selectNavMenuItem(): Clicks a specified Nav Menu item & subitem
 */

export { newTestUsername } from "./test-username";

// Counter for same-millisecond IPv6 generation
let ipv6Counter = 0;

// Generate unique IPv6 addresses for test users using timestamp + counter + worker index
// Similar approach to newTestUsername - timestamp ensures uniqueness across test runs
// Worker index ensures uniqueness across parallel workers
export const generateUniqueTestIPv6 = (): string => {
    const timestamp = Date.now().toString(16); // Use hex (base-16) for valid IPv6
    const counter = (ipv6Counter++).toString(16).padStart(4, "0");
    const workerIndex = parseInt(process.env.TEST_WORKER_INDEX || "0", 10)
        .toString(16)
        .padStart(1, "0");

    // Use fd00::/8 private IPv6 range for testing
    // IPv6 segments must be 4 hex chars max, so split 8-char timestamp into two segments
    // Format: fd00:e2e:W::abcd:1234:0001 where W is worker, abcd:1234 is timestamp
    // Example: fd00:e2e:1::12ab:34cd:0001
    const timestampHex = timestamp.slice(-8).padStart(8, "0");
    const seg1 = timestampHex.slice(0, 4);
    const seg2 = timestampHex.slice(4, 8);
    return `fd00:e2e:${workerIndex}::${seg1}:${seg2}:${counter}`;
};

export const registerNewUser = async (
    createContext: (options?: CreateContextOptions) => Promise<BrowserContext>,
    username: string,
    password: string,
) => {
    const uniqueIPv6 = generateUniqueTestIPv6();
    const userContext = await createContext({
        extraHTTPHeaders: {
            "X-Forwarded-For": uniqueIPv6,
        },
    });
    const userPage = await userContext.newPage();
    await userPage.goto("/");
    // Go from "landing page" to the "Register" page.
    await userPage.getByRole("link", { name: /Register/i }).click();
    await expect(userPage.getByText("Welcome new player!")).toBeVisible();
    await expect(userPage.getByLabel("Username")).toBeVisible();
    await expect(userPage.getByLabel("Password")).toBeVisible();

    // Fill in registration form
    await userPage.getByLabel("Username").fill(username);
    await userPage.getByLabel("Password").fill(password);
    const registerButton = await expectOGSClickableByName(userPage, /Register$/);
    await registerButton.click();

    // Verify successful registration
    // Wait for "Welcome!" to appear after registration and page reload (30s timeout)
    // No networkidle wait needed - explicit UI state checks are more reliable
    await expect(userPage.getByText("Welcome!")).toBeVisible({ timeout: 30000 });

    const userDropdown = userPage.locator(".username").getByText(username);
    await expect(userDropdown).toBeVisible();

    return {
        userPage,
        userContext,
    };
};

/** Sets the starting rank of the user signed in to `userContext`. */
export const setStartingRank = async (
    userContext: BrowserContext,
    choice: "basic" | "intermediate",
) => {
    const csrf = (await userContext.cookies()).find((cookie) => cookie.name === "csrftoken");
    expect(csrf, "A signed-in context must have the CSRF cookie").toBeDefined();
    const rank = await userContext.request.put("/api/v1/me/starting_rank", {
        headers: { "X-CSRFToken": csrf!.value },
        data: { choice },
    });
    await expect(rank, "Set the fixture account's starting rank").toBeOK();
};

export const prepareNewUser = async (
    createContext: (options?: CreateContextOptions) => Promise<BrowserContext>,
    username: string,
    password: string,
    deviceId: string = randomUUID(),
    initialPath: string = "/",
) => {
    const userContext = await createContext({
        extraHTTPHeaders: { "X-Forwarded-For": generateUniqueTestIPv6() },
    });
    const registration = await userContext.request.post("/api/v0/register", {
        data: { username, password, email: "", ebi: deviceId, timezone: "UTC" },
    });
    await expect(registration, `Create test account ${username}`).toBeOK();
    await setStartingRank(userContext, "basic");
    const userPage = await openFixturePage(userContext, username, deviceId, initialPath);
    return { userPage, userContext };
};

async function openFixturePage(
    userContext: BrowserContext,
    username: string,
    deviceId: string,
    initialPath: string = "/",
) {
    const config = await userContext.request.get("/api/v1/ui/config");
    await expect(config).toBeOK();
    await userContext.addInitScript(
        ({ id, cachedConfig }) => {
            if (!localStorage.getItem("ogs.device.uuid")) {
                localStorage.setItem("ogs.device.uuid", JSON.stringify(id));
                localStorage.setItem("ogs.cached.config", cachedConfig);
                localStorage.setItem(
                    "ogs.rdh-system-state",
                    JSON.stringify(JSON.stringify({ systemEnabled: false })),
                );
                localStorage.setItem("ogs.preferences.moderator.report-quota", "0");
                localStorage.setItem(
                    "ogs.preferences.asked-to-enable-desktop-notifications",
                    "true",
                );
            }
        },
        { id: deviceId, cachedConfig: await config.text() },
    );
    const userPage = await userContext.newPage();
    await load(userPage, initialPath);
    await expect(userPage.locator(".username").getByText(username, { exact: true })).toBeVisible();
    if (initialPath === "/") {
        await expect(userPage.locator("#Home-Container")).toBeVisible();
    }

    return userPage;
}

export const goToProfile = async (userPage: Page) => {
    const menuLink = userPage.locator('nav[aria-label="Profile"] .Menu-title');
    await expect(menuLink).toBeVisible();
    await expect(menuLink).toBeEnabled();
    await menuLink.hover(); // Ensure the dropdown stays open
    await menuLink.click();

    const profileLink = userPage.getByRole("link", { name: "Profile", exact: true });
    await expect(profileLink).toBeVisible();
    await expect(profileLink).toBeEnabled();
    await profileLink.click();

    await expect(userPage.getByText("Ratings")).toBeVisible();
    await userPage.mouse.move(0, 0); // Move mouse away to ensure menu closes
};

export const logoutUser = async (page: Page) => {
    // Log out...
    const userDropdown = page.locator(".username").first();
    await userDropdown.click();

    const logoutButton = await expectOGSClickableByName(page, /Sign out$/);

    await logoutButton.click();

    // Logout causes the username to disappear
    await expect(page.locator(".username").first()).toBeHidden();
};

export const loginAsUser = async (page: Page, username: string, password: string) => {
    await page.goto("/sign-in");

    // Wait for sign-in form to be visible
    await expect(page.getByLabel("Username")).toBeVisible({ timeout: 10000 });

    const isUserLoggedIn = await page
        .locator('.username:has-text("${username}")')
        .isVisible({ timeout: 0 });
    if (isUserLoggedIn) {
        return; // We're already logged in.
    }

    // Actually log in
    await page.getByLabel("Username").fill(username);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: /Sign in$/ }).click();

    // Wait for login to complete by checking for username in header (backend can be slow)
    await expect(page.locator(".username").getByText(username)).toBeVisible({ timeout: 30000 });
};

export const turnOffDynamicHelp = async (page: Page) => {
    await page.goto("/settings/help");

    // Wait for the preference line to be visible
    const parentElement = page.locator('div.PreferenceLine:has-text("Show dynamic help")');
    await expect(parentElement).toBeVisible({ timeout: 10000 });

    const switchElement = page.locator(
        'div.PreferenceLine:has-text("Show dynamic help") input[role="switch"]',
    );
    const isSwitchOn = await switchElement.evaluate((el) => (el as HTMLInputElement).checked);
    if (isSwitchOn) {
        await parentElement.click();
    }
};

// actually you could set up any user using this but its unusual to need to log in
// a newly registered user.

export const setupSeededUser = async (
    createContext: (options?: CreateContextOptions) => Promise<BrowserContext>,
    username: string,
    initialPath: string = "/",
) => {
    const deviceId = randomUUID();
    const userContext = await createContext({
        extraHTTPHeaders: { "X-Forwarded-For": generateUniqueTestIPv6() },
    });
    const login = await userContext.request.post("/api/v0/login", {
        data: { username, password: "test", ebi: deviceId, timezone: "UTC" },
    });
    await expect(login, `Log in fixture account ${username}`).toBeOK();
    const userPage = await openFixturePage(userContext, username, deviceId, initialPath);
    return { userPage, userContext };
};

export const setupSeededCM = async (
    createContext: (options?: CreateContextOptions) => Promise<BrowserContext>,
    username: string,
    reportNumber?: string,
) => {
    const { userPage: seededCMPage, userContext: seededCMContext } = await setupSeededUser(
        createContext,
        username,
        reportNumber ? reportPath(reportNumber) : "/",
    );
    await dismissWarningDialogs(seededCMPage);
    if (reportNumber) {
        await expectReportLoaded(seededCMPage, reportNumber);
    }
    return { seededCMPage, seededCMContext };
};

export const setupSeededModerator = async (
    createContext: (options?: CreateContextOptions) => Promise<BrowserContext>,
) => {
    const uniqueIPv6 = generateUniqueTestIPv6();
    const seededModeratorContext = await createContext({
        extraHTTPHeaders: {
            "X-Forwarded-For": uniqueIPv6,
        },
    });
    const seededModeratorPage = await seededModeratorContext.newPage();
    // The moderator password is set from environment variable E2E_MODERATOR_PASSWORD
    const moderatorPassword = process.env.E2E_MODERATOR_PASSWORD;
    if (!moderatorPassword) {
        throw new Error("E2E_MODERATOR_PASSWORD environment variable is not set");
    }
    await loginAsUser(seededModeratorPage, "E2E_MODERATOR", moderatorPassword);
    await turnOffDynamicHelp(seededModeratorPage);

    return {
        seededModeratorPage,
        seededModeratorContext,
    };
};

export const turnOffModerationQuota = async (page: Page) => {
    await page.goto("/settings/moderator");

    const preferenceLine = await page.locator(".PreferenceLine").filter({
        has: page.locator(".PreferenceLineTitle", { hasText: "Report quota" }),
    });

    await expect(preferenceLine).toBeVisible();
    const reportQuotaInput = preferenceLine.locator('.PreferenceLineBody input[type="number"]');

    await reportQuotaInput.fill("0");
};

export const openUserDropdownFromOmniSearch = async (page: Page, username: string) => {
    // Go to their profile where for sure there is their player link
    await goToUsersProfile(page, username);

    // Use first() to avoid strict mode violations when multiple Player links exist on profile
    const playerLink = page.locator(`a.Player:has-text("${username}")`).first();
    await expect(playerLink).toBeVisible();
    await playerLink.hover(); // Ensure the dropdown stays open
    await playerLink.click();
};

export const goToUsersProfile = async (page: Page, username: string) => {
    await page.fill(".OmniSearch-input", username);
    await page.waitForSelector(".results .result");
    await page.click(`.results .result:has-text('${username}')`);

    // It's actually tricky to prove we're on the profile page.  Appearance of this will have to do.
    // Use first() to avoid strict mode violations when multiple Player-username elements exist
    const playerUsername = page.locator(".Player-username").getByText(username).first();
    await expect(playerUsername).toBeVisible();
    return playerUsername;
};

// Note: if there are multiple matches, this grabs the first.   This is avoids issues if we
// accidentally have more seed games than intended.
export const goToUsersFinishedGame = async (page: Page, username: string, gameName: string) => {
    await goToUsersProfile(page, username);

    const gameHistory = page.getByText("Game History");
    await gameHistory.scrollIntoViewIfNeeded(); // assists debug
    await expect(gameHistory).toBeVisible();
    const target_game = page.getByText(gameName, { exact: true }).first();
    await expect(target_game).toBeVisible();

    // Go to that page ...
    await target_game.click();
    await expect(page.locator(".Game")).toBeVisible();
    // Wait for the full game view to settle — the bare Goban-ready check is
    // insufficient because PlayerCard avatars and the AIReview panel mount
    // later. Without this, a subsequent reportUser/reportPlayerByColor
    // call can race against those late renders and lose its popover.
    await waitForGameViewReady(page);
};

/**
 * Navigate `page` to a game URL and wait for the view to be fully painted
 * and stable. Use this in place of the inline pattern
 *
 *   await page.goto(gameUrl);
 *   await page.locator(".Goban[data-pointers-bound]").waitFor(...);
 *
 * before any reportUser / reportPlayerByColor / PlayerDetails interaction —
 * the bare goban wait misses late-arriving renders (PlayerCard avatar,
 * AIReview) that can dismiss popovers mid-open.
 *
 * `aiReviewExpected` defaults to false; set it for tests that inspect AI review.
 */
export const goToFinishedGameUrl = async (
    page: Page,
    gameUrl: string,
    options: { aiReviewExpected?: boolean } = {},
): Promise<void> => {
    await page.goto(gameUrl);
    await expect(page.locator(".Game")).toBeVisible();
    await waitForGameViewReady(page, options);
};

/**
 * Click a Player link and open the PlayerDetails popover.
 * Handles retry logic for race conditions where the popover doesn't appear.
 * Exported for tests that need to open PlayerDetails without submitting a report.
 */
export const openPlayerDetailsPopover = async (page: Page, playerLinkLocator: Locator) => {
    // Close any existing popovers first - their backdrop would block our click
    await page.keyboard.press("Escape");

    // Wait for the Player link to be visible and ready
    await expect(playerLinkLocator).toBeVisible({ timeout: 15000 });

    // Retry clicking the player link - in rare cases the popover still doesn't appear
    // due to timing issues with popover backdrop or other race conditions
    let attempts = 0;
    const maxAttempts = 3;
    while (attempts < maxAttempts) {
        attempts++;
        await playerLinkLocator.click();

        try {
            // Wait for PlayerDetails popover to appear AND be fully loaded
            await expect(page.locator('.PlayerDetails[data-ready="true"]')).toBeVisible({
                timeout: 5000,
            });
            break; // Success
        } catch {
            if (attempts >= maxAttempts) {
                throw new Error(
                    `PlayerDetails popover did not appear after ${maxAttempts} click attempts`,
                );
            }
            // Close any partial state and retry
            await page.keyboard.press("Escape");
            // Wait for popover to fully close before retrying
            try {
                await expect(page.locator(".PlayerDetails")).not.toBeVisible({ timeout: 1000 });
            } catch {
                // Popover may already be gone, that's fine
            }
        }
    }
};

/**
 * Tick every attestation the report checklist is still waiting on. Reports cannot be
 * submitted until they are all ticked, so every helper that files a report calls this.
 *
 * The final assertion only proves no unticked attestation is left — it cannot tell
 * "every attestation was ticked" apart from "no attestation ever rendered", since both
 * leave zero boxes matching the locator. It is still a useful guard: an attestation
 * checkbox that stopped responding to `.check()` would leave a box behind and fail
 * here instead of the caller hanging on a submit button that never enables.
 *
 * Not every report-filing test goes through this helper.
 * `moderation/ai-detector-sees-suspension-modlog.ts` drives the report dialog directly
 * rather than through `submitReportForm`, so it never calls this function. That is
 * safe only because it files an `ai_use` report and `ai_use` has no attestation item
 * today — anyone adding an attestation to `ai_use` needs to find this note and update
 * that test.
 */
export const tickReportAttestations = async (page: Page) => {
    const boxes = page.locator(
        '[data-checklist-item][data-state="actionable"] input[type=checkbox]',
    );

    // Ticking a box flips its row to data-state="satisfied", which drops it out of this
    // locator's match set and renumbers whatever is left. Always take the first
    // remaining match rather than indexing. The bound is a guard against a box that
    // never changes state, so a UI regression fails here instead of hanging.
    const MAX_ATTESTATIONS = 20;
    for (let i = 0; i < MAX_ATTESTATIONS; i++) {
        if ((await boxes.count()) === 0) {
            break;
        }
        await boxes.first().check();
    }

    await expect(boxes, "every attestation should be ticked before submitting").toHaveCount(0);
};

export interface ReportFormOptions {
    /**
     * Report types that must not be in the dropdown. Checked after the chosen type
     * has been selected, which is when the dropdown has settled: the sandbagging
     * types appear only once the dialog has the game's outcome.
     */
    notOffered?: string[];
}

/**
 * Internal helper to fill and submit the report form after PlayerDetails is open.
 * Verifies the PlayerDetails popover is still visible before attempting to click Report.
 */
const submitReportForm = async (
    page: Page,
    type: string,
    notes: string,
    options: ReportFormOptions = {},
) => {
    // Verify popover is still open - it may have closed due to race conditions
    await expect(
        page.locator('.PlayerDetails[data-ready="true"]'),
        "PlayerDetails popover should still be visible before clicking Report",
    ).toBeVisible({ timeout: 2000 });

    const reportButton = await expectOGSClickableByName(page, /Report$/);
    await reportButton.click();

    await expect(page.getByText("Request Moderator Assistance")).toBeVisible();

    await page.selectOption(".type-picker select", { value: type });
    for (const absent of options.notOffered ?? []) {
        await expect(
            page.locator(`.type-picker select option[value="${absent}"]`),
            `report type ${absent} should not be offered`,
        ).toHaveCount(0);
    }

    // A stalling report requires a stall kind to be selected before it can be
    // submitted. Pick a named kind (not "other", which would additionally
    // require a 20-character explanation).
    if (type === "stalling") {
        const kindSelector = page.locator("select.StallingKindSelector");
        await kindSelector.selectOption({ value: "pointless_moves" });
        await expect(kindSelector).toHaveValue("pointless_moves");
    }

    // textarea.notes (not bare .notes): some background pages (e.g. the
    // source-report detail view) render a sibling div.notes block that
    // would otherwise satisfy a strict locator match.
    const notesBox = page.locator("textarea.notes");
    await notesBox.fill(notes);

    await tickReportAttestations(page);

    const submitButton = await expectOGSClickableByName(page, /Report User$/);
    await actAndWaitForResponse(page, { method: "POST", path: "/api/v1/moderation/incident" }, () =>
        submitButton.click(),
    );
    await expect(page.getByText("Thanks for the report!")).toBeVisible();
    // /^OK$/ rather than "OK": Playwright's getByRole({name}) does
    // case-insensitive *substring* matching, which collides with
    // dynamically-generated usernames containing "ok" (e.g. a player link
    // labelled "e2eFoo_qsok90" matches `name: 'OK'`). The exact-match regex
    // pins this to the dialog's actual OK button. (A systematic sweep of
    // expectOGSClickableByName callers for the same problem is worth
    // doing — separate patch.)
    const OK = await expectOGSClickableByName(page, /^OK$/);
    // tidy up
    await OK.click();
    await expect(OK).toBeHidden();
};

export const reportUser = async (
    page: Page,
    username: string,
    type: string,
    notes: string,
    options: ReportFormOptions = {},
) => {
    // A page can render the same player twice; the `nodetails` variant
    // navigates to the player page on click instead of opening the
    // PlayerDetails popover, so it must never be the click target.
    const playerLink = page
        .locator(`a.Player[data-ready="true"]:not(.nodetails):has-text("${username}")`)
        .first();

    await openPlayerDetailsPopover(page, playerLink);
    await submitReportForm(page, type, notes, options);
};

/**
 * Capture the report number from the reporter's "My Own Reports" page.
 * Reports are displayed oldest first in the UI, so we take the last one to get the most recent.
 * Note: The displayed report number (e.g., "R092") is truncated to 3 digits for moderator convenience,
 * but the full ID is stored in a data-report-id attribute.
 * Returns the full report number (e.g., "R1123").
 */
export const captureReportNumber = async (reporterPage: Page): Promise<string> => {
    // Navigate directly to the my_reports route. Going via /reports-center
    // and then clicking the sidebar tab is unreliable when the page was
    // previously on /reports-center/all/<id> — the click may not switch
    // the active category, leaving the report-detail view in place and
    // no button[data-report-id] elements to find.
    await reporterPage.goto("/reports-center/my_reports");

    // Wait for the reports to load - look for the incident container or report list
    // This ensures the click was processed and content loaded before looking for specific report
    await expect(
        reporterPage.locator(".incident, .report-item, .PaginatedTable").first(),
    ).toBeVisible({ timeout: 10000 });

    // The report number is in a button with data-report-id attribute containing the full ID
    const reportButtons = reporterPage.locator("button[data-report-id]");
    await expect(reportButtons.first()).toBeVisible({ timeout: 30000 });

    // Get the count to verify we have reports
    const count = await reportButtons.count();
    if (count === 0) {
        throw new Error("No report numbers found in My Own Reports");
    }

    // Get the LAST report button (most recently created - reports are displayed oldest first)
    // Read the full ID from data-report-id attribute
    const fullReportId = await reportButtons.last().getAttribute("data-report-id");
    if (!fullReportId || !fullReportId.match(/^\d+$/)) {
        throw new Error(
            `Failed to capture valid report ID from data attribute. Got: ${fullReportId}`,
        );
    }

    const reportNumber = `R${fullReportId}`;
    log(`Captured report number: ${reportNumber} (from ${count} total reports)`);
    return reportNumber;
};

/**
 * Navigate directly to a specific report by its report number.
 * This works for any user who has permission to view the report.
 */
export const navigateToReport = async (page: Page, reportNumber: string) => {
    await page.goto(reportPath(reportNumber));
    await expectReportLoaded(page, reportNumber);
};

function reportPath(reportNumber: string): string {
    const reportId = reportNumber.replace(/^R/, "");
    if (!/^\d+$/.test(reportId)) {
        throw new Error(`Invalid report number: ${reportNumber}`);
    }
    return `/reports-center/all/${reportId}`;
}

async function expectReportLoaded(page: Page, reportNumber: string): Promise<void> {
    await expect(page).toHaveURL((url) => url.pathname === reportPath(reportNumber));
    await expect(page.locator("#ViewReport")).toBeVisible({ timeout: 15000 });
    log(`Navigated to report ${reportNumber}`);
}

export const reportPlayerByColor = async (
    page: Page,
    color: string,
    type: string,
    notes: string,
) => {
    const playerLink = page.locator(`${color}.player-name-container a.Player[data-ready="true"]`);

    await openPlayerDetailsPopover(page, playerLink);
    await submitReportForm(page, type, notes);
};

export const assertIncidentReportIndicatorActive = async (page: Page, count: number) => {
    const indicator = page.locator(".IncidentReportIndicator");
    const icon = indicator.locator(".fa-exclamation-triangle.active");
    const countDisplay = indicator.locator(".count.active");

    await expect(indicator).toBeVisible();
    await expect(icon).toBeVisible();
    await expect(countDisplay, "Unexpected number of reports open!").toHaveText(`${count}`);

    return indicator;
};

export const assertIncidentReportIndicatorInactive = async (page: Page) => {
    const indicator = page.locator(".IncidentReportIndicator");
    await expect(indicator).toBeEmpty();
};

export const assertNotificationIndicatorActive = async (page: Page, count: number) => {
    const indicator = page.locator(".NotificationIndicator");
    const icon = indicator.locator(".fa-bell.active");
    const countDisplay = indicator.locator(".count.active");

    await expect(indicator).toBeVisible();
    await expect(icon).toBeVisible();
    await expect(countDisplay).toHaveText(`${count}`);

    return indicator;
};

export const assertNotificationIndicatorInactive = async (page: Page) => {
    const indicator = page.locator(".NotificationIndicator");
    const icon = indicator.locator(".fa-bell");
    const countDisplay = indicator.locator(".count");

    await expect(indicator).toBeVisible();
    await expect(icon).toBeVisible();
    await expect(countDisplay).toHaveText("0");
};

// Currently this is expected to be used with a single notification.
// When we have more than one, extend this :)
// Could find the right notification by type, and handle a count parameter.
export const dismissNotification = async (page: Page) => {
    await assertNotificationIndicatorActive(page, 1);

    const notificationIndicator = page.locator(".NotificationIndicator");
    await notificationIndicator.click();

    const dismissButton = page.locator(".notification .fa-times-circle");
    await expect(dismissButton).toBeVisible();
    await dismissButton.click();
};

export const selectNavMenuItem = async (
    page: Page,
    menuItemAriaName: string, // we can use aria here because it as implemented already
    subMenuItemName: string, // ideally we'd use aria here, but it's not implemented yet
) => {
    // Find the menu item by its button's aria-label
    const menuItem = page
        .locator('nav[aria-label="Main Navigation"]')
        .locator(`li.Menu:has(button[aria-label="${menuItemAriaName}"])`);

    await expect(menuItem).toBeVisible();

    // Click the button to open the menu using force option
    const menuButton = menuItem.locator("button.OpenMenuButton");
    await menuButton.click({ force: true });

    // Find the subitem within this specific menu's children
    const subItemLink = menuItem
        .locator(".Menu-children")
        .locator(".MenuLink")
        .filter({ has: page.locator(".MenuLinkTitle", { hasText: subMenuItemName }) });
    await subItemLink.waitFor({ state: "visible" });

    // Click the subitem link
    await subItemLink.click();
};

/**
 * Suspend a user as a full moderator using the UI
 * Requires E2E_MODERATOR_PASSWORD environment variable to be set
 */
export const banUserAsModerator = async (
    createContext: (options?: CreateContextOptions) => Promise<BrowserContext>,
    targetUsername: string,
    banReason: string = "E2E test suspension",
) => {
    const moderatorPassword = process.env.E2E_MODERATOR_PASSWORD;
    if (!moderatorPassword) {
        throw new Error(
            "E2E_MODERATOR_PASSWORD environment variable must be set to suspend users in e2e tests",
        );
    }

    const uniqueIPv6 = generateUniqueTestIPv6();
    const modContext = await createContext({
        extraHTTPHeaders: {
            "X-Forwarded-For": uniqueIPv6,
        },
    });
    const modPage = await modContext.newPage();

    await loginAsUser(modPage, "E2E_MODERATOR", moderatorPassword);

    // Navigate to the user's profile
    await goToUsersProfile(modPage, targetUsername);

    // Click on the player link to open the dropdown menu
    // Use first() to handle cases where multiple Player elements exist during page load
    const playerLink = modPage.locator(`a.Player:has-text("${targetUsername}")`).first();
    await expect(playerLink).toBeVisible();
    await playerLink.hover();
    await playerLink.click();

    // Click the Suspend button
    const banButton = await expectOGSClickableByName(modPage, /Suspend/);
    await banButton.click();

    // Fill in the ban modal
    await expect(modPage.locator(".BanModal")).toBeVisible();

    // Fill in the public reason (required, minimum 3 characters)
    const publicReasonTextarea = modPage.locator(".BanModal textarea").first();
    await publicReasonTextarea.fill(banReason);

    // Click the Suspend button in the modal
    const confirmSuspendButton = await expectOGSClickableByName(modPage, /^Suspend$/);
    await actAndWaitForResponse(
        modPage,
        { method: "PUT", path: /^\/api\/v1\/players\/\d+\/moderate$/ },
        () => confirmSuspendButton.click(),
    );

    // The response confirms the suspension; the dialog must also close.
    await expect(modPage.locator(".BanModal")).toBeHidden();
    log("Suspend modal closed - suspension request completed");

    await modPage.close();
    await modContext.close();
};

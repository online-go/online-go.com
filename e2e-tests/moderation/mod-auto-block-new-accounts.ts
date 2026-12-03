/*
 * Copyright (C)  Online-Go.com
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as
 * published by the Free Software Foundation, either version 3 of the
 * License, or (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU Affero General Public License for more details.
 *
 * You should have received a copy of the GNU Affero General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 */

/*
 * A moderator ticks "Auto-block new accounts" on a player's account. A freshly
 * registered account then cannot challenge that player: the server refuses the
 * challenge and the challenger is told so. The player's settings offer "Block
 * new accounts" only while the flag is on, and once the player turns it off the
 * same challenge goes through. See docs/auto-block-new-accounts.md in ogs.
 *
 * Uses E2E_MODERATOR from init_e2e for the flag; requires E2E_MODERATOR_PASSWORD.
 */

import type { CreateContextOptions } from "@helpers";

import { BrowserContext, Page, Response, expect } from "@playwright/test";

import { fillOutChallengeForm } from "@helpers/challenge-utils";
import { log } from "@helpers/logger";
import { expectOGSClickableByName } from "@helpers/matchers";
import { actAndWaitForResponse } from "@helpers/requests";
import {
    goToUsersProfile,
    newTestUsername,
    openUserDropdownFromOmniSearch,
    prepareNewUser,
    setupSeededModerator,
} from "@helpers/user-utils";

const MODERATION_NOTE = "auto-block new accounts e2e";

/** Open the signed-in player's blocked players settings page and find its "Block new accounts" switch. */
async function openBlockNewAccountsSetting(page: Page) {
    await page.goto("/settings/blocked_players");
    await expect(page.getByRole("heading", { name: "Blocked players" })).toBeVisible();
    return page.locator('.PreferenceLine:has-text("Block new accounts") .Toggle');
}

/** Open the ModerateUser modal from the player's profile and tick the flag. */
async function tickAutoBlockNewAccounts(modPage: Page, username: string) {
    await goToUsersProfile(modPage, username);
    const controls = await expectOGSClickableByName(modPage, /Moderator Controls/);
    await controls.click();

    // The body renders once players/<id>/full has answered, so the checkbox shows the saved value
    const modal = modPage.locator(".Modal.ModerateUser");
    await expect(modal.locator(".body")).toBeVisible();
    const checkbox = modal.locator("#auto-block-new-accounts");
    await expect(checkbox).not.toBeChecked();
    await checkbox.check();
    await expect(checkbox).toBeChecked();

    const save = await expectOGSClickableByName(modal, /^Save$/);
    await save.click();

    // Saving asks for a moderation note before it writes
    const note = modPage.locator(".swal2-input");
    await expect(note).toBeVisible();
    await note.fill(MODERATION_NOTE);
    await expect(note).toHaveValue(MODERATION_NOTE);
    await actAndWaitForResponse(
        modPage,
        { method: "PUT", path: /^\/api\/v1\/players\/\d+\/moderate$/ },
        () => modPage.locator(".swal2-confirm").click(),
    );
    await expect(modal).toBeHidden();
    log(`Auto-block new accounts ticked for ${username} ✓`);
}

/** Send a default live direct challenge from the page's user and return the server's answer. */
async function sendDirectChallenge(page: Page, challenged: string): Promise<Response> {
    await openUserDropdownFromOmniSearch(page, challenged);
    const challenge = page.getByRole("button", { name: /Challenge$/ });
    await expect(challenge).toBeVisible();
    await challenge.click();
    await fillOutChallengeForm(page, {});

    const answered = page.waitForResponse(
        (response) =>
            response.request().method() === "POST" &&
            /^\/api\/v1\/players\/\d+\/challenge$/.test(new URL(response.url()).pathname),
        { timeout: 15000 },
    );
    await page.getByRole("button", { name: "Send Challenge" }).click();
    return answered;
}

export const autoBlockNewAccountsTest = async ({
    createContext,
}: {
    createContext: (options?: CreateContextOptions) => Promise<BrowserContext>;
}) => {
    log("=== Auto-block new accounts ===");

    const targetName = newTestUsername("ABNTarget");
    const newcomerName = newTestUsername("ABNNewAcct");

    const { userPage: targetPage } = await prepareNewUser(createContext, targetName, "test");
    const { userPage: newcomerPage } = await prepareNewUser(createContext, newcomerName, "test");
    log(`Target ${targetName} and newcomer ${newcomerName} registered ✓`);

    // 1. With the flag off, the player's settings do not offer it
    await expect(await openBlockNewAccountsSetting(targetPage)).toHaveCount(0);
    log("Setting hidden while the flag is off ✓");

    // 2. Once a moderator ticks the flag, the newcomer's challenge is refused and they are told
    const { seededModeratorPage: modPage } = await setupSeededModerator(createContext);
    await tickAutoBlockNewAccounts(modPage, targetName);

    const refused = await sendDirectChallenge(newcomerPage, targetName);
    expect(refused.status(), "the server refuses a new account's challenge").toBe(403);
    await expect(newcomerPage.getByText("Not allowed to challenge this player")).toBeVisible();
    const ok = await expectOGSClickableByName(newcomerPage, /^OK$/);
    await ok.click();
    log("Newcomer's challenge refused ✓");

    // 3. The player turns it off, the setting goes away, and the same challenge is accepted
    const toggle = await openBlockNewAccountsSetting(targetPage);
    await expect(toggle).toHaveClass(/on/);
    await actAndWaitForResponse(
        targetPage,
        { method: "PUT", path: /^\/api\/v1\/me\/settings$/ },
        () => toggle.click(),
    );
    await expect(toggle).toHaveCount(0);
    log("Player turned the flag off and the setting is hidden again ✓");

    const sent = await sendDirectChallenge(newcomerPage, targetName);
    expect(sent.status(), "the challenge goes through once the flag is off").toBe(200);
    await expect(newcomerPage.getByText("Waiting for opponent")).toBeVisible();
    log("Newcomer's challenge sent ✓");

    // Withdraw it so nothing is left pending for the target
    const cancel = await expectOGSClickableByName(newcomerPage, /^Cancel$/);
    await actAndWaitForResponse(
        newcomerPage,
        { method: "DELETE", path: /^\/api\/v1\/me\/challenges\/\d+$/ },
        () => cancel.click(),
    );
    log("Challenge withdrawn ✓");
};

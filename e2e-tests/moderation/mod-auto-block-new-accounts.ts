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
 * A player turns on "Block new accounts" in their settings. A freshly
 * registered account then cannot challenge that player: the server refuses the
 * challenge and the challenger is told so. A moderator sees the flag ticked on
 * the player's account, and once the moderator unticks it the same challenge
 * goes through. See docs/auto-block-new-accounts.md in ogs.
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

/** Turn on "Block new accounts" on the signed-in player's blocked players settings page. */
async function blockNewAccountsInSettings(page: Page) {
    await page.goto("/settings/blocked_players");
    const toggle = page.locator('.PreferenceLine:has-text("Block new accounts") .Toggle');
    await expect(toggle).toHaveClass(/off/);
    await actAndWaitForResponse(page, { method: "PUT", path: /^\/api\/v1\/me\/settings$/ }, () =>
        toggle.click(),
    );
    await expect(toggle).toHaveClass(/on/);
    log("Block new accounts turned on in settings ✓");
}

/**
 * Open the ModerateUser modal from the player's profile, check the flag shows `was`, and save
 * it at `on`.
 */
async function setAutoBlockNewAccounts(modPage: Page, username: string, was: boolean, on: boolean) {
    await goToUsersProfile(modPage, username);
    const controls = await expectOGSClickableByName(modPage, /Moderator Controls/);
    await controls.click();

    // The body renders once players/<id>/full has answered, so the checkbox shows the saved value
    const modal = modPage.locator(".Modal.ModerateUser");
    await expect(modal.locator(".body")).toBeVisible();
    const checkbox = modal.locator("#auto-block-new-accounts");
    await expect(checkbox).toBeChecked({ checked: was });
    await checkbox.setChecked(on);
    await expect(checkbox).toBeChecked({ checked: on });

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
    log(`Auto-block new accounts ${on ? "ticked" : "unticked"} for ${username} ✓`);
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

    // 1. Once the player turns the setting on, the newcomer's challenge is refused and they are told
    await blockNewAccountsInSettings(targetPage);
    await targetPage.close();

    const refused = await sendDirectChallenge(newcomerPage, targetName);
    expect(refused.status(), "the server refuses a new account's challenge").toBe(403);
    await expect(newcomerPage.getByText("Not allowed to challenge this player")).toBeVisible();
    const ok = await expectOGSClickableByName(newcomerPage, /^OK$/);
    await ok.click();
    log("Newcomer's challenge refused ✓");

    // 2. A moderator sees the flag on, and with it off the same challenge is accepted by the server
    const { seededModeratorPage: modPage } = await setupSeededModerator(createContext);
    await setAutoBlockNewAccounts(modPage, targetName, true, false);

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

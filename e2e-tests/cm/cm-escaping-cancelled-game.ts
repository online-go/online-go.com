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

// cspell:words ECG

/*
 * A cancelled game cannot be reported as "stopped playing": the report dialog blocks it.
 *
 * No seeded data in use. Creates dynamically:
 * - accused user (the canceller) and opponent (the reporter) - created fresh each run
 * - game between them that ends by the accused cancelling it
 */

import type { CreateContextOptions } from "@helpers";

import { BrowserContext, expect } from "@playwright/test";

import {
    goToFinishedGameUrl,
    newTestUsername,
    openPlayerDetailsPopover,
    prepareNewUser,
} from "@helpers/user-utils";

import {
    acceptDirectChallenge,
    createDirectChallenge,
    defaultChallengeSettings,
} from "@helpers/challenge-utils";

import { cancelActiveGame, playMoves } from "@helpers/game-utils";
import { expectOGSClickableByName } from "@helpers/matchers";

export const cmEscapingCancelledGameTest = async ({
    createContext,
}: {
    createContext: (options?: CreateContextOptions) => Promise<BrowserContext>;
}) => {
    const accusedUsername = newTestUsername("ECGAcc"); // cspell:disable-line
    const { userPage: accusedPage } = await prepareNewUser(createContext, accusedUsername, "test");

    const reporterUsername = newTestUsername("ECGRep"); // cspell:disable-line
    const { userPage: reporterPage } = await prepareNewUser(
        createContext,
        reporterUsername,
        "test",
    );

    // Generous time controls: the game must end by cancellation, not by timing out
    await createDirectChallenge(accusedPage, reporterUsername, {
        ...defaultChallengeSettings,
        gameName: "E2E ECG Game",
        boardSize: "9x9",
        speed: "live",
        timeControl: "byoyomi",
        mainTime: "300",
        timePerPeriod: "30",
        periods: "5",
    });
    await acceptDirectChallenge(reporterPage, accusedPage);

    const goban = accusedPage.locator(".Goban[data-pointers-bound]");
    await goban.waitFor({ state: "visible" });

    // Two moves keeps the game inside the cancellation window, and is enough moves
    // that the "not enough moves" check is not what blocks the report.
    await playMoves(accusedPage, reporterPage, ["D5", "E5"], "9x9", 0);

    await cancelActiveGame(accusedPage);
    const gameUrl = accusedPage.url();

    await goToFinishedGameUrl(reporterPage, gameUrl, { aiReviewExpected: false });

    const playerLink = reporterPage
        .locator(`a.Player[data-ready="true"]:not(.nodetails):has-text("${accusedUsername}")`)
        .first();
    await openPlayerDetailsPopover(reporterPage, playerLink);

    const reportButton = await expectOGSClickableByName(reporterPage, /Report$/);
    await reportButton.click();
    await expect(reporterPage.getByText("Request Moderator Assistance")).toBeVisible();

    await reporterPage.selectOption(".type-picker select", { value: "escaping" });

    const blocker = reporterPage.locator('[data-checklist-blocker="escaping.not_cancelled"]');
    await expect(blocker).toBeVisible();
    await expect(blocker).toContainText("was cancelled");

    await expect(reporterPage.getByRole("button", { name: /Report User$/ })).not.toBeEnabled();
};

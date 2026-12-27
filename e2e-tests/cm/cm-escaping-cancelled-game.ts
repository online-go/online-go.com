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
 * An escaping report about a cancelled game never reaches a vote. It is resolved at
 * once, and the reporter is told that the accused cancelled the game.
 *
 * Uses init_e2e data:
 * - E2E_CM_ECG_V1 : CM with escaping power, who checks the report is not up for a vote
 *
 * Creates dynamically:
 * - accused user (the canceller), opponent and reporter - created fresh each run
 * - game between accused and opponent that ends by the accused cancelling it
 */

import type { CreateContextOptions } from "@helpers";

import { BrowserContext, TestInfo } from "@playwright/test";
import { expect } from "@playwright/test";

import {
    goToFinishedGameUrl,
    navigateToReport,
    newTestUsername,
    prepareNewUser,
    reportUser,
    setupSeededCM,
} from "@helpers/user-utils";

import {
    acceptDirectChallenge,
    createDirectChallenge,
    defaultChallengeSettings,
} from "@helpers/challenge-utils";

import { cancelActiveGame, playMoves } from "@helpers/game-utils";
import {
    expectNoAccountWarning,
    IncidentReportCountTracker,
    withReportCountTracking,
} from "@helpers/report-utils";

export const cmEscapingCancelledGameTest = async (
    {
        createContext,
    }: { createContext: (options?: CreateContextOptions) => Promise<BrowserContext> },
    testInfo: TestInfo,
) => {
    const accusedUsername = newTestUsername("ECGAcc"); // cspell:disable-line
    const { userPage: accusedPage } = await prepareNewUser(createContext, accusedUsername, "test");

    const otherUsername = newTestUsername("ECGOth"); // cspell:disable-line
    const { userPage: otherPage } = await prepareNewUser(createContext, otherUsername, "test");

    // Generous time controls: the game must end by cancellation, not by timing out
    await createDirectChallenge(accusedPage, otherUsername, {
        ...defaultChallengeSettings,
        gameName: "E2E ECG Game",
        boardSize: "9x9",
        speed: "live",
        timeControl: "byoyomi",
        mainTime: "300",
        timePerPeriod: "30",
        periods: "5",
    });
    await acceptDirectChallenge(otherPage, accusedPage);

    const goban = accusedPage.locator(".Goban[data-pointers-bound]");
    await goban.waitFor({ state: "visible" });

    // Two moves keeps the game inside the cancellation window, and is enough moves
    // for an escaping report to be filed.
    await playMoves(accusedPage, otherPage, ["D5", "E5"], "9x9", 0);

    // The canceller is recorded as the loser
    await cancelActiveGame(accusedPage);
    const gameUrl = accusedPage.url();

    const { userPage: reporterPage } = await prepareNewUser(
        createContext,
        newTestUsername("ECGRep"), // cspell:disable-line
        "test",
    );

    await withReportCountTracking(reporterPage, testInfo, async (tracker) => {
        await goToFinishedGameUrl(reporterPage, gameUrl, { aiReviewExpected: false });

        const filing = reporterPage.waitForResponse(
            (response) =>
                new URL(response.url()).pathname === "/api/v1/moderation/incident" &&
                response.request().method() === "POST",
        );

        // The acknowledgement arrives as soon as the report is filed, over the report dialog,
        // so it has to be dealt with for the dialog to finish.
        const readAcknowledgement = async () => {
            const ack = reporterPage.locator("div.AccountWarningAck");
            await expect(ack).toBeVisible({ timeout: 30000 });
            await expect(ack.locator("div.canned-message")).toHaveClass(/not_escaping_cancel/);
            const okButton = ack.locator("button.primary");
            await expect(okButton).toBeEnabled();
            await okButton.click();
            await expect(ack).not.toBeVisible();
        };

        await Promise.all([
            reportUser(
                reporterPage,
                accusedUsername,
                "escaping",
                "E2E test: player escaped by cancelling this game",
            ),
            readAcknowledgement(),
        ]);

        const filed = await filing;
        expect(filed.ok(), `Filing response: ${filed.status()}`).toBe(true);
        const reportNumber = `R${((await filed.json()) as { report: number }).report}`;

        // The report is resolved at once, so it does not stay among the reporter's open reports
        await tracker.assertCountReturnedToInitial(reporterPage);

        // No CM sees it: it is resolved, with a system note, and offers no vote
        const { seededCMPage: cmPage, seededCMContext: cmContext } = await setupSeededCM(
            createContext,
            "E2E_CM_ECG_V1",
        );
        await navigateToReport(cmPage, reportNumber);

        // It is not in the CM's queue: the queue's report selector is shown only for a report
        // in the queue, and a report outside it shows its plain number instead
        await new IncidentReportCountTracker().waitForReportsLoaded(cmPage);
        await expect(cmPage.locator(".historical-report-number")).toHaveText(
            `R${reportNumber.slice(-3)}`,
        );
        await expect(cmPage.locator("#ReportsCenterSelectReport")).toHaveCount(0);

        await expect(
            cmPage.getByText("Resolved automatically: the game was cancelled"),
        ).toBeVisible();
        await expect(cmPage.locator('.action-selector input[type="radio"]')).toHaveCount(0);
        await cmContext.close();

        // Nothing is sent to the accused
        await expectNoAccountWarning(accusedPage);
    });
};

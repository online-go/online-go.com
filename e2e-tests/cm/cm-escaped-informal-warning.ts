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
 * A CM votes only on whether the accused escaped. For a player whose escape rate is
 * tolerable, three "escaped" votes send an informal warning to the accused and an
 * acknowledgement to the reporter, and never annul the game.
 *
 * Uses init_e2e data:
 * - E2E_CM_IWE_V1, E2E_CM_IWE_V2, E2E_CM_IWE_V3 : CMs with escaping power
 *
 * Creates dynamically:
 * - accused user - created fresh each run, so their first escape has a tolerable rate
 * - reporter user - created fresh each run
 * - 1 game between reporter and accused
 *
 * Flow:
 * 1. Reporter plays a real 9x9 game with accused, then files an escaping report
 * 2. CM1 views the report: exactly three options, no escape rate, no warning history
 * 3. All 3 CMs vote escaped
 * 4. Reporter sees the acknowledgement, accused sees an informal warning
 * 5. The game is not annulled
 */

import type { CreateContextOptions } from "@helpers";

import { BrowserContext, TestInfo } from "@playwright/test";

import {
    captureReportNumber,
    navigateToReport,
    newTestUsername,
    prepareNewUser,
    reportPlayerByColor,
    setupSeededCM,
} from "@helpers/user-utils";

import {
    createDirectChallenge,
    acceptDirectChallenge,
    defaultChallengeSettings,
} from "@helpers/challenge-utils";
import { passAndScoreGame, playMoves, waitForGameViewReady } from "@helpers/game-utils";
import { expect } from "@playwright/test";

import { fillVoterNote, submitReportVote, withReportCountTracking } from "@helpers/report-utils";

const CM_VOTERS = ["E2E_CM_IWE_V1", "E2E_CM_IWE_V2", "E2E_CM_IWE_V3"];

export const cmEscapedInformalWarningTest = async (
    {
        createContext,
    }: { createContext: (options?: CreateContextOptions) => Promise<BrowserContext> },
    testInfo: TestInfo,
) => {
    const TIMEOUT_MS = 180 * 1000;

    // Fresh users: the accused has no earlier escapes, so the rate is tolerable
    const accusedUsername = newTestUsername("IWEAcc"); // cspell:disable-line
    const { userPage: accusedPage } = await prepareNewUser(createContext, accusedUsername, "test");

    const reporterUsername = newTestUsername("IWERep"); // cspell:disable-line
    const { userPage: reporterPage } = await prepareNewUser(
        createContext,
        reporterUsername,
        "test",
    );

    await withReportCountTracking(
        reporterPage,
        testInfo,
        async (tracker) => {
            // ========================================
            // Phase 0: Play a real game, then file the escaping report
            // ========================================

            // The reporter plays white: ranked games get automatic komi, which decides
            // this short game for white, and escaping reports cannot be filed against
            // the winner.
            await createDirectChallenge(reporterPage, accusedUsername, {
                ...defaultChallengeSettings,
                gameName: "E2E CM IWE Report Game",
                boardSize: "9x9",
                speed: "live",
                mainTime: "300",
                timePerPeriod: "30",
                periods: "5",
                color: "white",
            });

            await acceptDirectChallenge(accusedPage, reporterPage);

            const goban = reporterPage.locator(".Goban[data-pointers-bound]");
            await goban.waitFor({ state: "visible" });

            // Need >= 2 moves to pass the escaping report applicability check.
            // playMoves takes (black, white) positionally: accused is black.
            await playMoves(accusedPage, reporterPage, ["D5", "E5", "D6", "E6"], "9x9");

            await passAndScoreGame(accusedPage, reporterPage);
            await waitForGameViewReady(reporterPage);

            const gameId = reporterPage.url().match(/\/game\/(\d+)/)?.[1];
            expect(gameId, "Game id in the URL").toBeDefined();

            await reportPlayerByColor(
                reporterPage,
                ".black",
                "escaping",
                "E2E test: player escaped this game",
            );

            const reportNumber = await captureReportNumber(reporterPage);

            // ========================================
            // Phase 1: CM1 sees exactly the three options, no escape rate, no warning history
            // ========================================

            const cmPages = [];
            const cmContexts = [];
            for (const cmUser of CM_VOTERS) {
                const { seededCMPage, seededCMContext } = await setupSeededCM(
                    createContext,
                    cmUser,
                );
                cmPages.push(seededCMPage);
                cmContexts.push(seededCMContext);
            }

            const cm1Page = cmPages[0];
            await navigateToReport(cm1Page, reportNumber);

            const radios = cm1Page.locator('.action-selector input[type="radio"]');
            await expect(radios).toHaveCount(3);
            const offered = await radios.evaluateAll((inputs) =>
                inputs.map((input) => (input as HTMLInputElement).value).sort(),
            );
            expect(offered).toEqual(["did_not_escape", "escalate", "escaped"]);

            // The options come from the same report details as the rate and the warning
            // history, so once they are offered those would be on the page too if they were sent.
            // Both are hidden from CMs until the report is escalated.
            await expect(cm1Page.locator(".escape-rate-badge")).toHaveCount(0);
            await expect(cm1Page.locator(".escape-rate-info")).toHaveCount(0);
            await expect(cm1Page.locator(".formal-warning-status")).toHaveCount(0);
            await expect(cm1Page.locator(".last-warning-info")).toHaveCount(0);

            // ========================================
            // Phase 2: All 3 CMs vote escaped
            // ========================================

            for (let i = 0; i < cmPages.length; i++) {
                const cmPage = cmPages[i];
                if (i > 0) {
                    await navigateToReport(cmPage, reportNumber);
                }
                await cmPage.locator('input[value="escaped"]').click();
                if (i === 0) {
                    // The game ended within seconds of its last move, which suggests the
                    // accused did not escape, so an "escaped" vote must say why.
                    await expect(cmPage.locator(".voter-note-required")).toBeVisible();
                    await expect(cmPage.getByRole("button", { name: /^Vote$/ })).toBeDisabled();
                }
                await fillVoterNote(cmPage);
                await submitReportVote(cmPage);
            }

            for (const ctx of cmContexts) {
                await ctx.close();
            }

            // ========================================
            // Phase 3: Reporter sees the acknowledgement
            // ========================================

            await reporterPage.goto("/");
            await expect(reporterPage.locator("div.AccountWarningAck")).toBeVisible({
                timeout: 15000,
            });
            await expect(
                reporterPage.locator("div.AccountWarningAck div.canned-message"),
            ).toHaveClass(/ack_informal_warn_escaper/);

            const ackOkButton = reporterPage
                .locator("div.AccountWarningAck")
                .locator("button.primary");
            await ackOkButton.click();
            await expect(ackOkButton).not.toBeVisible({ timeout: 3000 });

            // ========================================
            // Phase 4: The accused has an informal, non-blocking warning
            // ========================================

            await accusedPage.goto("/");
            await expect(accusedPage.locator(".AccountWarningInfo")).toBeVisible({
                timeout: 15000,
            });
            await expect(accusedPage.locator(".AccountWarningInfo .canned-message")).toHaveClass(
                /informal_warn_escaper/,
            );

            const infoOk = accusedPage.locator(".AccountWarningInfo button.primary");
            await infoOk.click();
            await expect(infoOk).not.toBeVisible();

            // No blocking (formal) warning dialog
            await expect(accusedPage.locator("div.AccountWarning")).not.toBeVisible();

            // ========================================
            // Phase 5: The game was not annulled
            // ========================================

            const game = await reporterPage.request.get(`/api/v1/games/${gameId}`);
            await expect(game).toBeOK();
            expect((await game.json()).annulled).toBe(false);

            await tracker.assertCountReturnedToInitial(reporterPage);
        },
        TIMEOUT_MS,
    );
};

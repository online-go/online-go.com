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

// cspell:words EAEE

/*
 * Tests that after escalating an escaping report, ALL the escalated voting options
 * are available — including both formal and informal warnings — regardless of
 * the accused's escape rate, and that the first-round "escaped" / "did not escape"
 * votes are not.
 *
 * This is a regression test for a bug where the frontend's escape-rate-based
 * filtering (which hides formal or informal options depending on rate) was
 * incorrectly applied to escalated reports, masking options that should be
 * available.
 *
 * Uses init_e2e data:
 * - E2E_CM_EAEE_V1 : CM who places initial vote then escalates
 * - E2E_CM_EAEE_V2 : CM who checks options after escalation
 *
 * Creates dynamically:
 * - accused user (reported for escaping) - created fresh each run
 * - other user (opponent) - created fresh each run
 * - game between them that ends by resignation
 *
 * Flow:
 * 1. Accused and other play a short game; other resigns
 * 2. Fresh reporter reports accused for escaping on that game
 * 3. CM V1 votes on the report (any option), then CM V1 escalates
 * 4. CM V2 navigates to the escalated report and verifies ALL escaping
 *    options are present (formal, informal, final warning, suspend, etc.)
 * 5. Reporter cancels the report to clean up
 */

import type { CreateContextOptions } from "@helpers";

import { BrowserContext, TestInfo } from "@playwright/test";

import {
    captureReportNumber,
    goToFinishedGameUrl,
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

import { playMoves, resignActiveGame } from "@helpers/game-utils";

import { expectOGSClickableByName } from "@helpers/matchers";
import { expect } from "@playwright/test";
import { fillVoterNote, submitReportVote, withReportCountTracking } from "@helpers/report-utils";

export const cmEscalatedEscapingAllOptionsTest = async (
    {
        createContext,
    }: { createContext: (options?: CreateContextOptions) => Promise<BrowserContext> },
    testInfo: TestInfo,
) => {
    // Create the accused (will be reported for escaping)
    const accusedUsername = newTestUsername("EAEEAcc"); // cspell:disable-line
    const { userPage: accusedPage } = await prepareNewUser(createContext, accusedUsername, "test");

    // Create the other player (opponent)
    const otherUsername = newTestUsername("EAEEOth"); // cspell:disable-line
    const { userPage: otherPage } = await prepareNewUser(createContext, otherUsername, "test");

    // Accused challenges the other player to a short game
    await createDirectChallenge(accusedPage, otherUsername, {
        ...defaultChallengeSettings,
        gameName: "E2E EAEE Game",
        boardSize: "9x9",
        speed: "live",
        timeControl: "byoyomi",
        mainTime: "300",
        timePerPeriod: "30",
        periods: "5",
    });

    // Other player accepts
    await acceptDirectChallenge(otherPage, accusedPage);

    // Wait for the game to start
    const goban = accusedPage.locator(".Goban[data-pointers-bound]");
    await goban.waitFor({ state: "visible" });

    // Play a few moves so the escaping report applicability check passes (needs >= 2 moves)
    const moves = ["D5", "E5", "D6", "E6", "D7", "E7", "D8", "E8"];
    await playMoves(accusedPage, otherPage, moves, "9x9", 0);

    // Other resigns — accused wins. This means the escaping applicability check
    // won't reject the report (it only rejects if the reported user resigned).
    await resignActiveGame(otherPage);

    // Capture the game URL for the reporter to navigate to
    const gameUrl = accusedPage.url();

    // Create the reporter
    const { userPage: reporterPage } = await prepareNewUser(
        createContext,
        newTestUsername("EAEERep"), // cspell:disable-line
        "test",
    );

    await withReportCountTracking(reporterPage, testInfo, async (tracker) => {
        // ========================================
        // Phase 0: Report the accused for escaping on the played game
        // ========================================

        await goToFinishedGameUrl(reporterPage, gameUrl);

        await reportUser(
            reporterPage,
            accusedUsername,
            "escaping",
            "E2E test - EAEE reporting escaping!",
        );

        await tracker.assertCountIncreasedBy(reporterPage, 1);

        const reportNumber = await captureReportNumber(reporterPage);

        // ========================================
        // Phase 1: CM V1 places an initial vote (any option)
        // ========================================

        const { seededCMPage: v1Page, seededCMContext: v1Context } = await setupSeededCM(
            createContext,
            "E2E_CM_EAEE_V1",
            reportNumber,
        );

        await expect(v1Page.getByText("E2E test - EAEE reporting escaping!")).toBeVisible();

        // Vote that the accused escaped
        await v1Page.locator('input[value="escaped"]').click();
        await fillVoterNote(v1Page);
        await submitReportVote(v1Page);

        await v1Context.close();

        // ========================================
        // Phase 2: CM V1 (new session) escalates the report
        // ========================================

        const { seededCMPage: escalatorPage, seededCMContext: escalatorContext } =
            await setupSeededCM(createContext, "E2E_CM_EAEE_V1", reportNumber);

        await expect(escalatorPage.getByText("E2E test - EAEE reporting escaping!")).toBeVisible();

        // Escalation is always the last radio option
        await escalatorPage.locator('.action-selector input[type="radio"]').last().click();
        await escalatorPage.locator("#escalation-note").fill("E2E test - EAEE escalation note");

        await submitReportVote(escalatorPage);

        await escalatorContext.close();

        // ========================================
        // Phase 3: CM V2 views the escalated report and verifies all options
        // ========================================

        const { seededCMPage: v2Page, seededCMContext: v2Context } = await setupSeededCM(
            createContext,
            "E2E_CM_EAEE_V2",
            reportNumber,
        );

        // Confirm escalation happened
        await expect(
            v2Page.getByText("Escalated due to VotingOutcome.VOTED_ESCALATION"),
        ).toBeVisible();

        // These are the escaping actions offered after escalation of a finished game.
        // Critically, both formal AND informal options must be present, whatever the
        // accused's escape rate: the bug was that escape-rate filtering hid some of
        // these on escalated reports.
        const expectedActions = [
            "annul_escaped",
            "warn_escaper",
            "informal_warn_escaper",
            "informal_warn_escaper_and_annul",
            "no_escaping",
            // not_escaping_cancel may or may not be present depending on reporter/loser status
            "final_warning_escaping",
            "final_warning_escaping_and_annul",
            "suspend_user",
            "suspend_user_and_annul",
            "annul_no_warning",
            "cancel_already_handled",
        ];

        for (const action of expectedActions) {
            const radio = v2Page.locator(`input[value="${action}"]`);
            await expect(radio).toBeVisible({
                timeout: 15000,
            });
        }

        // The simple first-round vote is not offered on an escalated report, and the
        // "call the game" options are not offered at all.
        const notOffered = [
            "escaped",
            "did_not_escape",
            "call_escaped_game_for_black",
            "call_escaped_game_for_white",
        ];
        for (const action of notOffered) {
            await expect(v2Page.locator(`input[value="${action}"]`)).toHaveCount(0);
        }

        // Verify "escalate" is NOT present (already escalated)
        const escalateRadio = v2Page.locator('input[value="escalate"]');
        await expect(escalateRadio).not.toBeVisible();

        await v2Context.close();

        // ========================================
        // Phase 4: Reporter cancels the report to clean up
        // ========================================

        // Navigate directly to the my_reports route — going via
        // /reports-center and clicking the sidebar tab is unreliable when
        // the page was previously on /reports-center/all/<id>.
        await reporterPage.goto("/reports-center/my_reports");

        const cancelButton = await expectOGSClickableByName(reporterPage, /Cancel$/);
        await cancelButton.click();

        await tracker.assertCountReturnedToInitial(reporterPage);
    });
};

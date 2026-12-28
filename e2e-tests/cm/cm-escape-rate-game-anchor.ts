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

// cspell:words ERGA

/*
 * Proves the escape-rate window is anchored to the reported game's completion
 * time, not the report's filing time. A game the player escaped AFTER the
 * reported game must not count toward the reported game's rate — even when its
 * own report is resolved first.
 *
 * Scenario:
 *  - Play game G (the game under inspection), but do not report it yet.
 *  - Play game H (ends after G), report it, 3 CMs vote escaped (a tolerable rate,
 *    so an informal warning) so H carries an escape warning and is fully resolved.
 *  - Only now report game G and leave it pending — so H ends after G but
 *    before G's report is filed.
 *  - View report G as a full moderator: CMs do not see the escape rate.
 *
 * Game-anchored (correct): G's window is games ended <= G.ended = {G}. H is
 *   excluded. Predictive display: "1 escapes in 1 games".
 * Report-anchored (old bug): G's window is {G, H}; H's warning counts, giving
 *   "2 escapes in 2 games".
 *
 * Uses init_e2e seeded CMs E2E_CM_ERGA_V1/V2/V3 (escaping power).
 */

import type { CreateContextOptions } from "@helpers";

import { BrowserContext, Page, TestInfo } from "@playwright/test";
import { expect } from "@playwright/test";

import {
    navigateToReport,
    newTestUsername,
    prepareNewUser,
    setupSeededCM,
    setupSeededModerator,
} from "@helpers/user-utils";

import { dismissWarningDialogs, withReportCountTracking } from "@helpers/report-utils";

import { playAndFinishGame, reportAndVote } from "./escape-rate-helpers";

const CM_VOTERS = ["E2E_CM_ERGA_V1", "E2E_CM_ERGA_V2", "E2E_CM_ERGA_V3"];

export const cmEscapeRateGameAnchorTest = async (
    {
        createContext,
    }: { createContext: (options?: CreateContextOptions) => Promise<BrowserContext> },
    testInfo: TestInfo,
) => {
    // @Slow: plays two sequential games with a 30 s post-game quiesce each
    // (so Game.ended commits before the next escaping report — otherwise
    // moderate.py rejects it HTTP 400) plus two CM-voted resolutions. The time
    // is cumulative setup, not flakiness; see e2e-tests/CLAUDE.md.
    const TIMEOUT_MS = 360 * 1000;

    const accusedUsername = newTestUsername("ERGAAcc"); // cspell:disable-line
    const { userPage: accusedPage } = await prepareNewUser(createContext, accusedUsername, "test");

    const reporterUsername = newTestUsername("ERGARep"); // cspell:disable-line
    const { userPage: reporterPage } = await prepareNewUser(
        createContext,
        reporterUsername,
        "test",
    );

    await withReportCountTracking(
        reporterPage,
        testInfo,
        async (tracker) => {
            const cmPages: Page[] = [];
            const cmContexts: BrowserContext[] = [];
            for (const cmUser of CM_VOTERS) {
                const { seededCMPage, seededCMContext } = await setupSeededCM(
                    createContext,
                    cmUser,
                );
                cmPages.push(seededCMPage);
                cmContexts.push(seededCMContext);
            }

            // Game G — the game whose escape-rate display we inspect. It ends
            // first, but its report is filed LAST (after game H resolves) so
            // that H ends after G yet before G's report — the one interval
            // where the report-anchored and game-anchored windows diverge.
            await playAndFinishGame(reporterPage, accusedPage, accusedUsername, 1);
            const gGameUrl = reporterPage.url();

            await accusedPage.goto("/");
            await dismissWarningDialogs(accusedPage);
            await dismissWarningDialogs(reporterPage);

            // Game H — ends AFTER G; reported and resolved as escaping so it
            // carries an escape warning. The game-anchored window (<= G.ended)
            // excludes H, but the old report-anchored window (< report.created)
            // would include it because H ends before G's report is filed. That
            // difference is what this test discriminates.
            await playAndFinishGame(reporterPage, accusedPage, accusedUsername, 2);
            await reportAndVote(reporterPage, cmPages, "escaped");

            await accusedPage.goto("/");
            await dismissWarningDialogs(accusedPage);
            await dismissWarningDialogs(reporterPage);

            // Report game G and resolve it by CM vote (rather than leaving it
            // pending and cancelling it): the window is anchored to G's
            // completion time whether the report is pending or resolved, so
            // this still discriminates, and the test never leaves an open
            // report on its normal path. Resolving as escaping puts a warning
            // on G, so under the game anchor G's window is {G} with 1 escape;
            // the old report anchor would include H too and show 2.
            await reporterPage.goto(gGameUrl);
            const reportG = await reportAndVote(reporterPage, cmPages, "escaped");

            await accusedPage.goto("/");
            await dismissWarningDialogs(accusedPage);
            await dismissWarningDialogs(reporterPage);

            // Inspect the resolved report G as a full moderator: the escape rate is
            // hidden from CMs.
            const { seededModeratorPage: moderatorPage, seededModeratorContext } =
                await setupSeededModerator(createContext);
            await navigateToReport(moderatorPage, reportG);

            const escapeRateInfo = moderatorPage.locator(".escape-rate-info");
            await expect(escapeRateInfo).toBeVisible({ timeout: 15000 });

            // Game-anchored: H (ended after G) is excluded, so G's window is
            // {G} alone -> "1 escapes in 1 games". The old report-anchored
            // window would include H (it ended before G's report was filed) and
            // show "2 escapes in 2 games".
            const detail = moderatorPage.locator(".escape-rate-detail");
            await expect(detail).toBeVisible();
            await expect(detail).toContainText(/1 escapes? in 1 games?/);
            await expect(detail).not.toContainText("2 escapes");

            await seededModeratorContext.close();
            for (const ctx of cmContexts) {
                await ctx.close();
            }

            await tracker.assertCountReturnedToInitial(reporterPage);
        },
        TIMEOUT_MS,
    );
};

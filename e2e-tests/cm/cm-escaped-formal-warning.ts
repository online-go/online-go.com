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

// cspell:words ERH

/*
 * Three "escaped" votes on a player over the escape-rate threshold, who has no
 * ACKNOWLEDGED escaping warning, give a formal warning: not an informal one, and not an
 * escalation. This is also the proof that an unacknowledged warning does not count: the
 * accused has an earlier WARN_ESCAPER that they never acknowledged, and the system still
 * issues a formal warning rather than escalating for a final warning.
 *
 * Uses init_e2e data (create_ERH_data):
 * - E2E_CM_ERH_ACC : accused with two earlier escapes (an informal warning and an
 *   unacknowledged formal warning) and ten games, so this is their third escape
 * - E2E_CM_ERH_REP : reporter, and the opponent in the games
 * - "E2E CM ERH Reported Game" : the game the reporter reports; the accused timed out
 * - E2E_CM_ERH_V1, E2E_CM_ERH_V2, E2E_CM_ERH_V3 : CMs with escaping power
 *
 * The test never acknowledges the accused's warnings, so it can run again without re-seeding.
 * The reported game is the same each run, and the server sends one formal warning per game,
 * so only the first run after seeding gives the accused a new warning. Each run proves the
 * formal-warning branch by the reporter's new ack_warned_escaper message: the informal branch
 * sends a different acknowledgement, and an escalation sends none.
 */

import type { CreateContextOptions } from "@helpers";

import { BrowserContext, TestInfo } from "@playwright/test";
import { expect } from "@playwright/test";

import {
    captureReportNumber,
    goToUsersFinishedGame,
    reportPlayerByColor,
    setupSeededCM,
    setupSeededUser,
} from "@helpers/user-utils";

import {
    dismissWarningDialogs,
    fillVoterNote,
    submitReportVote,
    withReportCountTracking,
} from "@helpers/report-utils";

import { readSystemMessages } from "./escape-rate-helpers";

const CM_VOTERS = ["E2E_CM_ERH_V1", "E2E_CM_ERH_V2", "E2E_CM_ERH_V3"];
const ACCUSED = "E2E_CM_ERH_ACC";
const REPORTER = "E2E_CM_ERH_REP";

export const cmEscapedFormalWarningTest = async (
    {
        createContext,
    }: { createContext: (options?: CreateContextOptions) => Promise<BrowserContext> },
    testInfo: TestInfo,
) => {
    const TIMEOUT_MS = 180 * 1000;

    const { userPage: reporterPage } = await setupSeededUser(createContext, REPORTER);
    await dismissWarningDialogs(reporterPage);

    await withReportCountTracking(
        reporterPage,
        testInfo,
        async (tracker) => {
            await goToUsersFinishedGame(reporterPage, REPORTER, "E2E CM ERH Reported Game");
            const gameId = reporterPage.url().match(/\/game\/(\d+)/)?.[1];
            expect(gameId, "Game id in the URL").toBeDefined();

            // The accused is black, and timed out
            await reportPlayerByColor(
                reporterPage,
                ".black",
                "escaping",
                "E2E test: player escaped this game (formal)",
            );
            await tracker.assertCountIncreasedBy(reporterPage, 1);
            const reportNumber = await captureReportNumber(reporterPage);

            const before = await readSystemMessages(createContext, ACCUSED);
            const reporterBefore = await readSystemMessages(createContext, REPORTER);
            // The seed gives the accused two earlier escapes, one an unacknowledged formal warning
            const earlierFormal = before.filter((m) => m.message_id === "warn_escaper");
            expect(earlierFormal.length).toBeGreaterThanOrEqual(1);
            expect(earlierFormal.some((m) => m.acknowledged === null)).toBe(true);
            expect(before.some((m) => m.acknowledged !== null)).toBe(false);
            const warnedForThisGameBefore = before.filter(
                (m) => m.message_id === "warn_escaper" && m.interpolation_data === gameId,
            );

            // Three CMs vote escaped
            for (const cmUser of CM_VOTERS) {
                const { seededCMPage, seededCMContext } = await setupSeededCM(
                    createContext,
                    cmUser,
                    reportNumber,
                );
                await expect(seededCMPage.locator(".escape-rate-badge")).toHaveCount(0);
                await seededCMPage.locator('input[value="escaped"]').click();
                await fillVoterNote(seededCMPage);
                await submitReportVote(seededCMPage);
                await seededCMContext.close();
            }

            // The accused has one formal warning for the reported game: new on the first run
            // after seeding, and not sent again on a later run
            const after = await readSystemMessages(createContext, ACCUSED);
            const warnedForThisGame = after.filter(
                (m) => m.message_id === "warn_escaper" && m.interpolation_data === gameId,
            );
            expect(warnedForThisGame, "Formal warning for the reported game").toHaveLength(1);
            if (warnedForThisGameBefore.length === 0) {
                expect(
                    before.map((m) => m.id),
                    "The formal warning is new",
                ).not.toContain(warnedForThisGame[0].id);
            } else {
                expect(warnedForThisGame).toEqual(warnedForThisGameBefore);
            }

            // The reporter got a new acknowledgement that the accused was formally warned
            const reporterBeforeIds = reporterBefore.map((m) => m.id);
            const newReporterMessages = (await readSystemMessages(createContext, REPORTER)).filter(
                (m) => !reporterBeforeIds.includes(m.id),
            );
            expect(
                newReporterMessages.map((m) => m.message_id),
                "New acknowledgement to the reporter",
            ).toEqual(["ack_warned_escaper"]);
            expect(
                after.some(
                    (m) =>
                        m.message_id === "informal_warn_escaper" && m.interpolation_data === gameId,
                ),
            ).toBe(false);

            // The reporter is told the accused was warned
            await reporterPage.goto("/");
            await expect(
                reporterPage.locator("div.AccountWarningAck div.canned-message"),
            ).toHaveClass(/ack_warned_escaper/);
            await dismissWarningDialogs(reporterPage);

            // The report is resolved, not escalated: an escalated report would stay open
            await tracker.assertCountReturnedToInitial(reporterPage);

            // The game is not annulled
            const game = await reporterPage.request.get(`/api/v1/games/${gameId}`);
            await expect(game).toBeOK();
            expect((await game.json()).annulled).toBe(false);
        },
        TIMEOUT_MS,
    );
};

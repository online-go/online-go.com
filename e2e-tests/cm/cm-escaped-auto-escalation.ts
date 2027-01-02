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

// cspell:words AUTOESC

/*
 * Three "escaped" votes on a player over the escape-rate threshold who HAS acknowledged a
 * formal warning do not send a warning: the system escalates the report for a final
 * warning, and sends nothing to the accused or the reporter. A CM with the SUSPEND power
 * then sees the escalation note, the escape rate, and the final-warning options.
 *
 * Uses init_e2e data (create_AUTOESC_data):
 * - E2E_CM_AUTOESC_ACC : accused with two earlier escapes (an informal warning and an
 *   ACKNOWLEDGED formal warning) and ten games, so this is their third escape
 * - E2E_CM_AUTOESC_REP : reporter, and the opponent in the games
 * - "E2E CM AUTOESC Reported Game" : the game the reporter reports; the accused timed out
 * - E2E_CM_AUTOESC_V1, V2, V3 : CMs with escaping power
 * - E2E_CM_AUTOESC_SUSPEND : CM with escaping and suspend power
 *
 * The reporter cancels the escalated report at the end, so the test can run again
 * without re-seeding.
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
import { cancelOwnReport } from "@helpers/malicious-report-utils";

import { readSystemMessages } from "./escape-rate-helpers";

const CM_VOTERS = ["E2E_CM_AUTOESC_V1", "E2E_CM_AUTOESC_V2", "E2E_CM_AUTOESC_V3"];
const SUSPEND_CM = "E2E_CM_AUTOESC_SUSPEND";
const ACCUSED = "E2E_CM_AUTOESC_ACC";
const REPORTER = "E2E_CM_AUTOESC_REP";

export const cmEscapedAutoEscalationTest = async (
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
            await goToUsersFinishedGame(reporterPage, REPORTER, "E2E CM AUTOESC Reported Game");

            await reportPlayerByColor(
                reporterPage,
                ".black",
                "escaping",
                "E2E test: player escaped this game (auto escalation)",
            );
            await tracker.assertCountIncreasedBy(reporterPage, 1);
            const reportNumber = await captureReportNumber(reporterPage);

            const accusedBefore = await readSystemMessages(createContext, ACCUSED);
            const reporterBefore = await readSystemMessages(createContext, REPORTER);
            expect(
                accusedBefore.some((m) => m.message_id === "warn_escaper" && m.acknowledged),
                "The seeded formal warning is acknowledged",
            ).toBe(true);

            // Three CMs vote escaped
            for (const cmUser of CM_VOTERS) {
                const { seededCMPage, seededCMContext } = await setupSeededCM(
                    createContext,
                    cmUser,
                    reportNumber,
                );
                await seededCMPage.locator('input[value="escaped"]').click();
                await fillVoterNote(seededCMPage);
                await submitReportVote(seededCMPage);
                await seededCMContext.close();
            }

            // A CM with the SUSPEND power sees the report, escalated by the system
            const { seededCMPage: suspendPage, seededCMContext: suspendContext } =
                await setupSeededCM(createContext, SUSPEND_CM, reportNumber);

            const escalatorNote = suspendPage
                .locator(".notes")
                .filter({ hasText: "Escalator's note:" });
            await expect(escalatorNote).toContainText(
                "Automatic escalation: due for final warning",
            );

            // The rate is visible once the report is escalated, and is over the threshold
            await expect(suspendPage.locator(".escape-rate-badge.escaping-too-much")).toBeVisible();
            await expect(suspendPage.locator(".formal-warning-status")).toBeVisible();
            await expect(suspendPage.locator(".last-warning-info")).toBeVisible();

            // The escalated options include a final warning and suspension, not the simple vote
            await expect(
                suspendPage.locator('input[value="final_warning_escaping"]'),
            ).toBeVisible();
            await expect(suspendPage.locator('input[value="suspend_user"]')).toBeVisible();
            await expect(suspendPage.locator('input[value="escaped"]')).toHaveCount(0);
            await expect(suspendPage.locator('input[value="did_not_escape"]')).toHaveCount(0);
            await suspendContext.close();

            // No message went to the accused or to the reporter
            expect(await readSystemMessages(createContext, ACCUSED)).toEqual(accusedBefore);
            expect(await readSystemMessages(createContext, REPORTER)).toEqual(reporterBefore);

            // The report is still open, since it is escalated
            await tracker.assertCountIncreasedBy(reporterPage, 1);

            await cancelOwnReport(reporterPage, reportNumber);
            await tracker.assertCountReturnedToInitial(reporterPage);
        },
        TIMEOUT_MS,
    );
};

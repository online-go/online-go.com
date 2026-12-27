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
            // The seed gives the accused two earlier escapes, one an unacknowledged formal warning
            const earlierFormal = before.filter((m) => m.message_id === "warn_escaper");
            expect(earlierFormal.length).toBeGreaterThanOrEqual(1);
            expect(earlierFormal.some((m) => m.acknowledged === null)).toBe(true);
            expect(before.some((m) => m.acknowledged !== null)).toBe(false);

            // Three CMs vote escaped
            for (const cmUser of CM_VOTERS) {
                const { seededCMPage, seededCMContext } = await setupSeededCM(
                    createContext,
                    cmUser,
                    reportNumber,
                );
                await expect(seededCMPage.locator(".escape-rate-badge")).toHaveCount(0);
                await seededCMPage.locator('input[value="escaped"]').click();
                await submitReportVote(seededCMPage);
                await seededCMContext.close();
            }

            // The accused got a formal warning for the reported game
            const after = await readSystemMessages(createContext, ACCUSED);
            expect(
                after.filter(
                    (m) => m.message_id === "warn_escaper" && m.interpolation_data === gameId,
                ),
                "Formal warning for the reported game",
            ).toHaveLength(1);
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

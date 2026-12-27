// cspell:words EQD

/*
 * A CM's queue shows every pending escaping report against the same accused. It used to
 * show one at a time, so that the earlier escape was decided before the next was judged.
 *
 * Uses init_e2e data:
 * - E2E_CM_EQD_V1 : CM with escaping power, who looks at the queue
 *
 * Creates dynamically:
 * - accused and reporter users - created fresh each run
 * - 2 games between them, each reported for escaping and left pending
 */

import type { CreateContextOptions } from "@helpers";

import { BrowserContext, TestInfo } from "@playwright/test";
import { expect } from "@playwright/test";

import {
    captureReportNumber,
    newTestUsername,
    prepareNewUser,
    reportPlayerByColor,
    setupSeededCM,
} from "@helpers/user-utils";
import { waitForGameViewReady } from "@helpers/game-utils";
import { cancelOwnReport } from "@helpers/malicious-report-utils";
import { IncidentReportCountTracker, withReportCountTracking } from "@helpers/report-utils";

import { playAndFinishGame } from "./escape-rate-helpers";

export const cmEscapingQueueNotSerialisedTest = async (
    {
        createContext,
    }: { createContext: (options?: CreateContextOptions) => Promise<BrowserContext> },
    testInfo: TestInfo,
) => {
    const TIMEOUT_MS = 240 * 1000;

    const accusedUsername = newTestUsername("EQDAcc"); // cspell:disable-line
    const { userPage: accusedPage } = await prepareNewUser(createContext, accusedUsername, "test");

    const { userPage: reporterPage } = await prepareNewUser(
        createContext,
        newTestUsername("EQDRep"), // cspell:disable-line
        "test",
    );

    await withReportCountTracking(
        reporterPage,
        testInfo,
        async (tracker) => {
            const reportNumbers: string[] = [];
            for (let game = 1; game <= 2; game++) {
                await playAndFinishGame(reporterPage, accusedPage, accusedUsername, game);
                await waitForGameViewReady(reporterPage);
                await reportPlayerByColor(
                    reporterPage,
                    ".black",
                    "escaping",
                    `E2E test: player escaped game ${game}`,
                );
                await tracker.assertCountIncreasedBy(reporterPage, game);
                reportNumbers.push(await captureReportNumber(reporterPage));
            }
            expect(new Set(reportNumbers).size).toBe(2);

            // Both reports against the one accused are in the CM's queue
            const { seededCMPage: cmPage, seededCMContext: cmContext } = await setupSeededCM(
                createContext,
                "E2E_CM_EQD_V1",
            );
            await cmPage.goto("/reports-center");
            await expect(cmPage.locator("#ReportsCenterCategoryList")).toBeVisible();
            await new IncidentReportCountTracker().waitForReportsLoaded(cmPage);

            // The report selector lists the queue. Its labels show the last three digits of the id.
            await cmPage.locator("#ReportsCenterSelectReport").click();
            const queue = cmPage.locator(".ogs-react-select__menu");
            for (const reportNumber of reportNumbers) {
                await expect(
                    queue.getByText(`R${reportNumber.slice(-3)}`, { exact: true }),
                    `Report ${reportNumber} is in the queue`,
                ).toBeVisible({ timeout: 15000 });
            }
            await cmContext.close();

            for (const reportNumber of reportNumbers) {
                await cancelOwnReport(reporterPage, reportNumber);
            }
            await tracker.assertCountReturnedToInitial(reporterPage);
        },
        TIMEOUT_MS,
    );
};

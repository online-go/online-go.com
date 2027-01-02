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

import { fillVoterNote, submitReportVote } from "@helpers/report-utils";
import { randomUUID } from "node:crypto";
import { BrowserContext, expect, Page } from "@playwright/test";
import type { CreateContextOptions } from "@helpers";
import {
    acceptDirectChallenge,
    createDirectChallenge,
    defaultChallengeSettings,
} from "@helpers/challenge-utils";
import { passAndScoreGame, playMoves, waitForGameViewReady } from "@helpers/game-utils";
import {
    captureReportNumber,
    generateUniqueTestIPv6,
    navigateToReport,
    reportPlayerByColor,
} from "@helpers/user-utils";

/**
 * Play a 9x9 game between reporter (white) and accused (black),
 * ending by pass+accept. Returns the game URL.
 *
 * Reporter plays white deliberately: ranked challenges (the default here) disable
 * custom komi entirely, so automatic komi's default advantage to white is
 * unavoidable. With only a handful of symmetric center stones and no captures,
 * that advantage decides the game — putting the accused on black instead of white
 * means the accused loses on komi rather than winning, which escaping.not_winner
 * now requires for the report below to be filed at all.
 */
export async function playAndFinishGame(
    reporterPage: Page,
    accusedPage: Page,
    accusedUsername: string,
    gameIndex: number,
): Promise<void> {
    // This fixture tests report history; browser speed must not decide the outcome.
    await createDirectChallenge(reporterPage, accusedUsername, {
        ...defaultChallengeSettings,
        gameName: `E2E ERH Game ${gameIndex}`,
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

    // Play a few moves (need >= 2 for escaping report applicability). playMoves takes
    // (black, white) positionally — accused is black here, reporter is white.
    await playMoves(accusedPage, reporterPage, ["D5", "E5", "D6", "E6"], "9x9");

    await passAndScoreGame(accusedPage, reporterPage);
}

/**
 * File an escaping report on the current game page, then have 3 CMs
 * vote the specified action to resolve it. Returns the report number so
 * the caller can navigate back to verify resolved-report behaviour.
 */
export async function reportAndVote(
    reporterPage: Page,
    cmPages: Page[],
    voteAction: string,
): Promise<string> {
    // Wait for the post-game view to settle (PlayerCard avatars, AIReview)
    // before opening PlayerDetails.
    await waitForGameViewReady(reporterPage);

    // Report the accused (black) for escaping
    await reportPlayerByColor(
        reporterPage,
        ".black",
        "escaping",
        "E2E test: player escaped this game",
    );

    const reportNumber = await captureReportNumber(reporterPage);

    // 3 CMs vote to reach consensus
    for (const cmPage of cmPages) {
        await navigateToReport(cmPage, reportNumber);
        await cmPage.locator(`input[value="${voteAction}"]`).click();
        await fillVoterNote(cmPage);
        await submitReportVote(cmPage);
    }

    return reportNumber;
}

export interface SystemMessage {
    id: number;
    message_id: string;
    interpolation_data: string;
    acknowledged: string | null;
}

/**
 * Read every system message a seeded player has, acknowledged or not, without
 * acknowledging anything. This is a read-only check of persisted state: it signs in
 * through the API and never opens a page, so a pending warning dialog cannot get in the way.
 */
export async function readSystemMessages(
    createContext: (options?: CreateContextOptions) => Promise<BrowserContext>,
    username: string,
): Promise<SystemMessage[]> {
    const context = await createContext({
        extraHTTPHeaders: { "X-Forwarded-For": generateUniqueTestIPv6() },
    });
    try {
        const login = await context.request.post("/api/v0/login", {
            data: { username, password: "test", ebi: randomUUID(), timezone: "UTC" },
        });
        await expect(login, `Log in fixture account ${username}`).toBeOK();
        const response = await context.request.get("/api/v1/me/warning_system_messages");
        await expect(response).toBeOK();
        return (await response.json()) as SystemMessage[];
    } finally {
        await context.close();
    }
}

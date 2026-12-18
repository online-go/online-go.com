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

import { BonusResponse, EndlessStats, ResultResponse } from "@/lib/endless_puzzles";
import { ANIMATION_MS } from "./useChangeAnimation";
import {
    NO_PLAYER_STATS,
    PlayerStats,
    PlayerStatsAction,
    playerStatsReducer,
} from "./usePlayerStats";

const STATS: EndlessStats = { points: 100, run: 4, best_run: 12, daily_solves: 2 };

const MISS = {
    type: "result",
    at: 1000,
    response: {
        outcome: "failed",
        rating_before: 1500,
        rating_after: 1488,
        deviation_after: 60,
        points: {
            base: 0,
            run_bonus: 0,
            speed_bonus: 0,
            best_run_bonus: 0,
            calibration_bonus: 0,
            daily_bonus: 0,
            total: 0,
        },
        stats: { ...STATS, run: 0 },
    } satisfies ResultResponse,
} satisfies PlayerStatsAction;

function bonus(
    kind: "retry_bonus" | "stars_bonus",
    earned: number,
    points: number,
    at: number,
): PlayerStatsAction {
    const response: BonusResponse = {
        points: { [kind]: earned, total: earned },
        stats: { ...STATS, run: 0, points },
    };
    return { type: "bonus", response, at };
}

function play(...actions: PlayerStatsAction[]): PlayerStats {
    const puzzle = { rating: 1500, deviation: 90, stats: STATS };
    return [{ type: "puzzle", response: puzzle } as const, ...actions].reduce(
        playerStatsReducer,
        NO_PLAYER_STATS,
    );
}

const LATER = MISS.at + ANIMATION_MS;

test("a retry after a miss counts up only the points", () => {
    const state = play(MISS, bonus("retry_bonus", 10, 110, LATER));

    expect(state.stats).toEqual({ ...STATS, run: 0, points: 110 });
    expect(state.rating).toEqual({ rating: 1488, deviation: 60 });
    expect(state.change).toMatchObject({ rating: -12, runBefore: 4, startedAt: MISS.at });
    expect(state.change?.points).toEqual({
        earned: 10,
        counting: 10,
        startedAt: LATER,
        bonuses: [{ kind: "retry_bonus", points: 10, at: LATER }],
    });
});

test("stars after a solve join its base points, each once", () => {
    const solve: PlayerStatsAction = {
        type: "result",
        at: MISS.at,
        response: {
            outcome: "solved",
            rating_before: 1500,
            rating_after: 1512,
            points: { base: 15, run_bonus: 0, daily_bonus: 0, total: 15 },
            stats: { ...STATS, run: 5, points: 115 },
        },
    };
    const stars = bonus("stars_bonus", 5, 120, LATER);

    expect(play(solve, stars, stars).change?.points).toEqual({
        earned: 20,
        counting: 5,
        startedAt: LATER,
        bonuses: [
            { kind: "base", points: 15, at: MISS.at },
            { kind: "stars_bonus", points: 5, at: LATER },
        ],
    });
});

test("replies to a retry and to stars that cross lose no points and keep the newer total", () => {
    const state = play(
        MISS,
        bonus("stars_bonus", 5, 115, LATER),
        bonus("retry_bonus", 10, 110, LATER + 100),
    );

    expect(state.stats?.points).toBe(115);
    expect(state.change?.points).toMatchObject({ earned: 15, counting: 5, startedAt: LATER });
    expect(state.change?.points.bonuses.map(({ kind }) => kind)).toEqual([
        "stars_bonus",
        "retry_bonus",
    ]);
});

test("a bonus of 0 or one that came before adds nothing, but its totals count", () => {
    const first = bonus("stars_bonus", 5, 105, LATER);
    const shown = play(MISS, first);

    expect(play(MISS, first, first).change).toEqual(shown.change);
    const changed = play(MISS, first, bonus("stars_bonus", 0, 120, LATER + 100));
    expect(changed.change).toEqual(shown.change);
    expect(changed.stats?.points).toBe(120);
});

test("a casual reply to stars changes nothing", () => {
    expect(play(MISS, { type: "bonus", response: {}, at: LATER })).toEqual(play(MISS));
});

test("the totals of an older request do not replace newer ones", () => {
    const state = play(MISS, bonus("retry_bonus", 10, 110, LATER), { type: "clear" });
    const response = { rating: 1488, deviation: 60, stats: { ...STATS, run: 0 } };

    expect(playerStatsReducer(state, { type: "puzzle", response }).stats?.points).toBe(110);
    expect(playerStatsReducer(state, { type: "totals", stats: STATS }).stats?.points).toBe(110);
});

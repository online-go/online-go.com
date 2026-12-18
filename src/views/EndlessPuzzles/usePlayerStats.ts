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

import * as React from "react";
import {
    BonusResponse,
    EndlessBonusKind,
    EndlessStats,
    newerStats,
    resultBonuses,
    ResultResponse,
    runMultiplier,
} from "@/lib/endless_puzzles";
import { EndlessStatsChange } from "./EndlessPuzzleStats";
import { ANIMATION_MS } from "./useChangeAnimation";

/** The player's puzzle rating and deviation, in rating points. */
interface Rating {
    rating: number;
    deviation: number;
}

interface PuzzleTotals extends Rating {
    stats?: EndlessStats;
}

export interface PlayerStats {
    /** Null until a response gives the rating. */
    rating: Rating | null;
    stats: EndlessStats | null;
    /** Set from a rated result until the next puzzle, for the stats row to show the changes. */
    change: EndlessStatsChange | null;
}

/** `at` is when the reply came, as a `performance.now()` time. */
export type PlayerStatsAction =
    | { type: "puzzle"; response: PuzzleTotals }
    | { type: "result"; response: ResultResponse; at: number }
    | { type: "bonus"; response: BonusResponse; at: number }
    | { type: "totals"; stats: EndlessStats }
    | { type: "clear" };

export const NO_PLAYER_STATS: PlayerStats = { rating: null, stats: null, change: null };

/** Takes the totals of a reply, unless those shown are newer. */
function withTotals(state: PlayerStats, stats: EndlessStats | undefined): PlayerStats {
    return stats ? { ...state, stats: newerStats(state.stats, stats) } : state;
}

/**
 * How much of `earned` is new in the totals shown. It is less than `earned` when the reply to
 * a later request came first, with totals that already have these points.
 */
function newPoints(before: PlayerStats, after: PlayerStats, earned: number): number {
    if (!after.stats || after.stats === before.stats) {
        return 0;
    }
    return before.stats ? Math.min(earned, after.stats.points - before.stats.points) : earned;
}

function applyResult(state: PlayerStats, response: ResultResponse, at: number): PlayerStats {
    const { rating_before, rating_after, deviation_after } = response;
    if (response.casual || rating_before === undefined || rating_after === undefined) {
        return state;
    }
    const next = withTotals(state, response.stats);
    const earned = response.points?.total ?? 0;
    return {
        ...next,
        rating: state.rating && {
            rating: rating_after,
            deviation: deviation_after ?? state.rating.deviation,
        },
        change: {
            points: {
                earned,
                counting: newPoints(state, next, earned),
                startedAt: at,
                bonuses: resultBonuses(response.points).map((bonus) => ({ ...bonus, at })),
            },
            rating: Math.round(rating_after) - Math.round(rating_before),
            runBefore: state.stats?.run ?? 0,
            multiplier: runMultiplier(response),
            startedAt: at,
        },
    };
}

/**
 * Adds a bonus earned after the result to the change on screen. Only the points count again.
 * A bonus that comes while they count joins that count.
 */
function applyBonus(state: PlayerStats, response: BonusResponse, at: number): PlayerStats {
    const next = withTotals(state, response.stats);
    const kind: EndlessBonusKind = response.points?.retry_bonus ? "retry_bonus" : "stars_bonus";
    const earned = response.points?.[kind] ?? 0;
    const { change } = state;
    if (!change || earned <= 0 || change.points.bonuses.some((bonus) => bonus.kind === kind)) {
        return next;
    }
    const { points } = change;
    const joins = at - points.startedAt < ANIMATION_MS;
    return {
        ...next,
        change: {
            ...change,
            points: {
                earned: points.earned + earned,
                counting: newPoints(state, next, earned) + (joins ? points.counting : 0),
                startedAt: joins ? points.startedAt : at,
                bonuses: [...points.bonuses, { kind, points: earned, at }],
            },
        },
    };
}

export function playerStatsReducer(state: PlayerStats, action: PlayerStatsAction): PlayerStats {
    switch (action.type) {
        case "puzzle": {
            const { rating, deviation, stats } = action.response;
            return { ...withTotals(state, stats), rating: { rating, deviation } };
        }
        case "result":
            return applyResult(state, action.response, action.at);
        case "bonus":
            return applyBonus(state, action.response, action.at);
        case "totals":
            return withTotals(state, action.stats);
        case "clear":
            return { ...state, change: null };
    }
}

/**
 * The player's rating and points totals on the endless puzzle page, and the changes of the
 * last rated result.
 */
export function usePlayerStats() {
    const [state, dispatch] = React.useReducer(playerStatsReducer, NO_PLAYER_STATS);

    const actions = React.useMemo(
        () => ({
            /** Takes the rating and the totals that come with a puzzle. */
            setFromPuzzle: (response: PuzzleTotals) => dispatch({ type: "puzzle", response }),
            /** Takes the new rating and totals of a result, and shows the changes, if it was rated. */
            setFromResult: (response: ResultResponse) =>
                dispatch({ type: "result", response, at: performance.now() }),
            /** Takes the reply to a retry or to stars, for the puzzle shown, and shows its bonus. */
            addBonus: (response: BonusResponse) =>
                dispatch({ type: "bonus", response, at: performance.now() }),
            /** Takes only the totals, from a reply for a puzzle that is no longer shown. */
            setTotals: (stats: EndlessStats) => dispatch({ type: "totals", stats }),
            clearChange: () => dispatch({ type: "clear" }),
        }),
        [],
    );

    return { ...state, ...actions };
}

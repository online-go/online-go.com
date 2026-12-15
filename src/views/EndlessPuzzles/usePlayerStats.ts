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
import { EndlessStats, ResultResponse } from "@/lib/endless_puzzles";
import { EndlessStatsChange } from "./EndlessPuzzleStats";

/** The player's puzzle rating and deviation, in rating points. */
interface Rating {
    rating: number;
    deviation: number;
}

/**
 * The player's rating and points totals on the endless puzzle page, and the changes of the
 * last rated result.
 */
export function usePlayerStats() {
    /** Null until a response gives the rating. */
    const [rating, setRating] = React.useState<Rating | null>(null);
    const [stats, setStats] = React.useState<EndlessStats | null>(null);
    const statsRef = React.useRef(stats);
    statsRef.current = stats;
    /** Set from a rated result until the next puzzle, for the stats row to show the changes. */
    const [change, setChange] = React.useState<EndlessStatsChange | null>(null);

    /** Takes the rating and the totals that come with a puzzle. */
    const setFromPuzzle = React.useCallback(
        (response: { rating: number; deviation: number; stats?: EndlessStats }) => {
            setRating({ rating: response.rating, deviation: response.deviation });
            if (response.stats) {
                setStats(response.stats);
            }
        },
        [],
    );

    /** Takes the new rating and totals of a result, and shows the changes, if it was rated. */
    const setFromResult = React.useCallback((response: ResultResponse) => {
        const { rating_before, rating_after, deviation_after } = response;
        if (response.casual || rating_before === undefined || rating_after === undefined) {
            return;
        }
        setRating(
            (r) =>
                r && {
                    rating: rating_after,
                    deviation: deviation_after ?? r.deviation,
                },
        );
        if (response.stats) {
            setStats(response.stats);
        }
        setChange({
            points: response.points?.total ?? 0,
            rating: Math.round(rating_after) - Math.round(rating_before),
            runBefore: statsRef.current?.run ?? 0,
            startedAt: performance.now(),
        });
    }, []);

    const clearChange = React.useCallback(() => setChange(null), []);

    return { rating, stats, change, setFromPuzzle, setFromResult, clearChange };
}

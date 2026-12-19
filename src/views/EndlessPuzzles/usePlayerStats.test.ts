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

import { act, renderHook } from "@testing-library/react";
import { EndlessStats, ResultResponse } from "@/lib/endless_puzzles";
import { ANIMATION_MS } from "./useChangeAnimation";
import { usePlayerStats } from "./usePlayerStats";

const STATS: EndlessStats = { points: 100, run: 4 };
const MISS: ResultResponse = {
    outcome: "failed",
    rating_before: 1500,
    rating_after: 1488,
    deviation_after: 60,
    stats: { ...STATS, run: 0 },
};

let player: { current: ReturnType<typeof usePlayerStats> };

function addBonus(points: { retry_bonus?: number; stars_bonus?: number }, total: number) {
    const earned = points.retry_bonus ?? points.stars_bonus ?? 0;
    const stats = { points: total, run: 0 };
    act(() => player.current.addBonus({ points: { ...points, total: earned }, stats }));
}

/** When the result came, and when its animation ended. */
let startedAt: number;
let later: number;

beforeEach(() => {
    jest.useFakeTimers();
    player = renderHook(usePlayerStats).result;
    startedAt = performance.now();
    act(() => player.current.setFromPuzzle({ rating: 1500, deviation: 90, stats: STATS }));
    act(() => player.current.setFromResult(MISS));
    jest.advanceTimersByTime(ANIMATION_MS);
    later = performance.now();
});

afterEach(() => {
    jest.useRealTimers();
});

test("a retry after a miss counts up only the points", () => {
    addBonus({ retry_bonus: 10 }, 110);

    expect(player.current).toMatchObject({
        stats: { points: 110, run: 0 },
        rating: { rating: 1488, deviation: 60 },
        change: { rating: -12, runBefore: 4, startedAt },
    });
    expect(player.current.change?.points).toEqual({
        earned: 10,
        counting: 10,
        startedAt: later,
        bonuses: [{ kind: "retry_bonus", points: 10, at: later }],
    });
});

test("replies to a retry and to stars that cross lose no points and keep the newer total", () => {
    addBonus({ stars_bonus: 5 }, 115);
    jest.advanceTimersByTime(100);
    addBonus({ retry_bonus: 10 }, 110);

    expect(player.current.stats?.points).toBe(115);
    expect(player.current.change?.points).toEqual({
        earned: 15,
        counting: 5,
        startedAt: later,
        bonuses: [
            { kind: "stars_bonus", points: 5, at: later },
            { kind: "retry_bonus", points: 10, at: later + 100 },
        ],
    });
});

test("a bonus of 0 or one that came before adds nothing, but its totals count", () => {
    addBonus({ stars_bonus: 5 }, 105);
    const { change } = player.current;

    addBonus({ stars_bonus: 5 }, 105);
    expect(player.current.change).toEqual(change);
    addBonus({ stars_bonus: 0 }, 120);
    expect(player.current.change).toEqual(change);
    expect(player.current.stats?.points).toBe(120);
});

test("casual replies change nothing", () => {
    const { rating, stats, change } = player.current;

    act(() => player.current.setFromResult({ outcome: "solved", casual: true }));
    act(() => player.current.addBonus({}));
    expect(player.current).toMatchObject({ rating, stats, change });
});

test("the totals of an older request do not replace newer ones", () => {
    addBonus({ retry_bonus: 10 }, 110);
    act(() => player.current.setFromPuzzle({ rating: 1488, deviation: 60, stats: MISS.stats }));
    expect(player.current.stats?.points).toBe(110);
    act(() => player.current.setTotals(STATS));
    expect(player.current.stats?.points).toBe(110);
});

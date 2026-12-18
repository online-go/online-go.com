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
import { act, cleanup, render, screen } from "@testing-library/react";
import { EndlessBonus, EndlessStats } from "@/lib/endless_puzzles";
import { EndlessPuzzleStats, EndlessStatsChange } from "./EndlessPuzzleStats";
import { ANIMATION_MS, APPEAR_MS, COUNT_MS } from "./useChangeAnimation";
import { playerStatsReducer } from "./usePlayerStats";

const BEFORE: EndlessStats = { points: 1284, run: 4, best_run: 12, daily_solves: 2 };
const AFTER: EndlessStats = { points: 1305, run: 5, best_run: 12, daily_solves: 3 };

function show(stats: EndlessStats, rating: number, change: EndlessStatsChange | null) {
    return <EndlessPuzzleStats stats={stats} rating={rating} deviation={60} change={change} />;
}

/** The change of a result that came now. */
function changeOf(
    points: number,
    rating: number,
    runBefore: number,
    extra: { multiplier?: number; bonuses?: EndlessBonus[] } = {},
): EndlessStatsChange {
    const at = performance.now();
    return {
        points: {
            earned: points,
            counting: points,
            startedAt: at,
            bonuses: (extra.bonuses ?? []).map((bonus) => ({ ...bonus, at })),
        },
        rating,
        runBefore,
        multiplier: extra.multiplier ?? null,
        startedAt: at,
    };
}

function bonuses() {
    return screen.queryAllByRole("listitem").map((item) => ({
        text: item.textContent,
        appearing: item.classList.contains("appearing"),
    }));
}

function row() {
    const el = document.querySelector(".EndlessPuzzleStats") as HTMLElement;
    return {
        points: el.querySelector(".points")?.firstChild?.textContent,
        rating: el.querySelector(".rating")?.lastChild?.textContent,
        deltas: Array.from(el.querySelectorAll(".delta")).map((d) => ({
            text: d.textContent,
            className: d.className,
        })),
        streak: el.querySelector(".streak"),
    };
}

function advance(ms: number) {
    act(() => {
        jest.advanceTimersByTime(ms);
    });
}

beforeEach(() => {
    jest.useFakeTimers();
});

afterEach(() => {
    jest.useRealTimers();
});

test("the change appears first, then the numbers count, and the change stays after", () => {
    const { rerender } = render(show(BEFORE, 1500, null));
    expect(row().deltas).toEqual([]);

    const change = changeOf(21, 12, 4);
    rerender(show(AFTER, 1512, change));

    expect(row().points).toBe("1,284");
    expect(row().rating).toBe("1500");
    expect(row().deltas).toEqual([
        { text: "+21", className: "delta up appearing" },
        { text: "+12", className: "delta up appearing" },
    ]);
    expect(row().streak).toHaveTextContent("4");

    advance(APPEAR_MS + COUNT_MS / 2);
    const counting = Number(row().rating);
    expect(counting).toBeGreaterThan(1500);
    expect(counting).toBeLessThan(1512);
    expect(row().streak).toHaveTextContent("5");

    advance(COUNT_MS);
    expect(row().points).toBe("1,305");
    expect(row().rating).toBe("1512");
    expect(row().deltas).toEqual([
        { text: "+21", className: "delta up" },
        { text: "+12", className: "delta up" },
    ]);
    expect(row().streak).toHaveTextContent("5");
});

test("a panel that mounts again after the animation shows the end, with no new count", () => {
    const change = changeOf(21, 12, 4);
    const { unmount } = render(show(AFTER, 1512, change));
    advance(APPEAR_MS + COUNT_MS + 100);
    unmount();

    render(show(AFTER, 1512, change));

    expect(row().rating).toBe("1512");
    expect(row().deltas.map((d) => d.className)).toEqual(["delta up", "delta up"]);
});

test("a miss shows the rating going down, and the run goes away when the count starts", () => {
    const change = changeOf(0, -12, 4);
    render(show({ ...BEFORE, run: 0 }, 1488, change));

    expect(row().deltas).toEqual([{ text: "−12", className: "delta down appearing" }]);
    expect(row().streak).toHaveTextContent("4");
    expect(row().streak).not.toHaveClass("leaving");

    advance(APPEAR_MS + 10);
    expect(row().streak).toHaveClass("leaving");

    advance(COUNT_MS);
    expect(row().streak).toBeNull();
    expect(row().rating).toBe("1488");
});

test("the first solve of a run shows the flame when the count starts", () => {
    const change = changeOf(15, 12, 0);
    render(show({ ...AFTER, run: 1 }, 1512, change));

    expect(row().streak).toBeNull();

    advance(APPEAR_MS + 10);
    expect(row().streak).toHaveTextContent("1");
    expect(row().streak).toHaveClass("appearing");
    expect(row().streak?.querySelector(".fa-fire")).not.toBeNull();
});

test("the bonuses come with the change in the points, and the multiplier with the new run", () => {
    const list: EndlessBonus[] = [
        { kind: "run_bonus", points: 30 },
        { kind: "speed_bonus", points: 8 },
    ];
    const { rerender } = render(show(BEFORE, 1500, null));
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    const change = changeOf(53, 12, 4, { multiplier: 6, bonuses: list });
    rerender(show(AFTER, 1512, change));

    expect(screen.getByRole("status")).toBe(status);
    expect(bonuses()).toEqual([
        { text: "Streak +30", appearing: true },
        { text: "Speed +8", appearing: true },
    ]);
    expect(row().streak).toHaveTextContent(/^4$/);

    advance(APPEAR_MS + 10);
    expect(bonuses().some((bonus) => bonus.appearing)).toBe(false);
    expect(row().streak).toHaveTextContent(/^5×6$/);
    expect(row().streak).toHaveAccessibleName("5 solves in a row, 6 bonus points for each");

    // A bonus after that counts up the points, not the rating, and only it appears.
    advance(COUNT_MS);
    const later = performance.now();
    const points = {
        earned: 58,
        counting: 5,
        startedAt: later,
        bonuses: [...change.points.bonuses, { kind: "stars_bonus" as const, points: 5, at: later }],
    };
    rerender(show({ ...AFTER, points: 1310 }, 1512, { ...change, points }));
    expect(row().points).toBe("1,305");
    expect(row().rating).toBe("1512");
    expect(row().streak).toHaveTextContent(/^5×6$/);
    expect(row().deltas).toEqual([
        { text: "+58", className: "delta up appearing" },
        { text: "+12", className: "delta up" },
    ]);
    expect(bonuses().map((bonus) => bonus.appearing)).toEqual([false, false, true]);

    advance(APPEAR_MS + COUNT_MS + 10);
    expect(row().points).toBe("1,310");
    expect(bonuses().map((bonus) => bonus.text)).toEqual([
        "Streak +30",
        "Speed +8",
        "Puzzle rated +5",
    ]);
});

/** Shows a solve, then stars that come `wait` ms after it, as the page does. */
function solveThenStars(wait: number) {
    const change = changeOf(21, 12, 4, { bonuses: [{ kind: "run_bonus", points: 6 }] });
    const solved = { rating: { rating: 1512, deviation: 60 }, stats: AFTER, change };
    const { rerender } = render(show(AFTER, 1512, change));
    advance(wait);
    const before = { ...row(), items: screen.getAllByRole("listitem") };
    const rated = playerStatsReducer(solved, {
        type: "bonus",
        at: performance.now(),
        response: {
            points: { stars_bonus: 5, total: 5 },
            stats: { ...AFTER, points: AFTER.points + 5 },
        },
    });
    rerender(show(rated.stats!, 1512, rated.change));
    return before;
}

const shownNumber = (text: string | null | undefined) => Number(text?.replace(",", ""));

test.each([600, 1000, 1450])(
    "stars %i ms after the result appear for their own time, and nothing else starts again",
    (wait) => {
        const before = solveThenStars(wait);

        expect(bonuses()).toEqual([
            { text: "Streak +6", appearing: wait < APPEAR_MS },
            { text: "Puzzle rated +5", appearing: true },
        ]);
        expect(screen.getAllByRole("listitem")[0]).toBe(before.items[0]);
        expect(row().rating).toBe(before.rating);

        let points = shownNumber(before.points);
        let rating = shownNumber(before.rating);
        for (let waited = 0; waited < APPEAR_MS - 50; waited += 50) {
            expect(bonuses()[1].appearing).toBe(true);
            expect(shownNumber(row().points)).toBeGreaterThanOrEqual(points);
            expect(shownNumber(row().rating)).toBeGreaterThanOrEqual(rating);
            points = shownNumber(row().points);
            rating = shownNumber(row().rating);
            advance(50);
        }
        expect(bonuses().map((bonus) => bonus.appearing)).toEqual([false, true]);

        advance(100);
        expect(bonuses().map((bonus) => bonus.appearing)).toEqual([false, false]);
        advance(ANIMATION_MS);
        expect(row().points).toBe("1,310");
        expect(row().rating).toBe("1512");
        expect(row().deltas).toEqual([
            { text: "+26", className: "delta up" },
            { text: "+12", className: "delta up" },
        ]);
    },
);

test("with reduced motion the new numbers, the bonuses and the multiplier show at once", () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
    })) as typeof window.matchMedia;
    try {
        solveThenStars(1000);
        expect(bonuses().map((bonus) => bonus.appearing)).toEqual([false, false]);
        expect(row().points).toBe("1,310");
        cleanup();

        const list: EndlessBonus[] = [{ kind: "run_bonus", points: 30 }];
        render(show(AFTER, 1512, changeOf(45, 12, 4, { multiplier: 6, bonuses: list })));
    } finally {
        // The stats read the query while they render.
        window.matchMedia = matchMedia;
    }

    expect(row().points).toBe("1,305");
    expect(row().streak).toHaveTextContent(/^5×6$/);
    expect(bonuses()).toEqual([{ text: "Streak +30", appearing: false }]);
    expect(row().deltas.map((d) => d.className)).toEqual(["delta up", "delta up"]);
});

test("collapsed, the rating has the chart icon; expanded, it is labeled Puzzle Rating", () => {
    const { container } = render(
        <EndlessPuzzleStats stats={BEFORE} rating={1499.75} deviation={60.375} change={null} />,
    );
    const button = container.querySelector(".EndlessPuzzleStats") as HTMLElement;
    const collapsed = container.querySelector(".rating") as HTMLElement;
    expect(collapsed.querySelector(".fa-line-chart")).not.toBeNull();
    expect(collapsed.title).toBe("Puzzle Rating");
    expect(collapsed).toHaveTextContent(/^1500$/);

    act(() => button.click());
    expect(button).toHaveTextContent("1500 ± 60");
    expect(container.querySelector(".fa-line-chart")).toBeNull();
    expect(Array.from(container.querySelectorAll(".label")).map((l) => l.textContent)).toContain(
        "Puzzle Rating",
    );
});

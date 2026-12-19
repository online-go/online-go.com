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
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { BONUS_KINDS, bonusExplanation, bonusLabel, EndlessPoints } from "@/lib/endless_puzzles";
import * as preferences from "@/lib/preferences";
import { EndlessPuzzleStats } from "./EndlessPuzzleStats";
import { ANIMATION_MS, APPEAR_MS, COUNT_MS } from "./useChangeAnimation";
import { usePlayerStats } from "./usePlayerStats";

const POINTS_BEFORE = 1284;
const NO_POINTS: EndlessPoints = {
    base: 0,
    run_bonus: 0,
    speed_bonus: 0,
    best_run_bonus: 0,
    calibration_bonus: 0,
    daily_bonus: 0,
    total: 0,
};

let player: ReturnType<typeof usePlayerStats>;

/** Shows the player's stats as the page does. A new `panel` mounts the stats again. */
function Player({ panel = 1 }: { panel?: number }) {
    player = usePlayerStats();
    const { rating, stats, change } = player;
    return rating && stats && <EndlessPuzzleStats key={panel} {...rating} {...{ stats, change }} />;
}

function start({ run = 4, rating = 1500, deviation = 60 } = {}) {
    const view = render(<Player />);
    const stats = { points: POINTS_BEFORE, run };
    act(() => player.setFromPuzzle({ rating, deviation, stats }));
    return view;
}

function finish(run: number, rating_after: number, parts: Partial<EndlessPoints>) {
    const total = Object.values(parts).reduce((sum, points) => sum + points, 0);
    act(() =>
        player.setFromResult({
            outcome: run > 0 ? "solved" : "failed",
            rating_before: 1500,
            rating_after,
            points: { ...NO_POINTS, ...parts, total },
            stats: { points: POINTS_BEFORE + total, run },
        }),
    );
}

function giveStars() {
    const { points, run } = player.stats!;
    act(() =>
        player.addBonus({
            points: { stars_bonus: 5, total: 5 },
            stats: { points: points + 5, run },
        }),
    );
}

function advance(ms: number) {
    act(() => {
        jest.advanceTimersByTime(ms);
    });
}

const statsToggle = () => document.querySelector(".EndlessPuzzleStats") as HTMLElement;
const streak = () => statsToggle().querySelector(".streak");

/** All that the stats show. "appearing" is in the class of what plays its entrance. */
function shown() {
    const text = (element: Element) => [element.textContent, element.className].join(" ").trim();
    const row = statsToggle();
    return {
        points: row.querySelector(".points")?.firstChild?.textContent,
        rating: row.querySelector(".rating")?.lastChild?.textContent,
        streak: streak()?.textContent,
        deltas: Array.from(row.querySelectorAll(".delta")).map(text),
        bonuses: screen.queryAllByRole("listitem").map(text),
    };
}

const matchMedia = window.matchMedia;

beforeEach(() => {
    jest.useFakeTimers();
});

afterEach(() => {
    cleanup();
    advance(1);
    preferences.set("endless-puzzles.stats-expanded", false);
    window.matchMedia = matchMedia;
    jest.useRealTimers();
});

test("the changes appear, then the numbers count, and a panel that mounts again shows the end", () => {
    const { rerender } = start();
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    const before = { points: "1,284", rating: "1500", streak: "4" };
    expect(shown()).toEqual({ ...before, deltas: [], bonuses: [] });

    finish(5, 1512, { run_bonus: 30, speed_bonus: 8 });
    expect(screen.getByRole("status")).toBe(status);
    expect(shown()).toEqual({
        ...before,
        deltas: ["+38 delta up appearing", "+12 delta up appearing"],
        bonuses: ["Streak +30 appearing", "Speed +8 appearing"],
    });

    advance(APPEAR_MS + COUNT_MS / 2);
    expect(Number(shown().rating)).toBeGreaterThan(1500);
    expect(Number(shown().rating)).toBeLessThan(1512);
    expect(streak()).toHaveTextContent(/^5×6$/);
    expect(streak()).toHaveAccessibleName("5 solves in a row, 6 bonus points for each");

    const end = {
        points: "1,322",
        rating: "1512",
        streak: "5×6",
        deltas: ["+38 delta up", "+12 delta up"],
        bonuses: ["Streak +30", "Speed +8"],
    };
    advance(COUNT_MS);
    expect(shown()).toEqual(end);
    rerender(<Player panel={2} />);
    expect(shown()).toEqual(end);
});

test("a miss shows the rating going down, and the run goes away when the count starts", () => {
    start();
    finish(0, 1488, {});

    expect(shown().deltas).toEqual(["−12 delta down appearing"]);
    expect(streak()).toHaveTextContent("4");
    expect(streak()).not.toHaveClass("leaving");

    advance(APPEAR_MS + 10);
    expect(streak()).toHaveClass("leaving");

    advance(COUNT_MS);
    expect(streak()).toBeNull();
    expect(shown().rating).toBe("1488");
});

test("the first solve of a run shows the flame when the count starts", () => {
    start({ run: 0 });
    finish(1, 1512, { base: 15 });
    expect(streak()).toBeNull();

    advance(APPEAR_MS + 10);
    expect(streak()).toHaveTextContent(/^1$/);
    expect(streak()).toHaveClass("appearing");
    expect(streak()?.querySelector(".fa-fire")).not.toBeNull();
});

test.each([
    { wait: 600, pointsAppear: " appearing" },
    { wait: 1000, pointsAppear: "" },
    { wait: 1450, pointsAppear: "" },
    { wait: ANIMATION_MS + 10, pointsAppear: " appearing" },
])(
    "stars $wait ms after the result appear for their own time, and nothing else starts again",
    ({ wait, pointsAppear }) => {
        const numbers = () =>
            [shown().points, shown().rating].map((text) => Number(text?.replace(",", "")));
        start();
        finish(5, 1512, { base: 15, run_bonus: 30 });
        advance(wait);
        const { rating, streak } = shown();
        let last = numbers();
        const [firstItem] = screen.getAllByRole("listitem");
        giveStars();

        const resultAppears = wait < APPEAR_MS ? " appearing" : "";
        expect(shown()).toMatchObject({
            rating,
            streak,
            deltas: [`+50 delta up${pointsAppear}`, `+12 delta up${resultAppears}`],
            bonuses: [
                `Solution +15${resultAppears}`,
                `Streak +30${resultAppears}`,
                "Puzzle rated +5 appearing",
            ],
        });
        expect(screen.getAllByRole("listitem")[0]).toBe(firstItem);
        if (wait > ANIMATION_MS) {
            expect(numbers()).toEqual(last);
        }

        for (let waited = 0; waited < APPEAR_MS - 50; waited += 50) {
            const [points, rating] = numbers();
            expect(points).toBeGreaterThanOrEqual(last[0]);
            expect(rating).toBeGreaterThanOrEqual(last[1]);
            expect(shown().bonuses[2]).toBe("Puzzle rated +5 appearing");
            last = [points, rating];
            advance(50);
        }
        const bonuses = ["Solution +15", "Streak +30", "Puzzle rated +5"];
        expect(shown().bonuses).toEqual([...bonuses.slice(0, 2), "Puzzle rated +5 appearing"]);

        advance(100);
        expect(shown().bonuses).toEqual(bonuses);
        advance(ANIMATION_MS);
        expect(shown()).toMatchObject({
            points: "1,334",
            rating: "1512",
            deltas: ["+50 delta up", "+12 delta up"],
        });
    },
);

test("with reduced motion the new numbers, the bonuses and the multiplier show at once", () => {
    window.matchMedia = ((query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
    })) as typeof window.matchMedia;
    start();
    finish(5, 1512, { run_bonus: 30 });
    const result = { rating: "1512", streak: "5×6" };
    expect(shown()).toEqual({
        ...result,
        points: "1,314",
        deltas: ["+30 delta up", "+12 delta up"],
        bonuses: ["Streak +30"],
    });

    giveStars();
    expect(shown()).toEqual({
        ...result,
        points: "1,319",
        deltas: ["+35 delta up", "+12 delta up"],
        bonuses: ["Streak +30", "Puzzle rated +5"],
    });
});

describe("the two modes and the points breakdown", () => {
    beforeEach(() => {
        window.ResizeObserver = class {
            observe() {}
            unobserve() {}
            disconnect() {}
        };
    });

    const trigger = () => screen.getByRole("button", { name: "Show points breakdown" });
    const dialog = () => screen.queryByRole("dialog", { name: "Points for this puzzle" });
    const breakdownRows = () => within(dialog()!).getAllByRole("listitem");
    const total = () => dialog()!.querySelector(".total")?.textContent;
    const texts = (elements: HTMLElement[]) => elements.map((element) => element.textContent);

    function openBreakdown() {
        const view = start();
        finish(5, 1512, { base: 19, speed_bonus: 14, calibration_bonus: 20 });
        fireEvent.click(trigger());
        return view;
    }

    /** Presses Escape on the element with the focus. Returns whether the page's shortcuts see it. */
    function escapeReachesPage(): boolean {
        const pageShortcut = jest.fn();
        document.addEventListener("keydown", pageShortcut);
        fireEvent.keyDown(document.activeElement!, { key: "Escape", keyCode: 27 });
        document.removeEventListener("keydown", pageShortcut);
        return pageShortcut.mock.calls.length > 0;
    }

    test("collapsed, the rating has the chart icon; expanded, it is labeled Puzzle Rating", () => {
        start({ run: 0, rating: 1499.75, deviation: 60.375 });
        const collapsed = statsToggle().querySelector(".rating") as HTMLElement;
        expect(collapsed.querySelector(".fa-line-chart")).not.toBeNull();
        expect(collapsed.title).toBe("Puzzle Rating");
        expect(collapsed).toHaveTextContent(/^1500$/);

        fireEvent.click(statsToggle());
        expect(texts(Array.from(statsToggle().querySelectorAll(".value")))).toEqual([
            "1,284",
            "1500 ± 60",
            "0",
        ]);
        expect(statsToggle().querySelector(".fa-line-chart")).toBeNull();
        expect(texts(Array.from(statsToggle().querySelectorAll(".label")))).toEqual([
            "Points",
            "Puzzle Rating",
            "Streak",
        ]);
    });

    test("lists every kind with its points and explanation, and shows points that come later", () => {
        openBreakdown();

        expect(dialog()).toHaveFocus();
        expect(trigger()).toHaveAttribute("aria-expanded", "true");
        expect(texts(breakdownRows())).toEqual([
            "Solution +19",
            "Streak 0",
            "Speed +14",
            "New best streak 0",
            "Calibration +20",
            "Daily 0",
            "Retry 0",
            "Puzzle rated 0",
        ]);
        for (const [i, item] of breakdownRows().entries()) {
            expect(item.title).toBe(bonusExplanation(BONUS_KINDS[i]));
            expect(item).toHaveAccessibleDescription(item.title);
        }
        expect(total()).toBe("Total +53");
        // The line on the page has only what was earned.
        expect(screen.getByRole("status")).toHaveTextContent(
            /^Solution \+19Speed \+14Calibration \+20$/,
        );

        giveStars();
        expect(breakdownRows().pop()).toHaveTextContent("Puzzle rated +5");
        expect(total()).toBe("Total +58");
    });

    test("the help button opens a modal with every explanation in place of the popover", () => {
        openBreakdown();
        fireEvent.click(within(dialog()!).getByRole("button", { name: "How points are earned" }));
        advance(1);

        expect(dialog()).toBeNull();
        const help = screen.getByRole("dialog", { name: "How points are earned" });
        expect(texts(within(help).getAllByRole("term"))).toEqual(BONUS_KINDS.map(bonusLabel));
        expect(texts(within(help).getAllByRole("definition"))).toEqual(
            BONUS_KINDS.map(bonusExplanation),
        );
        expect(within(help).getByRole("button", { name: "Close" })).toHaveFocus();

        expect(escapeReachesPage()).toBe(false);
        expect(help).not.toBeInTheDocument();
        expect(document.querySelector(".Modal-backdrop")).toBeNull();
        expect(trigger()).toHaveFocus();
    });

    test.each<[string, () => unknown, () => HTMLElement]>([
        ["Escape", () => expect(escapeReachesPage()).toBe(false), trigger],
        [
            "a click outside",
            () => fireEvent.click(document.querySelector(".popover-backdrop")!),
            trigger,
        ],
        ["focus that moves to the page", () => act(() => statsToggle().focus()), statsToggle],
        ["a new window size", () => fireEvent(window, new Event("resize")), trigger],
    ])("%s closes it, and it opens again", (_what, close, focused) => {
        openBreakdown();
        close();
        expect(dialog()).toBeNull();
        expect(trigger()).toHaveAttribute("aria-expanded", "false");
        expect(focused()).toHaveFocus();
        expect(escapeReachesPage()).toBe(true);
        advance(1);

        fireEvent.click(trigger());
        expect(dialog()).not.toBeNull();
    });

    test("the next puzzle and an unmount close it", () => {
        const { unmount } = openBreakdown();
        act(() => player.clearChange());
        expect(document.querySelector(".popover-container, .popover-backdrop")).toBeNull();
        expect(screen.queryByRole("button", { name: "Show points breakdown" })).toBeNull();
        advance(1);

        finish(6, 1512, { base: 19 });
        expect(dialog()).toBeNull();
        fireEvent.click(trigger());
        expect(dialog()).not.toBeNull();
        unmount();
        expect(document.querySelector(".popover-container, .popover-backdrop")).toBeNull();
    });

    test("it and the stats row open apart from each other, in both modes", () => {
        openBreakdown();
        expect(statsToggle()).toHaveAttribute("aria-expanded", "false");
        escapeReachesPage();

        fireEvent.click(statsToggle());
        expect(statsToggle()).toHaveAttribute("aria-expanded", "true");
        expect(dialog()).toBeNull();

        fireEvent.click(trigger());
        expect(dialog()).not.toBeNull();
        expect(statsToggle()).toHaveAttribute("aria-expanded", "true");
    });
});

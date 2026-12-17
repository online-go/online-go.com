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
import { act, render } from "@testing-library/react";
import { EndlessStats } from "@/lib/endless_puzzles";
import { EndlessPuzzleStats, EndlessStatsChange } from "./EndlessPuzzleStats";
import { APPEAR_MS, COUNT_MS } from "./useChangeAnimation";

const BEFORE: EndlessStats = { points: 1284, run: 4, best_run: 12, daily_solves: 2 };
const AFTER: EndlessStats = { points: 1305, run: 5, best_run: 12, daily_solves: 3 };

function show(stats: EndlessStats, rating: number, change: EndlessStatsChange | null) {
    return <EndlessPuzzleStats stats={stats} rating={rating} deviation={60} change={change} />;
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

    const change = { points: 21, rating: 12, runBefore: 4, startedAt: performance.now() };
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
    const change = { points: 21, rating: 12, runBefore: 4, startedAt: performance.now() };
    const { unmount } = render(show(AFTER, 1512, change));
    advance(APPEAR_MS + COUNT_MS + 100);
    unmount();

    render(show(AFTER, 1512, change));

    expect(row().rating).toBe("1512");
    expect(row().deltas.map((d) => d.className)).toEqual(["delta up", "delta up"]);
});

test("a miss shows the rating going down, and the run goes away when the count starts", () => {
    const change = { points: 0, rating: -12, runBefore: 4, startedAt: performance.now() };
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
    const change = { points: 15, rating: 12, runBefore: 0, startedAt: performance.now() };
    render(show({ ...AFTER, run: 1 }, 1512, change));

    expect(row().streak).toBeNull();

    advance(APPEAR_MS + 10);
    expect(row().streak).toHaveTextContent("1");
    expect(row().streak).toHaveClass("appearing");
    expect(row().streak?.querySelector(".fa-fire")).not.toBeNull();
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

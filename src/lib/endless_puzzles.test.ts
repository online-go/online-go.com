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

import { decodeMoves, encodeMoves, GobanEngine, MoveTreeJson } from "goban";
import { reportContext } from "@/views/EndlessPuzzles/endlessBoard";
import { PuzzleTransform, TransformSettings } from "@/views/Puzzle/PuzzleTransform";
import * as data from "@/lib/data";
import { get, post } from "@/lib/requests";
import {
    bonusLabel,
    EndlessPuzzle,
    finishAttempt,
    fetchNext,
    fetchPuzzle,
    getTasterDone,
    newerStats,
    postRating,
    postRetry,
    resultBonuses,
    ResultResponse,
    runMultiplier,
    retryPosition,
    untransformMoves,
    wrongMoveHeatmap,
} from "./endless_puzzles";

jest.mock("@/lib/requests", () => ({
    get: jest.fn(),
    post: jest.fn(),
}));

const mockPost = post as unknown as jest.Mock;
const mockGet = get as unknown as jest.Mock;

/** The board transform for a bit mask: 1 transposes, 2 and 4 flip, 8 swaps the colors. */
function transformOf(mask: number): TransformSettings {
    const [transpose, flip_x, flip_y, swap_colors] = [1, 2, 4, 8].map((bit) => !!(mask & bit));
    return new TransformSettings(swap_colors, flip_x, transpose, flip_y);
}

/** Where the board on screen shows a point of the served 9x9 board. */
function onScreen({ x, y }: { x: number; y: number }, settings: TransformSettings) {
    const point = { x, y };
    new PuzzleTransform(settings).transformCoordinate({}, point, 9, 9);
    return point;
}

test.each([0, 1, 2, 3, 4, 5, 6, 7])("untransformMoves undoes board transform %i", (mask) => {
    const served = "aabbcd..ih";
    const settings = transformOf(mask);
    const moved = encodeMoves(decodeMoves(served, 9, 9).map((move) => onScreen(move, settings)));

    expect(moved === served).toBe(mask === 0);
    expect(untransformMoves(moved, settings, 9)).toBe(served);
});

test.each(Array.from({ length: 16 }, (_, mask) => mask))(
    "a report undoes board transform %i, passes and edited moves included",
    (mask) => {
        const [transpose, flip_x, flip_y, swap_colors] = [1, 2, 4, 8].map((bit) => !!(mask & bit));
        const settings = transformOf(mask);
        const viewed_moves = [
            { x: 1, y: 0, color: "black" },
            { x: -1, y: -1, color: "white" },
            { x: 2, y: 3, color: "black" },
            { x: 0, y: 1, color: "black" },
        ];
        const engine = new GobanEngine({
            width: 9,
            height: 9,
            initial_player: swap_colors ? "white" : "black",
        });
        const [first, pass, second, edited] = viewed_moves.map((move) => onScreen(move, settings));
        engine.place(first.x, first.y);
        engine.place(pass.x, pass.y);
        engine.place(second.x, second.y);
        engine.editPlace(edited.x, edited.y, swap_colors ? 2 : 1);

        expect(reportContext(5, 3, settings, engine)).toStrictEqual({
            attempt_id: 5,
            revision: 3,
            transform: { transpose, flip_x, flip_y, swap_colors },
            viewed_moves,
        });
    },
);

describe("finishAttempt", () => {
    const puzzle: EndlessPuzzle = {
        id: 9,
        revision: 1,
        content: {
            width: 9,
            height: 9,
            initial_player: "black",
            initial_state: { black: "cc", white: "" },
            move_tree: { x: -1, y: -1 },
            goal: "kill",
            target: "cc",
        },
        stars_average: null,
    };
    const flipH = new TransformSettings(false, true, false, false);

    beforeEach(() => {
        mockPost.mockReset();
        data.remove("endless-puzzles.taster-done");
    });

    test.each<ResultResponse>([
        {
            outcome: "failed",
            rating_before: 1512.375,
            rating_after: 1500.875,
            deviation_after: 60.125,
        },
        { outcome: "failed", casual: true },
        { outcome: "void" },
    ])("posts the served moves and preserves the result %j", async (response) => {
        mockPost.mockResolvedValue({ ...response });

        const result = await finishAttempt({
            attemptId: 5,
            puzzle,
            moves: "iabb",
            transform: flipH,
            solved: true,
            hintUsed: true,
            casual: response.casual ?? false,
            elapsedMs: 0,
        });

        expect(mockPost).toHaveBeenCalledWith("endless_puzzles/attempts/5/result", {
            moves: "aahb",
            hint_used: true,
            elapsed_ms: 0,
        });
        expect(result).toStrictEqual(response);
    });

    test("a retry posts only the whole line, in the served orientation", async () => {
        const reply = { points: { retry_bonus: 10, total: 10 } };
        mockPost.mockResolvedValue(reply);
        const transform = new TransformSettings(false, true, true, false);

        await expect(postRetry({ attemptId: 5, puzzle, moves: "iabbca", transform })).resolves.toBe(
            reply,
        );

        expect(mockPost).toHaveBeenCalledWith("endless_puzzles/attempts/5/retry", {
            moves: "aabhag",
        });
    });

    test("stars return the points they earned", async () => {
        const reply = { stars: 4, points: { stars_bonus: 5, total: 5 } };
        mockPost.mockResolvedValue(reply);

        await expect(postRating(5, 4)).resolves.toBe(reply);
        expect(mockPost).toHaveBeenCalledWith("endless_puzzles/attempts/5/rate", { stars: 4 });
    });

    test.each([
        { what: "counts toward the taster", done: 3, result: { outcome: "solved" } },
        { what: "fails after a hint", hintUsed: true, done: 0, result: { outcome: "failed" } },
        {
            what: "does not count toward the taster when it is casual",
            casual: true,
            done: 2,
            result: { outcome: "solved", casual: true },
        },
    ])(
        "an anonymous player's correct answer posts nothing and $what",
        async ({ casual = false, hintUsed = false, done, result }) => {
            data.set("endless-puzzles.taster-done", done);

            await expect(
                finishAttempt({
                    attemptId: null,
                    puzzle,
                    moves: "aa",
                    transform: flipH,
                    solved: true,
                    hintUsed,
                    casual,
                    elapsedMs: 4500,
                }),
            ).resolves.toEqual(result);

            expect(mockPost).not.toHaveBeenCalled();
            expect(getTasterDone()).toBe(casual ? done : done + 1);
        },
    );
});

describe("points", () => {
    const stats = { points: 100, run: 4 };
    const points = {
        base: 19,
        run_bonus: 0,
        speed_bonus: 14,
        best_run_bonus: 0,
        calibration_bonus: 20,
        daily_bonus: 0,
        total: 53,
    };

    test("the solution comes first, then the bonuses that paid", () => {
        expect(
            resultBonuses(points).map(({ kind, points }) => `${bonusLabel(kind)} +${points}`),
        ).toEqual(["Solution +19", "Speed +14", "Calibration +20"]);
        expect(resultBonuses(undefined)).toEqual([]);
    });

    test.each([
        { run: 5, run_bonus: 30, multiplier: 6 },
        { run: 1, run_bonus: 0, multiplier: null },
        { run: 0, run_bonus: 0, multiplier: null },
    ])("a run of $run that paid $run_bonus shows $multiplier", ({ run, run_bonus, multiplier }) => {
        expect(
            runMultiplier({
                outcome: "solved",
                points: { ...points, run_bonus },
                stats: { ...stats, run },
            }),
        ).toBe(multiplier);
        expect(runMultiplier({ outcome: "solved" })).toBeNull();
    });

    test("the newer totals win in either order of the replies", () => {
        const more = { ...stats, points: 105 };
        const missed = { ...stats, run: 0 };
        for (const [older, newer] of [
            [stats, more],
            [stats, missed],
            [missed, { ...more, run: 1 }],
        ]) {
            expect(newerStats(older, newer)).toBe(newer);
            expect(newerStats(newer, older)).toBe(newer);
        }
        expect(newerStats(null, stats)).toBe(stats);
    });
});

test.each([
    ["an all-digit key as puzzle_id", false, () => fetchPuzzle("123"), { puzzle_id: 123 }],
    ["any other key as code", false, () => fetchPuzzle("aBcD2345"), { code: "aBcD2345" }],
    ["a signed-out visitor's taster count", true, () => fetchNext("normal"), { taster: 4 }],
    ["a player's difficulty", false, () => fetchNext("harder"), { difficulty: "harder" }],
])("the request for a puzzle sends %s", async (_what, anonymous, request, query) => {
    mockGet.mockReset();
    mockGet.mockResolvedValue({ puzzle: null });
    data.set("user", { ...data.get("user"), anonymous });
    data.set("endless-puzzles.taster-done", 4);

    await request();

    expect(mockGet).toHaveBeenCalledWith("endless_puzzles/next", query);
});

// The matrix is indexed [y][x].
test.each<{ what: string; lines: Record<string, number>; heatmap: number[][] }>([
    {
        what: "scales first-turn wrong moves to the most common one, and leaves out longer lines",
        lines: { ba: 4, cb: 2, aaba: 9 },
        heatmap: [
            [0, 1, 0],
            [0, 0, 0.5],
            [0, 0, 0],
        ],
    },
    {
        what: "is all zeros when no wrong moves are recorded",
        lines: {},
        heatmap: [
            [0, 0],
            [0, 0],
        ],
    },
    {
        what: "ignores coordinates that are off the board or malformed",
        lines: { zz: 10, a: 3, aa: 1 },
        heatmap: [
            [1, 0],
            [0, 0],
        ],
    },
])("wrongMoveHeatmap $what", ({ lines, heatmap }) => {
    expect(wrongMoveHeatmap(lines, heatmap.length, heatmap.length)).toEqual(heatmap);
});

describe("retryPosition", () => {
    /** The line 0, 1, 2, 3, 4 along x, of which the last move is correct. */
    const line = [0, 1, 2, 3, 4].reduceRight<MoveTreeJson[]>(
        (branches, x) => [{ x, y: 0, branches, correct_answer: x === 4 }],
        [],
    );

    /** `to` is how many of the moves stay on the board; null when there is no such position. */
    test.each<{ what: string; moves: number[]; to: number | null; player?: "white" }>([
        { what: "a wrong move deep in a line goes back one", moves: [0, 1, 2, 3, 8], to: 4 },
        { what: "a wrong move with a reply goes back two", moves: [0, 1, 2, 3, 8, 7], to: 4 },
        { what: "a wrong first move goes back to the start", moves: [8], to: 0 },
        { what: "white can be the solver", moves: [0, 1, 8], to: 2, player: "white" },
        { what: "a line with no wrong move gives null", moves: [0, 1, 2, 3, 4], to: null },
    ])("$what", ({ moves, to, player }) => {
        const engine = new GobanEngine({
            width: 9,
            height: 9,
            initial_player: player ?? "black",
            move_tree: { x: -1, y: -1, branches: line },
        });
        const nodes = [
            engine.move_tree,
            ...moves.map((x) => (engine.place(x, 0), engine.cur_move)),
        ];

        expect(nodes[1].player).toBe(player === "white" ? 2 : 1);
        expect(retryPosition(engine.cur_move)).toBe(to === null ? null : nodes[to]);
    });
});

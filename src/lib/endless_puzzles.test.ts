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
    RetryNode,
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

describe("untransformMoves", () => {
    const size = 9;
    const original = "aabbcdih";

    // Replays PuzzleTransform on each coordinate of a packed move string.
    function transform(moves: string, settings: TransformSettings): string {
        const transformer = new PuzzleTransform(settings);
        let out = "";
        for (let i = 0; i < moves.length; i += 2) {
            const coord = { x: moves.charCodeAt(i) - 97, y: moves.charCodeAt(i + 1) - 97 };
            transformer.transformCoordinate({ width: size, height: size }, coord, size, size);
            out += String.fromCharCode(97 + coord.x, 97 + coord.y);
        }
        return out;
    }

    for (const transpose of [false, true]) {
        for (const flipH of [false, true]) {
            for (const flipV of [false, true]) {
                test(`round trip transpose=${transpose} flipH=${flipH} flipV=${flipV}`, () => {
                    const settings = new TransformSettings(false, flipH, transpose, flipV);
                    const moved = transform(original, settings);
                    if (transpose || flipH || flipV) {
                        expect(moved).not.toBe(original);
                    }
                    expect(untransformMoves(moved, settings, size)).toBe(original);
                });
            }
        }
    }
});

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
        rating: 1743.625,
        deviation: 100.75,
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
            puzzle_rating: puzzle.rating,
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
        });

        expect(mockPost).toHaveBeenCalledWith("endless_puzzles/attempts/5/result", {
            moves: "aahb",
            hint_used: true,
        });
        expect(result).toStrictEqual(response);
    });

    test("a rated answer sends the solving time, also when it is 0", async () => {
        const finish = {
            attemptId: 5,
            puzzle,
            moves: "aa",
            transform: flipH,
            solved: true,
            hintUsed: false,
            casual: false,
        };
        await finishAttempt({ ...finish, elapsedMs: 0 });

        expect(mockPost).toHaveBeenCalledWith("endless_puzzles/attempts/5/result", {
            moves: "ia",
            hint_used: false,
            elapsed_ms: 0,
        });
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

    const anonymousFinish = (casual: boolean, hintUsed = false) =>
        finishAttempt({
            attemptId: null,
            puzzle,
            moves: "aa",
            transform: flipH,
            solved: true,
            hintUsed,
            casual,
        });

    test("an anonymous player's finished attempt counts toward the taster and posts nothing", async () => {
        data.set("endless-puzzles.taster-done", 3);

        const result = await anonymousFinish(false);

        expect(mockPost).not.toHaveBeenCalled();
        expect(result).toEqual({ outcome: "solved" });
        expect(getTasterDone()).toBe(4);
    });

    test("an anonymous player who used a hint fails, even with a correct answer", async () => {
        const result = await anonymousFinish(false, true);

        expect(result).toEqual({ outcome: "failed" });
        expect(getTasterDone()).toBe(1);
    });

    test("an anonymous player's casual attempt does not count toward the taster", async () => {
        data.set("endless-puzzles.taster-done", 2);

        const result = await anonymousFinish(true);

        expect(mockPost).not.toHaveBeenCalled();
        expect(result).toEqual({ outcome: "solved", casual: true });
        expect(getTasterDone()).toBe(2);
    });
});

describe("points", () => {
    const stats = { points: 100, run: 4, best_run: 12, daily_solves: 2 };

    test("the solution comes first, then the bonuses that paid, also from an older server", () => {
        expect(
            resultBonuses({
                base: 19,
                run_bonus: 0,
                speed_bonus: 14,
                best_run_bonus: 0,
                calibration_bonus: 20,
                daily_bonus: 0,
                total: 53,
            }).map(({ kind, points }) => `${bonusLabel(kind)} +${points}`),
        ).toEqual(["Solution +19", "Speed +14", "Calibration +20"]);
        expect(resultBonuses({ base: 15, run_bonus: 0, daily_bonus: 30, total: 45 })).toEqual([
            { kind: "base", points: 15 },
            { kind: "daily_bonus", points: 30 },
        ]);
        expect(resultBonuses({ base: 15, run_bonus: 0, daily_bonus: 0, total: 15 })).toEqual([
            { kind: "base", points: 15 },
        ]);
        expect(resultBonuses({ base: 0, run_bonus: 0, daily_bonus: 0, total: 0 })).toEqual([]);
        expect(resultBonuses(undefined)).toEqual([]);
    });

    test.each([
        { run: 5, run_bonus: 30, multiplier: 6 },
        { run: 1, run_bonus: 0, multiplier: null },
        { run: 0, run_bonus: 0, multiplier: null },
        { run: 5, run_bonus: 8, multiplier: null },
    ])("a run of $run that paid $run_bonus shows $multiplier", ({ run, run_bonus, multiplier }) => {
        const points = { base: 15, run_bonus, daily_bonus: 0, total: 15 + run_bonus };
        expect(runMultiplier({ outcome: "solved", points, stats: { ...stats, run } })).toBe(
            multiplier,
        );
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

describe("fetchPuzzle and fetchNext", () => {
    beforeEach(() => {
        mockGet.mockReset();
        mockGet.mockResolvedValue({ puzzle: null });
        data.remove("endless-puzzles.taster-done");
        data.set("user", { ...data.get("user"), anonymous: false });
    });

    test("an all-digit key is sent as puzzle_id", async () => {
        await fetchPuzzle("123");
        expect(mockGet).toHaveBeenCalledWith("endless_puzzles/next", { puzzle_id: 123 });
    });

    test("any other key is sent as code", async () => {
        await fetchPuzzle("aBcD2345");
        expect(mockGet).toHaveBeenCalledWith("endless_puzzles/next", { code: "aBcD2345" });
    });

    test("a signed-out visitor sends the taster count", async () => {
        data.set("user", { ...data.get("user"), anonymous: true });
        data.set("endless-puzzles.taster-done", 4);

        await fetchNext("normal");

        expect(mockGet).toHaveBeenCalledWith("endless_puzzles/next", { taster: 4 });
    });

    test("a signed-in player sends the difficulty", async () => {
        await fetchNext("harder");
        expect(mockGet).toHaveBeenCalledWith("endless_puzzles/next", { difficulty: "harder" });
    });
});

describe("wrongMoveHeatmap", () => {
    test("scales counts so that the most common first-turn wrong move is 1", () => {
        const heatmap = wrongMoveHeatmap({ ba: 4, cb: 2, aaba: 9 }, 3, 3);

        // The matrix is indexed [y][x].
        expect(heatmap[0][1]).toBe(1);
        expect(heatmap[1][2]).toBe(0.5);
        // A longer line starts from another position, so it is not drawn.
        expect(heatmap[0][0]).toBe(0);
    });

    test("is all zeros when no wrong moves are recorded", () => {
        expect(wrongMoveHeatmap({}, 2, 2)).toEqual([
            [0, 0],
            [0, 0],
        ]);
    });

    test("ignores coordinates that are off the board or malformed", () => {
        const heatmap = wrongMoveHeatmap({ zz: 10, a: 3, aa: 1 }, 2, 2);

        expect(heatmap).toEqual([
            [1, 0],
            [0, 0],
        ]);
    });
});

describe("retryPosition", () => {
    /** A line of moves from the root, alternating solver (1) and opponent (2). */
    function line(spec: { correct?: boolean }[]): RetryNode[] {
        const root: RetryNode = { player: 0, correct_answer: false, branches: [], parent: null };
        const nodes = [root];
        spec.forEach((s, i) => {
            const parent = nodes[nodes.length - 1];
            const node: RetryNode = {
                player: i % 2 === 0 ? 1 : 2,
                correct_answer: !!s.correct,
                branches: [],
                parent,
            };
            parent.branches.push(node);
            nodes.push(node);
        });
        return nodes;
    }

    function addBranch(parent: RetryNode, player: number): RetryNode {
        const node: RetryNode = { player, correct_answer: false, branches: [], parent };
        parent.branches.push(node);
        return node;
    }

    test("a wrong move deep in a correct line goes back to just before it", () => {
        const [, , , b2] = line([{}, {}, {}, {}, { correct: true }]);
        const wrong = addBranch(b2, 1);
        expect(retryPosition(wrong)).toBe(b2);
    });

    test("a wrong move with an opponent reply goes back to before the wrong move", () => {
        const [, , , b2] = line([{}, {}, {}, {}, { correct: true }]);
        const wrong = addBranch(b2, 1);
        const reply = addBranch(wrong, 2);
        expect(retryPosition(reply)).toBe(b2);
    });

    test("a wrong first move goes back to the start", () => {
        const [root] = line([{ correct: true }]);
        const wrong = addBranch(root, 1);
        expect(retryPosition(wrong)).toBe(root);
    });

    test("the solver is the player of the first move, white included", () => {
        const root: RetryNode = { player: 0, correct_answer: false, branches: [], parent: null };
        const w1: RetryNode = { player: 2, correct_answer: false, branches: [], parent: root };
        root.branches.push(w1);
        const b1 = addBranch(w1, 1);
        b1.branches.push({ player: 2, correct_answer: true, branches: [], parent: b1 });
        const wrong = addBranch(b1, 2);
        expect(retryPosition(wrong)).toBe(b1);
    });

    test("a line with no wrong solver move gives null", () => {
        const nodes = line([{}, {}, { correct: true }]);
        expect(retryPosition(nodes[nodes.length - 1])).toBeNull();
    });
});

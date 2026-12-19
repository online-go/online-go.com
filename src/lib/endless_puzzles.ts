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

import {
    decodeMoves,
    encodeMoves,
    GobanBounds,
    GobanEngineInitialState,
    MoveTree,
    MoveTreeJson,
    PlayerColor,
    PuzzleConfig,
} from "goban";
import * as data from "@/lib/data";
import { dup } from "@/lib/misc";
import { get, post } from "@/lib/requests";
import { pgettext } from "@/lib/translate";

export type EndlessDifficulty = "easier" | "normal" | "harder";
export type EndlessGoal = "live" | "kill" | "race" | "gain";
export type EndlessOutcome = "solved" | "failed" | "void";
/** Why an attempt is not rated: opened from a link, or played before. */
export type EndlessCasualReason = "link" | "played";

export const DIFFICULTIES: EndlessDifficulty[] = ["easier", "normal", "harder"];

export function difficultyLabel(difficulty: EndlessDifficulty): string {
    switch (difficulty) {
        case "easier":
            return pgettext("Endless puzzle difficulty", "Easier");
        case "normal":
            return pgettext("Endless puzzle difficulty", "Normal");
        case "harder":
            return pgettext("Endless puzzle difficulty", "Harder");
    }
}

/** The goal line. The colour to play is left out: the board shows it. */
export function goalText(goal: EndlessGoal): string {
    switch (goal) {
        case "kill":
            return pgettext("Endless puzzle goal", "Capture the stones");
        case "live":
            return pgettext("Endless puzzle goal", "Save the stones");
        case "race":
            return pgettext("Endless puzzle goal", "Win the capturing race");
        case "gain":
            return pgettext("Endless puzzle goal", "Find the best move");
    }
}

/** A puzzle as stored by the server: a goban PuzzleConfig plus the endless-mode fields. */
export interface EndlessPuzzleContent extends PuzzleConfig {
    width: number;
    height: number;
    initial_player: PlayerColor;
    initial_state: GobanEngineInitialState;
    move_tree: MoveTreeJson;
    goal: EndlessGoal;
    /** Packed coordinates of the stones the goal is about. Absent for `gain`. */
    target?: string;
    /** Packed coordinates of the opposing group, for `race`. */
    rival?: string;
    /** The crop, or absent for the whole board. */
    bounds?: GobanBounds;
    /** Packed coordinates of the area of the fight. */
    region?: string;
    /** Packed coordinate of the last move played. */
    last_move?: string;
}

export interface EndlessPuzzle {
    /** Only moderators receive the numeric id. */
    id?: number;
    revision: number;
    content: EndlessPuzzleContent;
    /** The players' average star rating; null when nobody has rated it. */
    stars_average: number | null;
    retired?: boolean;
}

/** A signed-in player's points totals. */
export interface EndlessStats {
    /** The points total. It only goes up. */
    points: number;
    /** The rated solves in a row. */
    run: number;
}

/** The points a rated attempt earned. A miss can earn only `calibration_bonus`. */
export interface EndlessPoints {
    base: number;
    run_bonus: number;
    speed_bonus: number;
    best_run_bonus: number;
    calibration_bonus: number;
    daily_bonus: number;
    total: number;
}

/** The parts of the points of a rated result, solve or miss, in the order the page shows them. */
const RESULT_BONUSES = [
    "base",
    "run_bonus",
    "speed_bonus",
    "best_run_bonus",
    "calibration_bonus",
    "daily_bonus",
] as const;

/** `base` is for the solve itself. The last two are paid after the result, each at most once. */
export type EndlessBonusKind = (typeof RESULT_BONUSES)[number] | "retry_bonus" | "stars_bonus";

/** Every part that can earn points, in the order the page shows them. */
export const BONUS_KINDS: readonly EndlessBonusKind[] = [
    ...RESULT_BONUSES,
    "retry_bonus",
    "stars_bonus",
];

export interface EndlessBonus {
    kind: EndlessBonusKind;
    points: number;
}

/** The reply to a retry or to stars. `points` and `stats` are absent when it cannot earn points. */
export interface BonusResponse {
    points?: { retry_bonus?: number; stars_bonus?: number; total: number };
    stats?: EndlessStats;
}

export function bonusLabel(kind: EndlessBonusKind): string {
    switch (kind) {
        case "base":
            return pgettext("Endless puzzles: points for the correct solution itself", "Solution");
        case "run_bonus":
            return pgettext("Endless puzzles: points for rated solves in a row", "Streak");
        case "speed_bonus":
            return pgettext("Endless puzzles: points for a fast solve", "Speed");
        case "best_run_bonus":
            return pgettext(
                "Endless puzzles: points for the player's longest streak so far",
                "New best streak",
            );
        case "calibration_bonus":
            return pgettext(
                "Endless puzzles: points for a puzzle whose rating is not settled yet",
                "Calibration",
            );
        case "daily_bonus":
            return pgettext("Endless puzzles: points for the third solve of the day", "Daily");
        case "retry_bonus":
            return pgettext("Endless puzzles: points for a solve after a miss", "Retry");
        case "stars_bonus":
            return pgettext("Endless puzzles: points for giving a puzzle stars", "Puzzle rated");
    }
}

/** What earns the points of this kind. The numbers repeat the server's rules, for the player. */
export function bonusExplanation(kind: EndlessBonusKind): string {
    switch (kind) {
        case "base":
            return pgettext(
                "Endless puzzles: how the Solution points are earned",
                "15 points for solving the puzzle first-try, scaled by a factor of 1.25 per 65 rating points difference.",
            );
        case "run_bonus":
            return pgettext(
                "Endless puzzles: how the Streak points are earned",
                "A bonus 3-7 x your current streak in points, depending on the relative puzzle difficulty",
            );
        case "speed_bonus":
            return pgettext(
                "Endless puzzles: how the Speed points are earned",
                "Up to 15 extra points for solving the puzzle fast",
            );
        case "best_run_bonus":
            return pgettext(
                "Endless puzzles: how the New best streak points are earned",
                "50 points each time you beat your longest streak",
            );
        case "calibration_bonus":
            return pgettext(
                "Endless puzzles: how the Calibration points are earned",
                "20 points for attempting a new puzzle that hasn't been calibrated yet",
            );
        case "daily_bonus":
            return pgettext(
                "Endless puzzles: how the Daily points are earned",
                "30 points for your third rated solve of the day",
            );
        case "retry_bonus":
            return pgettext(
                "Endless puzzles: how the Retry points are earned",
                "10 points for solving a puzzle after an incorrect answer without using hints",
            );
        case "stars_bonus":
            return pgettext(
                "Endless puzzles: how the Puzzle rated points are earned",
                "5 points for rating the puzzle",
            );
    }
}

/** The base points and the bonuses that a result earned; a part of 0 is left out. */
export function resultBonuses(points: EndlessPoints | undefined): EndlessBonus[] {
    return RESULT_BONUSES.map((kind) => ({ kind, points: points?.[kind] ?? 0 })).filter(
        (bonus) => bonus.points > 0,
    );
}

/** What the streak bonus paid for each solve in the streak, or null when it paid none. */
export function runMultiplier({ points, stats }: ResultResponse): number | null {
    return points && stats && points.run_bonus > 0 ? points.run_bonus / stats.run : null;
}

/**
 * The newer of two totals, as replies can come in any order. Points only go up, and only a
 * miss changes the run without changing the points: it sets the run to 0.
 */
export function newerStats(shown: EndlessStats | null, received: EndlessStats): EndlessStats {
    if (
        shown &&
        (received.points < shown.points ||
            (received.points === shown.points && received.run > shown.run))
    ) {
        return shown;
    }
    return received;
}

/**
 * `puzzle` is null when no puzzle is available for the player. `sign_in_required` is set when
 * a signed-out visitor has finished the taster.
 */
export type NextResponse =
    | { puzzle: null; sign_in_required?: true }
    | {
          puzzle: EndlessPuzzle;
          /** The code that opens this attempt's puzzle; null for the signed-out taster. */
          code: string | null;
          /** Null for anonymous players. */
          attempt_id: number | null;
          /** Null when the attempt is rated. */
          casual: EndlessCasualReason | null;
          /** The player's rating and deviation, in rating points. */
          rating: number;
          deviation: number;
          /** The signed-in player's totals; absent for anonymous players. */
          stats?: EndlessStats;
          /** For a rated attempt, the time since it was first served. */
          elapsed_ms?: number;
          /** When the player last solved this puzzle, as an ISO time; absent when never. */
          solved_at?: string;
      };

/** For a `void` outcome the server sends only `outcome`. */
export interface ResultResponse {
    outcome: EndlessOutcome;
    rating_before?: number;
    rating_after?: number;
    deviation_after?: number;
    /** True when the attempt was not rated; there are no rating fields then. */
    casual?: boolean;
    /** For a signed-in player's rated attempt, as are the totals after it in `stats`. */
    points?: EndlessPoints;
    stats?: EndlessStats;
}

/** The position flips of a board as shown, in the shape of the puzzle page's `TransformSettings`. */
export interface PositionTransform {
    transform_x: boolean;
    transform_h: boolean;
    transform_v: boolean;
}

/** A goban puzzle config without the endless-mode fields, and the marks and crop for it. */
export interface EndlessBoard {
    puzzle: Omit<
        EndlessPuzzleContent,
        "goal" | "target" | "rival" | "bounds" | "region" | "last_move"
    >;
    /** Packed coordinates of the last move (circle). */
    marks: { circle?: string };
    /** Packed coordinates of the target and rival stones, outlined as whole chains. */
    groups: { target?: string; rival?: string };
    bounds?: GobanBounds;
}

export interface AttemptFinish {
    /** Null for anonymous players, whose attempts the server does not record. */
    attemptId: number | null;
    puzzle: EndlessPuzzle;
    /** The packed moves as played on the board on screen. */
    moves: string;
    /** The transform applied to the board on screen. */
    transform: PositionTransform;
    solved: boolean;
    hintUsed: boolean;
    casual: boolean;
    /** The time from when the attempt was first served to the answer. */
    elapsedMs: number;
}

/** A correct line, played after a miss. */
export type RetrySolve = Pick<AttemptFinish, "puzzle" | "moves" | "transform"> & {
    attemptId: number;
};

const TASTER_DONE_KEY = "endless-puzzles.taster-done";

const BASE = "endless_puzzles";

/** Splits stored content into the goban puzzle, the marks, the outlined groups and the crop. */
export function splitContent(content: EndlessPuzzleContent): EndlessBoard {
    const {
        goal: _goal,
        target,
        rival,
        bounds,
        region: _region,
        last_move,
        ...puzzle
    } = dup(content);
    return { puzzle, marks: { circle: last_move }, groups: { target, rival }, bounds };
}

/** How many taster puzzles this browser has finished, as a signed-out visitor. */
export function getTasterDone(): number {
    const stored = data.get(TASTER_DONE_KEY);
    return typeof stored === "number" && Number.isInteger(stored) && stored > 0 ? stored : 0;
}

interface NextQuery {
    difficulty?: EndlessDifficulty;
    code?: string;
    puzzle_id?: number;
    taster?: number;
}

async function getNext(query: NextQuery): Promise<NextResponse> {
    return get(`${BASE}/next`, query);
}

export async function fetchNext(difficulty: EndlessDifficulty): Promise<NextResponse> {
    if (data.get("user").anonymous) {
        return getNext({ taster: getTasterDone() });
    }
    return getNext({ difficulty });
}

/**
 * Opens one puzzle, as from a link. An all-digit key is a numeric id, which only moderators
 * may open; anything else is a code. Rejects with `error_code` "not_found" when there is none.
 */
export async function fetchPuzzle(key: string): Promise<NextResponse> {
    return getNext(/^\d+$/.test(key) ? { puzzle_id: Number(key) } : { code: key });
}

/** Gives the puzzle of a finished attempt 1 to 5 stars, in place of any earlier stars. */
export async function postRating(attemptId: number, stars: number): Promise<BonusResponse> {
    return post(`${BASE}/attempts/${attemptId}/rate`, { stars });
}

export type EndlessPuzzleState = "calibrating" | "active" | "retired";

export function stateLabel(state: EndlessPuzzleState): string {
    switch (state) {
        case "calibrating":
            return pgettext("State of an endless puzzle", "Calibrating");
        case "active":
            return pgettext("State of an endless puzzle", "Active");
        case "retired":
            return pgettext("State of an endless puzzle", "Retired");
    }
}

/** The reasons the moderator panel's quick retire buttons store. */
export type EndlessRetireReason = "trivial" | "wrong";

/** The moderation fields that this page uses. The full type is in the moderator-ui submodule. */
export interface EndlessModerationDetail {
    id: number;
    state: EndlessPuzzleState;
    rating: number;
    deviation: number;
    attempts: number;
    rated_attempts: number;
    solves: number;
    stars_average: number | null;
    stars_count: number;
    open_reports: number;
    created: string;
    content: EndlessPuzzleContent;
}

const MODERATE = `${BASE}/moderate/puzzles`;

export async function fetchModerationDetail(puzzleId: number): Promise<EndlessModerationDetail> {
    return get(`${MODERATE}/${puzzleId}`);
}

/** The id of the puzzle with the lowest id above `puzzleId`, in any state, or null when none. */
export async function fetchNextPuzzleId(puzzleId: number): Promise<number | null> {
    const response: { results: Array<{ id: number }> } = await get(MODERATE, {
        min_id: puzzleId + 1,
        ordering: "id",
        page_size: 1,
    });
    return response.results[0]?.id ?? null;
}

export async function retirePuzzle(
    puzzleId: number,
    reason: EndlessRetireReason,
): Promise<EndlessModerationDetail> {
    return post(`${MODERATE}/${puzzleId}/action`, { action: "retire", reason });
}

/**
 * Maps packed moves played on a transformed board back to the served orientation.
 * `PuzzleTransform` transposes, then flips horizontally, then flips vertically, so the
 * inverse applies the flips in the opposite order and transposes last.
 * Assumes a square board of the given `size`.
 */
export function untransformMoves(moves: string, settings: PositionTransform, size: number): string {
    return encodeMoves(
        decodeMoves(moves, size, size).map(({ x, y }) => {
            if (x < 0) {
                return { x, y }; // a pass
            }
            if (settings.transform_v) {
                y = size - 1 - y;
            }
            if (settings.transform_h) {
                x = size - 1 - x;
            }
            return settings.transform_x ? { x: y, y: x } : { x, y };
        }),
    );
}

function servedMoves({ moves, transform, puzzle }: Omit<RetrySolve, "attemptId">): string {
    return untransformMoves(moves, transform, puzzle.content.width);
}

/** Sends a correct line played after a rated miss, for the retry bonus. The result stays a miss. */
export async function postRetry(retry: RetrySolve): Promise<BonusResponse> {
    return post(`${BASE}/attempts/${retry.attemptId}/retry`, { moves: servedMoves(retry) });
}

/**
 * Records the end of an attempt. The server grades a signed-in player. An anonymous player is
 * graded here, and a finished attempt counts toward the taster unless it is casual.
 */
export async function finishAttempt(finish: AttemptFinish): Promise<ResultResponse> {
    if (finish.attemptId === null) {
        const solved = finish.solved && !finish.hintUsed;
        if (finish.casual) {
            return { outcome: solved ? "solved" : "failed", casual: true };
        }
        data.set(TASTER_DONE_KEY, getTasterDone() + 1);
        return { outcome: solved ? "solved" : "failed" };
    }
    return post(`${BASE}/attempts/${finish.attemptId}/result`, {
        moves: servedMoves(finish),
        hint_used: finish.hintUsed,
        elapsed_ms: finish.elapsedMs,
    });
}

/**
 * Where "Try again" goes after a wrong answer: the position just before the solver's first
 * move on the current line that leads to no correct answer. The solver plays the first move.
 * Null when there is no such move, so the puzzle starts over.
 */
export function retryPosition(current: MoveTree): MoveTree | null {
    const line: MoveTree[] = [];
    for (let node = current; node.parent; node = node.parent) {
        line.unshift(node);
    }
    const wrong = line.find(
        (node) =>
            node.player === line[0].player &&
            !node.correct_answer &&
            node.findBranchesWithCorrectAnswer().length === 0,
    );
    return wrong?.parent ?? null;
}

/**
 * Builds a goban heatmap, indexed [y][x], of the wrong lines of one move: longer lines go wrong
 * in later positions. The most common move maps to 1 and the others scale linearly.
 */
export function wrongMoveHeatmap(
    wrong_lines: Record<string, number>,
    width: number,
    height: number,
): number[][] {
    const heatmap: number[][] = Array.from({ length: height }, () => Array(width).fill(0));
    let max = 0;
    const points: Array<{ x: number; y: number; count: number }> = [];
    for (const [line, count] of Object.entries(wrong_lines)) {
        if (line.length !== 2 || !(count > 0)) {
            continue;
        }
        const [{ x, y }] = decodeMoves(line, width, height);
        if (x < 0 || y < 0) {
            continue;
        }
        points.push({ x, y, count });
        max = Math.max(max, count);
    }
    for (const { x, y, count } of points) {
        heatmap[y][x] = count / max;
    }
    return heatmap;
}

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
    MoveTreeJson,
    PlayerColor,
    PuzzleConfig,
} from "goban";
import * as data from "@/lib/data";
import { dup } from "@/lib/misc";
import { get, post } from "@/lib/requests";
import { pgettext } from "@/lib/translate";
import { Glicko2Entry, glicko2_update } from "@/lib/glicko2";

export type EndlessDifficulty = "easier" | "normal" | "harder";
export type EndlessGoal = "live" | "kill" | "race" | "gain";
export type EndlessOutcome = "solved" | "failed" | "void";
/**
 * Why an attempt is not rated: the puzzle was opened from a link, or the player has played
 * it before.
 */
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
    id: number;
    revision: number;
    content: EndlessPuzzleContent;
    rating: number;
    deviation: number;
    /** The players' average star rating; null when nobody has rated it. */
    stars_average: number | null;
    /** True for a retired puzzle, which only a link opens. */
    retired?: boolean;
}

/** A signed-in player's points totals. */
export interface EndlessStats {
    /** The points total. It only goes up. */
    points: number;
    /** The rated solves in a row; a rated miss sets it to 0. */
    run: number;
    best_run: number;
    /** The rated solves in the player's local day. */
    daily_solves: number;
}

/** The points a rated attempt earned; all 0 for a miss. */
export interface EndlessPoints {
    base: number;
    run_bonus: number;
    daily_bonus: number;
    total: number;
}

/** `puzzle` is null when no puzzle is available for the player. */
export type NextResponse =
    | { puzzle: null }
    | {
          puzzle: EndlessPuzzle;
          /** Null for anonymous players. */
          attempt_id: number | null;
          /** Null when the attempt is rated. */
          casual: EndlessCasualReason | null;
          /** The player's rating and deviation, in rating points. */
          rating: number;
          deviation: number;
          /** The signed-in player's totals; absent for anonymous players. */
          stats?: EndlessStats;
          /**
           * For a puzzle the player played before, when they last solved it, as an ISO time;
           * absent when they never solved it.
           */
          solved_at?: string;
      };

/** For a `void` outcome the server sends only `outcome`. */
export interface ResultResponse {
    outcome: EndlessOutcome;
    /** Packed moves from the root through the first wrong move; empty when there was none. */
    wrong_line?: string;
    rating_before?: number;
    rating_after?: number;
    /** The player's rating deviation after the attempt. */
    deviation_after?: number;
    /** True when the attempt was not rated; there are no rating fields then. */
    casual?: boolean;
    /** For a signed-in player's rated attempt: the points it earned. */
    points?: EndlessPoints;
    /** For a signed-in player's rated attempt: the totals after it. */
    stats?: EndlessStats;
}

/** The position flips of a board as shown, in the shape of the puzzle page's `TransformSettings`. */
export interface PositionTransform {
    transform_x: boolean;
    transform_h: boolean;
    transform_v: boolean;
}

export interface AnonymousRating {
    rating: number;
    deviation: number;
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
    /** True when goban reported a correct answer. */
    solved: boolean;
    hintUsed: boolean;
    /** The attempt is not rated, so an anonymous player's local rating does not change. */
    casual: boolean;
}

const ANONYMOUS_RATING_KEY = "endless-puzzles.anonymous-rating";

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
    const marks: EndlessBoard["marks"] = {};
    if (last_move) {
        marks.circle = last_move;
    }
    const groups: EndlessBoard["groups"] = {};
    if (target) {
        groups.target = target;
    }
    if (rival) {
        groups.rival = rival;
    }
    return { puzzle, marks, groups, bounds };
}

export function getAnonymousRating(): AnonymousRating {
    const stored = data.get(ANONYMOUS_RATING_KEY);
    if (
        stored &&
        Number.isFinite(stored.rating) &&
        Number.isFinite(stored.deviation) &&
        stored.deviation > 0
    ) {
        return { rating: stored.rating, deviation: stored.deviation };
    }
    const { rating, deviation } = new Glicko2Entry();
    return { rating, deviation };
}

/**
 * A one-match Glicko-2 update of the anonymous player's rating, stored locally.
 * glicko2_update clamps to the same bounds as the server's anonymous clamps. The volatility
 * is not stored, so each update starts from the default; its step 6 widens the deviation
 * before the match, which keeps the rating moving after many puzzles.
 */
function updateAnonymousRating(
    current: AnonymousRating,
    puzzle: EndlessPuzzle,
    solved: boolean,
): AnonymousRating {
    const { rating, deviation } = glicko2_update(
        new Glicko2Entry(current.rating, current.deviation),
        [[new Glicko2Entry(puzzle.rating, puzzle.deviation), solved ? 1 : 0]],
    );
    data.set(ANONYMOUS_RATING_KEY, { rating, deviation });
    return { rating, deviation };
}

interface NextQuery {
    difficulty?: EndlessDifficulty;
    puzzle_id?: number;
    rating?: number;
    deviation?: number;
}

/** Anonymous players send the rating kept in the browser. */
async function getNext(query: NextQuery): Promise<NextResponse> {
    if (data.get("user").anonymous) {
        const anonymous = getAnonymousRating();
        query.rating = anonymous.rating;
        query.deviation = anonymous.deviation;
    }
    return get(`${BASE}/next`, query);
}

export async function fetchNext(difficulty: EndlessDifficulty): Promise<NextResponse> {
    return getNext({ difficulty });
}

/**
 * Opens one puzzle, as from a link. The attempt is not rated, unless it is the signed-in
 * player's own open attempt. Rejects with `error_code` "not_found" when there is no such puzzle.
 */
export async function fetchPuzzle(puzzleId: number): Promise<NextResponse> {
    return getNext({ puzzle_id: puzzleId });
}

async function postResult(
    attemptId: number,
    moves: string,
    hintUsed: boolean,
): Promise<ResultResponse> {
    return post(`${BASE}/attempts/${attemptId}/result`, { moves, hint_used: hintUsed });
}

/** Rates the puzzle of a finished attempt, 1 to 5 stars. Rating again replaces the earlier stars. */
export async function postRating(attemptId: number, stars: number): Promise<void> {
    await post(`${BASE}/attempts/${attemptId}/rate`, { stars });
}

export type EndlessPuzzleState = "calibrating" | "active" | "retired";

/** The name of a puzzle state, as moderators see it. */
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

/**
 * The fields of the moderation detail response (`moderate/puzzles/<id>`) that the player
 * page uses. The full type is in the moderator-ui submodule.
 */
export interface EndlessModerationDetail {
    id: number;
    state: EndlessPuzzleState;
    /** On the v5 rank scale. */
    rank: number;
    /** In rating points. */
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

/**
 * Records the end of an attempt. A signed-in player's moves are mapped back to the served
 * orientation and posted, and the server grades them. An anonymous player is graded here:
 * only the local rating changes, and nothing is posted. A hint counts as a loss. A casual
 * attempt of an anonymous player changes nothing.
 */
export async function finishAttempt(finish: AttemptFinish): Promise<ResultResponse> {
    const { attemptId, puzzle } = finish;
    if (attemptId === null) {
        const solved = finish.solved && !finish.hintUsed;
        if (finish.casual) {
            return { outcome: solved ? "solved" : "failed", casual: true };
        }
        const before = getAnonymousRating();
        const after = updateAnonymousRating(before, puzzle, solved);
        return {
            outcome: solved ? "solved" : "failed",
            rating_before: before.rating,
            rating_after: after.rating,
            deviation_after: after.deviation,
        };
    }
    return postResult(
        attemptId,
        untransformMoves(finish.moves, finish.transform, puzzle.content.width),
        finish.hintUsed,
    );
}

/** The parts of a goban move tree node that retryPosition reads. */
export interface RetryNode {
    player: number;
    correct_answer: boolean;
    branches: RetryNode[];
    trunk_next?: RetryNode;
    parent: RetryNode | null;
}

function leadsToCorrectAnswer(node: RetryNode): boolean {
    if (node.correct_answer) {
        return true;
    }
    const next = node.trunk_next ? [node.trunk_next, ...node.branches] : node.branches;
    return next.some(leadsToCorrectAnswer);
}

/**
 * Where "Try again" goes after a wrong answer: the position just before the solver's first
 * move on the current line that leads to no correct answer. The solver plays the first move.
 * Null when there is no such move, so the puzzle starts over.
 */
export function retryPosition<T extends RetryNode>(current: T): T | null {
    const path: RetryNode[] = [];
    for (let node: RetryNode | null = current; node; node = node.parent) {
        path.unshift(node);
    }
    const solver = path[1]?.player;
    const wrong = path.slice(1).find((n) => n.player === solver && !leadsToCorrectAnswer(n));
    return (wrong?.parent as T | null | undefined) ?? null;
}

/**
 * Builds a goban heatmap, indexed [y][x], of the first-turn wrong moves: the wrong lines of
 * one move. Longer lines start from other positions, so they are not drawn on the initial
 * position. The most common move maps to 1 and the others scale linearly. Moves that are
 * off the board are ignored.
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

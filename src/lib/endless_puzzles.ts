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

import { PuzzleConfig } from "goban";
import * as data from "@/lib/data";
import { get, post } from "@/lib/requests";
import { rating_to_rank } from "@/lib/rank_utils";

export type EndlessDifficulty = "easier" | "normal" | "harder";
export type EndlessGoal = "live" | "kill" | "race" | "gain";
export type EndlessOutcome = "solved" | "failed" | "void";

/** A puzzle as stored by the server: a goban PuzzleConfig plus the endless-mode fields. */
export interface EndlessPuzzleContent extends PuzzleConfig {
    goal: EndlessGoal;
    /** Packed coordinates of the stones the goal is about. */
    target: string;
    /** Packed coordinates of the opposing group, for `race`. */
    rival?: string;
    /** The crop, or absent for the whole board. */
    bounds?: { top: number; bottom: number; left: number; right: number };
    /** Packed coordinates of the area of the fight. */
    region?: string;
    /** Packed coordinate of the last move played. */
    last_move?: string;
}

export interface EndlessPuzzle {
    id: number;
    revision: number;
    content: EndlessPuzzleContent;
    /** Present for anonymous players only. */
    rating?: number;
    deviation?: number;
}

/** `puzzle` is null when no puzzle is available for the player. */
export interface NextResponse {
    puzzle: EndlessPuzzle | null;
    /** Null for anonymous players. */
    attempt_id?: number | null;
    /** The signed-in player's current rank index (v5 scale). */
    rank?: number;
    deviation?: number;
}

/** For a `void` outcome the server sends only `outcome`. */
export interface ResultResponse {
    outcome: EndlessOutcome;
    first_wrong_move?: string | null;
    rating_before?: number;
    rating_after?: number;
    rank?: number;
    puzzle_rank?: number;
}

export interface AnonymousRating {
    rating: number;
    deviation: number;
}

export interface MoveTransform {
    transpose: boolean;
    flipH: boolean;
    flipV: boolean;
}

export interface AttemptFinish {
    /** Null for anonymous players, whose attempts the server does not record. */
    attemptId: number | null | undefined;
    puzzle: EndlessPuzzle;
    /** The packed moves as played on the board on screen. */
    moves: string;
    /** The transform applied to the board on screen. */
    transform: MoveTransform;
    /** True when goban reported a correct answer. */
    solved: boolean;
    hintUsed: boolean;
}

const ANONYMOUS_RATING_KEY = "endless-puzzles.anonymous-rating";
const DEFAULT_RATING = 1500;
const DEFAULT_DEVIATION = 350;
const MIN_DEVIATION = 30;
const MAX_DEVIATION = 350;
const MIN_RATING = 100;
const MAX_RATING = 6000;
const GLICKO_Q = Math.LN10 / 400;

const BASE = "endless_puzzles";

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
    return { rating: DEFAULT_RATING, deviation: DEFAULT_DEVIATION };
}

function glickoG(deviation: number): number {
    return (
        1 / Math.sqrt(1 + (3 * GLICKO_Q * GLICKO_Q * deviation * deviation) / (Math.PI * Math.PI))
    );
}

/**
 * A single-match Glicko-1 update of the anonymous player's rating, stored locally.
 * A hint counts as a loss, so callers pass `solved = false` for it.
 */
export function updateAnonymousRating(
    current: AnonymousRating,
    puzzle: { rating: number; deviation: number },
    solved: boolean,
): AnonymousRating {
    const g = glickoG(puzzle.deviation);
    const expected = 1 / (1 + Math.pow(10, (-g * (current.rating - puzzle.rating)) / 400));
    const d2_inverse = GLICKO_Q * GLICKO_Q * g * g * expected * (1 - expected);
    const precision = 1 / (current.deviation * current.deviation) + d2_inverse;

    const rating = current.rating + (GLICKO_Q / precision) * g * ((solved ? 1 : 0) - expected);
    const deviation = Math.sqrt(1 / precision);

    const updated = {
        rating: Math.min(MAX_RATING, Math.max(MIN_RATING, rating)),
        deviation: Math.min(MAX_DEVIATION, Math.max(MIN_DEVIATION, deviation)),
    };
    data.set(ANONYMOUS_RATING_KEY, updated);
    return updated;
}

export async function fetchNext(difficulty: EndlessDifficulty): Promise<NextResponse> {
    const query: { difficulty: EndlessDifficulty; rating?: number; deviation?: number } = {
        difficulty,
    };
    if (data.get("user").anonymous) {
        const anonymous = getAnonymousRating();
        query.rating = anonymous.rating;
        query.deviation = anonymous.deviation;
    }
    return get(`${BASE}/next`, query);
}

export async function postResult(
    attemptId: number,
    moves: string,
    hintUsed: boolean,
): Promise<ResultResponse> {
    return post(`${BASE}/attempts/${attemptId}/result`, { moves, hint_used: hintUsed });
}

export async function postVote(attemptId: number, vote: -1 | 0 | 1): Promise<void> {
    await post(`${BASE}/attempts/${attemptId}/vote`, { vote });
}

/**
 * Maps packed moves played on a transformed board back to the served orientation.
 * `PuzzleTransform` transposes, then flips horizontally, then flips vertically, so the
 * inverse applies the flips in the opposite order and transposes last.
 * Assumes a square board of the given `size`.
 */
export function untransformMoves(moves: string, t: MoveTransform, size: number): string {
    let out = "";
    for (let i = 0; i + 1 < moves.length; i += 2) {
        let x = moves.charCodeAt(i) - 97;
        let y = moves.charCodeAt(i + 1) - 97;
        if (t.flipV) {
            y = size - 1 - y;
        }
        if (t.flipH) {
            x = size - 1 - x;
        }
        if (t.transpose) {
            [x, y] = [y, x];
        }
        out += String.fromCharCode(97 + x, 97 + y);
    }
    return out;
}

/**
 * Records the end of an attempt. A signed-in player's moves are mapped back to the served
 * orientation and posted, and the server grades them. An anonymous player is graded here:
 * only the local rating changes, and nothing is posted. A hint counts as a loss.
 */
export async function finishAttempt(finish: AttemptFinish): Promise<ResultResponse> {
    const { attemptId, puzzle } = finish;
    if (attemptId === null || attemptId === undefined) {
        const solved = finish.solved && !finish.hintUsed;
        const outcome = solved ? "solved" : "failed";
        if (puzzle.rating === undefined || puzzle.deviation === undefined) {
            return { outcome };
        }
        const before = getAnonymousRating();
        const after = updateAnonymousRating(
            before,
            { rating: puzzle.rating, deviation: puzzle.deviation },
            solved,
        );
        return {
            outcome,
            rating_before: before.rating,
            rating_after: after.rating,
            rank: rating_to_rank(after.rating),
        };
    }
    const size = puzzle.content.width ?? 19;
    return postResult(
        attemptId,
        untransformMoves(finish.moves, finish.transform, size),
        finish.hintUsed,
    );
}

/**
 * Builds a goban heatmap, indexed [y][x], from counts of first wrong moves keyed by packed
 * coordinate. The most common move maps to 1 and the others scale linearly. Coordinates that
 * are malformed or off the board are ignored.
 */
export function wrongMoveHeatmap(
    wrong_moves: Record<string, number>,
    width: number,
    height: number,
): number[][] {
    const heatmap: number[][] = Array.from({ length: height }, () => Array(width).fill(0));
    let max = 0;
    const points: Array<{ x: number; y: number; count: number }> = [];
    for (const [move, count] of Object.entries(wrong_moves)) {
        if (move.length !== 2 || !(count > 0)) {
            continue;
        }
        const x = move.charCodeAt(0) - 97;
        const y = move.charCodeAt(1) - 97;
        if (x < 0 || x >= width || y < 0 || y >= height) {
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

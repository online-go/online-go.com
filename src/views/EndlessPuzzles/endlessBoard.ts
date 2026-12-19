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
    GobanRenderer,
    GobanRendererConfig,
    GroupHighlight,
    GroupHighlightStyle,
    MoveTree,
    PuzzleConfig,
} from "goban";
import { dup } from "@/lib/misc";
import * as preferences from "@/lib/preferences";
import { EndlessBoard, EndlessPuzzle, splitContent, untransformMoves } from "@/lib/endless_puzzles";
import { puzzlePlayConfig } from "@/views/Puzzle/PuzzleEditing";
import { PuzzleTransform, TransformSettings } from "@/views/Puzzle/PuzzleTransform";

function transformPacked(
    transform: PuzzleTransform,
    puzzle: PuzzleConfig,
    moves: string,
    width: number,
    height: number,
): string {
    return encodeMoves(
        transform.transformCoordinates(puzzle, decodeMoves(moves, width, height), width, height),
    );
}

/** Maps packed moves shown with transform `from` to the same moves shown with transform `to`. */
export function retransformMoves(
    moves: string,
    board: EndlessBoard,
    from: TransformSettings,
    to: TransformSettings,
): string {
    const { width, height } = board.puzzle;
    return transformPacked(
        new PuzzleTransform(to),
        board.puzzle,
        untransformMoves(moves, from, width),
        width,
        height,
    );
}

/** Plays packed `moves` from the start of the puzzle, and returns the position they reach. */
export function playMoves(goban: GobanRenderer, moves: string): MoveTree {
    const engine = goban.engine;
    engine.jumpTo(engine.move_tree);
    for (const { x, y } of decodeMoves(moves, engine.width, engine.height)) {
        engine.place(x, y, true, false, true, false, false);
    }
    return engine.cur_move;
}

/** Maps the served crop onto the board as shown. */
function transformBounds(
    transform: PuzzleTransform,
    puzzle: PuzzleConfig,
    bounds: GobanBounds,
    width: number,
    height: number,
): GobanBounds {
    const a = { x: bounds.left, y: bounds.top };
    const b = { x: bounds.right, y: bounds.bottom };
    transform.transformCoordinate(puzzle, a, width, height);
    transform.transformCoordinate(puzzle, b, width, height);
    return {
        left: Math.min(a.x, b.x),
        right: Math.max(a.x, b.x),
        top: Math.min(a.y, b.y),
        bottom: Math.max(a.y, b.y),
    };
}

/** The served puzzle, its marks and its crop, as shown with the transform applied. */
export function transformedBoard(puzzle: EndlessPuzzle, settings: TransformSettings): EndlessBoard {
    const { width, height } = puzzle.content;
    const board = splitContent(puzzle.content);
    const transform = new PuzzleTransform(settings);
    transform.transformPuzzle(board.puzzle);
    const transformed = <T extends Record<string, string | undefined>>(packed: T): T =>
        Object.fromEntries(
            Object.entries(packed).map(([key, moves]) => [
                key,
                transformPacked(transform, board.puzzle, moves ?? "", width, height),
            ]),
        ) as T;
    return {
        puzzle: board.puzzle,
        marks: transformed(board.marks),
        groups: transformed(board.groups),
        bounds:
            board.bounds && transformBounds(transform, board.puzzle, board.bounds, width, height),
    };
}

/** The target and rival groups of `board`, drawn in `style`; none when not `shown`. */
export function groupHighlights(
    board: EndlessBoard,
    style: GroupHighlightStyle,
    shown: boolean,
): GroupHighlight[] {
    if (!shown) {
        return [];
    }
    return (["target", "rival"] as const).flatMap((kind) => {
        const stones = board.groups[kind];
        return stones ? [{ stones, kind, expand: "chain" as const, style }] : [];
    });
}

/**
 * The goban config to play `board`, with the marked stones from the preferences. The board
 * shows the zoomed area when zoom is on, unless `zoomedOut`.
 */
export function gobanConfig(
    board: EndlessBoard,
    board_div: HTMLDivElement,
    move_tree_container: HTMLElement | undefined,
    zoomedOut = false,
): GobanRendererConfig {
    const puzzle = dup(board.puzzle);
    return {
        ...puzzlePlayConfig(
            puzzle,
            board_div,
            preferences.get("puzzle.zoom") && !zoomedOut ? board.bounds : undefined,
        ),
        puzzle_description: "",
        puzzle_player_move_mode: puzzle.puzzle_player_move_mode ?? "free",
        puzzle_opponent_move_mode: "automatic",
        marks: { ...board.marks },
        group_highlights: groupHighlights(
            board,
            preferences.get("endless-puzzles.highlight-style"),
            preferences.get("endless-puzzles.highlight-always"),
        ),
        move_tree_container,
    };
}

/** The address of a puzzle, for links to it; with no key, the address of the page. */
export function puzzlePath(key?: string | null): string {
    return key ? `/puzzles/endless/${key}` : "/puzzles/endless";
}

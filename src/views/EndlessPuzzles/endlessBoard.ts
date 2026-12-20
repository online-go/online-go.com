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
    GobanEngine,
    GobanRenderer,
    GobanRendererConfig,
    GroupHighlight,
    GroupHighlightStyle,
    MoveTree,
} from "goban";
import { dup } from "@/lib/misc";
import * as preferences from "@/lib/preferences";
import type { EndlessPuzzleReportContext } from "@/components/Report";
import { EndlessBoard, EndlessPuzzle, splitContent, untransformMoves } from "@/lib/endless_puzzles";
import { puzzlePlayConfig } from "@/views/Puzzle/PuzzleEditing";
import { PuzzleTransform, TransformSettings } from "@/views/Puzzle/PuzzleTransform";

function transformPacked(
    transform: PuzzleTransform,
    puzzle: EndlessBoard["puzzle"],
    moves: string,
): string {
    const { width, height } = puzzle;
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
    return transformPacked(
        new PuzzleTransform(to),
        board.puzzle,
        untransformMoves(moves, from, board.puzzle.width),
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

function transformBounds(
    transform: PuzzleTransform,
    puzzle: EndlessBoard["puzzle"],
    bounds: GobanBounds,
): GobanBounds {
    const a = { x: bounds.left, y: bounds.top };
    const b = { x: bounds.right, y: bounds.bottom };
    transform.transformCoordinate(puzzle, a, puzzle.width, puzzle.height);
    transform.transformCoordinate(puzzle, b, puzzle.width, puzzle.height);
    return {
        left: Math.min(a.x, b.x),
        right: Math.max(a.x, b.x),
        top: Math.min(a.y, b.y),
        bottom: Math.max(a.y, b.y),
    };
}

/** The served puzzle, its marks and its crop, as shown with the transform applied. */
export function transformedBoard(
    { content }: EndlessPuzzle,
    settings: TransformSettings,
): EndlessBoard {
    const { puzzle, marks, groups, bounds } = splitContent(content);
    const transform = new PuzzleTransform(settings);
    transform.transformPuzzle(puzzle);
    const shown = (moves?: string) => moves && transformPacked(transform, puzzle, moves);
    return {
        puzzle,
        marks: { circle: shown(marks.circle) },
        groups: { target: shown(groups.target), rival: shown(groups.rival) },
        bounds: bounds && transformBounds(transform, puzzle, bounds),
    };
}

/** What a report says about the position on the board, in the orientation of the server. */
export function reportContext(
    attempt_id: number,
    revision: number,
    settings: TransformSettings,
    { cur_move, width, height }: GobanEngine,
): EndlessPuzzleReportContext {
    const line: MoveTree[] = [];
    for (let node = cur_move; node.parent; node = node.parent) {
        line.unshift(node);
    }
    // Encodes only the coordinates, as goban writes an edited move in another format.
    const moves = untransformMoves(
        encodeMoves(line.map(({ x, y }) => ({ x, y }))),
        settings,
        width,
    );
    const black = settings.transform_color ? 2 : 1;
    return {
        attempt_id,
        revision,
        transform: {
            transpose: settings.transform_x,
            flip_x: settings.transform_h,
            flip_y: settings.transform_v,
            swap_colors: settings.transform_color,
        },
        viewed_moves: decodeMoves(moves, width, height).map(({ x, y }, i) => ({
            x,
            y,
            color: line[i].player === black ? "black" : "white",
        })),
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

/** The goban config to play `board`, zoomed and with the marked stones as the preferences say. */
export function gobanConfig(
    board: EndlessBoard,
    board_div: HTMLDivElement,
    move_tree_container: HTMLElement | undefined,
    zoomedOut: boolean,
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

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

/*
 * Drawing of `ai-analyze-position` results on a board: the AI's candidate moves as a
 * heatmap, the score or win rate change of each well explored move, and the AI's choice
 * as a blue circle.
 */

import * as preferences from "@/lib/preferences";
import { JGOFNumericPlayerColor, ColoredCircle, MoveTree, GobanRenderer, JGOFMove } from "goban";
import { trimMaxMoves } from "./utils";
import { resolveQualityPalette, withAlpha } from "./generateHeatmapAndMarks";

/** One line the AI read, its first move first. */
export interface PositionAnalysisBranch {
    moves: JGOFMove[];
    visits: number;
    score: number;
    win_rate: number;
}

/** A result on an `ai-position-analysis-stream-*` channel. */
export interface PositionAnalysisData {
    /** The `stringifyBoardState` of the position analyzed. */
    board_string: string;
    analysis: {
        score: number;
        win_rate: number;
        /** The AI's choice first. */
        branches: PositionAnalysisBranch[];
    };
    final?: boolean;
    intermediate?: boolean;
}

/** The key of a position in the analysis caches and messages. */
export function stringifyBoardState(move: MoveTree): string {
    return move.state.board.reduce((a, b) => a + b.reduce((a, b) => a + b, ""), "");
}

export function clearAnalysis(goban: GobanRenderer) {
    goban.setMarks({}, true); /* draw the remaining AI sequence as ghost marks, if any */
    goban.setHeatmap(undefined, true);
    goban.setColoredCircles([], false);
}

/** Draws the analysis of the current move, unless the player turned the AI review off. */
export function renderAnalysis(goban: GobanRenderer, data: PositionAnalysisData) {
    if (!preferences.get("ai-review-enabled")) {
        return;
    }
    const next_player: JGOFNumericPlayerColor =
        goban.engine.cur_move.player === JGOFNumericPlayerColor.BLACK
            ? JGOFNumericPlayerColor.WHITE
            : JGOFNumericPlayerColor.BLACK;
    drawAnalysis(goban, data, next_player);
}

/**
 * Draws the analysis of the current move. `next_player` is the player to move in that
 * position; the score and win rate changes are from that player's side.
 */
export function drawAnalysis(
    goban: GobanRenderer,
    data: PositionAnalysisData,
    next_player: JGOFNumericPlayerColor,
) {
    const use_score = preferences.get("ai-review-use-score");

    const analysis = data.analysis;
    const branches = analysis.branches;

    const total_visits = branches.reduce((a: number, b) => a + b.visits, 0);

    let marks: { [mark: string]: string } = {};
    const colored_circles: ColoredCircle[] = [];
    let heatmap: Array<Array<number>> | null = null;
    heatmap = [];
    for (let y = 0; y < goban.engine.height; y++) {
        const r: number[] = [];
        for (let x = 0; x < goban.engine.width; x++) {
            r.push(0);
        }
        heatmap.push(r);
    }
    for (let i = 0; i < branches.length; ++i) {
        const branch = branches[i];
        const mv = branch.moves[0];

        if (mv === undefined || mv.x === -1) {
            continue;
        }

        if (goban.engine.board[mv.y][mv.x]) {
            const location_pretty_coord = goban.engine.prettyCoordinates(mv.x, mv.y);
            console.error(
                `ERROR: AI is suggesting moves on intersection ${location_pretty_coord} that have already been played, this is likely a move indexing error or an illegal board state.`,
            );
        }

        heatmap[mv.y][mv.x] = branch.visits / total_visits;

        const delta: number = use_score
            ? next_player === JGOFNumericPlayerColor.WHITE
                ? analysis.score - branch.score
                : branch.score - analysis.score
            : 100 *
              (next_player === JGOFNumericPlayerColor.WHITE
                  ? analysis.win_rate - branch.win_rate
                  : branch.win_rate - analysis.win_rate);

        let key = delta.toFixed(1);
        if (key === "0.0" || key === "-0.0") {
            key = "0";
        }
        // only show numbers for well explored moves
        // show number for AI choice and played moves[0] as well
        if (
            mv &&
            (i === 0 ||
                //true || // debugging
                branch.visits >= Math.min(50, 0.1 * total_visits))
        ) {
            if (parseFloat(key).toPrecision(2).length < key.length) {
                key = parseFloat(key).toPrecision(2);
            }
            goban.setSubscriptMark(mv.x, mv.y, key, true);
        }

        const circle: ColoredCircle = {
            move: branch.moves[0],
            color: "rgba(0,0,0,0)",
        };

        // blue move, not what player made
        if (i === 0) {
            goban.setMark(mv.x, mv.y, "blue_move", true, true);
            circle.border_width = 0.2;
            const blue_move = resolveQualityPalette().blue_move;
            circle.border_color = blue_move;
            circle.color = withAlpha(blue_move, 0.7);
            colored_circles.push(circle);
        }
    }

    // Reduce moves shown to the variation-move-count from settings
    marks = trimMaxMoves(marks);

    try {
        /* draw the remaining AI sequence as ghost marks, if any */
        goban.setMarks(marks, true, true);
        goban.setHeatmap(heatmap, true);
        goban.setColoredCircles(colored_circles, false);
    } catch (e) {
        console.error(e);
    }
}

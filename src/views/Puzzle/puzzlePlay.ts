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

import type { GobanRenderer } from "goban";
import * as preferences from "@/lib/preferences";
import { sfx } from "@/lib/sfx";

/** Removes the hint marks from the moves after the current one. */
export function clearHintMarks(goban: GobanRenderer): void {
    goban.engine.cur_move.branches.forEach((branch) =>
        goban.deleteCustomMark(branch.x, branch.y, "hint", true),
    );
}

/**
 * Marks the next moves that lead to a correct answer. Returns false, and marks nothing, when
 * the current move is already a correct answer.
 */
export function showHintMarks(goban: GobanRenderer): boolean {
    if (goban.engine.cur_move.correct_answer) {
        return false;
    }
    goban.engine.cur_move.findBranchesWithCorrectAnswer().forEach((branch) => {
        goban.setCustomMark(branch.x, branch.y, "hint", true);
    });
    return true;
}

/** Plays the pass or fail sound for an answer, when the puzzle sound preference is on. */
export function playPuzzleSound(correct: boolean): void {
    if (preferences.get("puzzle.sound")) {
        sfx.play(correct ? "tutorial-pass" : "tutorial-fail");
    }
}

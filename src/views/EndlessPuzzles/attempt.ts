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
    AttemptFinish,
    EndlessBoard,
    EndlessCasualReason,
    EndlessPuzzle,
    RetrySolve,
} from "@/lib/endless_puzzles";
import { TransformSettings } from "@/views/Puzzle/PuzzleTransform";
import { transformedBoard } from "./endlessBoard";

/** An attempt at a puzzle. */
export interface Attempt {
    puzzle: EndlessPuzzle;
    /** Null for anonymous players and in review mode. */
    attemptId: number | null;
    /** The code that opens the puzzle; null for a taster puzzle and in review mode. */
    code: string | null;
    /** The code or id in the address; null for a taster puzzle, which stays at the page's. */
    pathKey: string | null;
    /** A moderator opened the puzzle from the moderator panel, so nothing is posted. */
    review: boolean;
    /** Why the attempt is not rated; null when it is. */
    casual: EndlessCasualReason | null;
    /** When the player last solved this puzzle before, as an ISO time; null when never. */
    solvedAt: string | null;
    /** When the attempt was first served, as a `Date.now()` time. */
    startedAt: number;
    transform: TransformSettings;
    /** The puzzle, marks and crop as shown, with the transform applied. */
    board: EndlessBoard;
    /** The first answer. It is kept to send again when the server did not record it. */
    answer: AttemptFinish | null;
    /** The player reached a correct answer, at the first or a later try. */
    solved: boolean;
    /** The player saw a hint, the move tree or the AI analysis. */
    hintShown: boolean;
    /** The server recorded the attempt as a rated miss. */
    missed: boolean;
    /**
     * The first correct line after a miss without help, while it waits for the server to record
     * the miss; then "sent". Null again when sending fails, so that a later solve can send again.
     */
    retry: RetrySolve | "sent" | null;
    /** The AI analysis zoomed the board out. It stays so until the player tries again. */
    zoomedOut: boolean;
}

/** A new attempt: rated, and started now, unless `fields` says otherwise. */
export function newAttempt(
    fields: Pick<Attempt, "puzzle" | "pathKey" | "transform"> & Partial<Attempt>,
): Attempt {
    return {
        attemptId: null,
        code: null,
        review: false,
        casual: null,
        solvedAt: null,
        startedAt: Date.now(),
        board: transformedBoard(fields.puzzle, fields.transform),
        answer: null,
        solved: false,
        hintShown: false,
        missed: false,
        retry: null,
        zoomedOut: false,
        ...fields,
    };
}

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

import * as React from "react";
import { pgettext } from "@/lib/translate";
import { EndlessCasualReason, ResultResponse } from "@/lib/endless_puzzles";
import "./EndlessPuzzleResult.css";

/** The Correct! or Incorrect banner shown for the position on the board. */
export type Feedback = "correct" | "wrong" | null;

interface EndlessPuzzleResultProps {
    /**
     * Null when the result is not known: the server did not record it, or recorded it on an
     * earlier send whose reply was lost.
     */
    result: ResultResponse | null;
    /** Given when the server did not record the result, to send it again. */
    onSendAgain?: () => void;
    /** The Correct! or Incorrect banner shown above, if any. */
    feedback: Feedback;
    /** Why the attempt is not rated; null when it is. */
    casual: EndlessCasualReason | null;
}

function notRatedText(casual: EndlessCasualReason): string {
    switch (casual) {
        case "link":
            return pgettext(
                "Endless puzzles: the result does not change the rating",
                "Not rated: opened from a link",
            );
        case "played":
            return pgettext(
                "Endless puzzles: the result does not change the rating",
                "Not rated: played before",
            );
    }
}

/**
 * The result of the first try: solved or not. The outcome line shows only when no Correct!
 * or Incorrect banner is shown above. An attempt that is not rated says why. When the server
 * did not record the result, it says so and offers to send it again.
 */
export function EndlessPuzzleResult({
    result,
    feedback,
    casual,
    onSendAgain,
}: EndlessPuzzleResultProps): React.ReactElement {
    const solved = result?.outcome === "solved";

    if (onSendAgain) {
        return (
            <div className="EndlessPuzzleResult">
                <div className="outcome">
                    {pgettext("Endless puzzle outcome", "Your result could not be recorded.")}
                </div>
                <button onClick={onSendAgain}>
                    {pgettext(
                        "Endless puzzles: send the result again after it could not be recorded",
                        "Send again",
                    )}
                </button>
            </div>
        );
    }

    return (
        <div className="EndlessPuzzleResult">
            {result && feedback === null && (
                <div className={"outcome " + (solved ? "solved" : "failed")}>
                    <i className={"fa " + (solved ? "fa-check-circle-o" : "fa-times-circle-o")} />{" "}
                    {solved
                        ? pgettext("Endless puzzle outcome", "Solved")
                        : pgettext("Endless puzzle outcome", "Not solved")}
                </div>
            )}

            {casual && result && <div className="not-rated">{notRatedText(casual)}</div>}

            <div className="explore">
                {pgettext(
                    "Endless puzzles: shown after the result is recorded",
                    "You can keep playing, or step through the moves to see the solution.",
                )}
            </div>
        </div>
    );
}

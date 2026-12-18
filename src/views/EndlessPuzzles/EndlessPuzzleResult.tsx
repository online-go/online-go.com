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
import { AttemptFinish, EndlessCasualReason, ResultResponse } from "@/lib/endless_puzzles";
import "./EndlessPuzzleResult.css";

/** The Correct! or Incorrect banner shown for the position on the board. */
export type Feedback = "correct" | "wrong" | null;

interface EndlessPuzzleResultProps {
    answer: AttemptFinish;
    result: ResultResponse | null;
    finished: boolean;
    onSendAgain?: () => void;
    feedback: Feedback;
    casual: EndlessCasualReason | null;
    /** The player missed, and a correct answer without help now still earns points. */
    retryEarnsPoints: boolean;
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

/** Use the board's first answer until the result arrives. Skip a matching banner. */
function firstTryText(
    answer: AttemptFinish,
    feedback: Feedback,
    result: ResultResponse | null,
): string | null {
    const solved = result ? result.outcome === "solved" : answer.solved;
    if (!solved && answer.hintUsed) {
        return result
            ? pgettext("Endless puzzle outcome", "Not solved on the first try (hint used)")
            : pgettext("Endless puzzle first answer", "You used a hint on your first try.");
    }
    if (feedback === (solved ? "correct" : "wrong")) {
        return null;
    }
    if (!result) {
        return solved
            ? pgettext("Endless puzzle first answer", "Your first answer was correct.")
            : pgettext("Endless puzzle first answer", "Your first answer was incorrect.");
    }
    return solved
        ? pgettext("Endless puzzle outcome", "Solved on the first try")
        : pgettext("Endless puzzle outcome", "Not solved on the first try");
}

/** Keep the first answer separate from feedback for the current board position. */
export function EndlessPuzzleResult({
    answer,
    result,
    finished,
    feedback,
    casual,
    retryEarnsPoints,
    onSendAgain,
}: EndlessPuzzleResultProps): React.ReactElement {
    const statusId = React.useId();

    if (finished && (!result || result.outcome === "void")) {
        return (
            <div className="EndlessPuzzleResult" role="status">
                <div className="explore">
                    {result
                        ? pgettext("Endless puzzles: void result", "This puzzle does not count.")
                        : pgettext(
                              "Endless puzzles: already finished",
                              "Attempt already finished. Result details are unavailable. Further play is practice.",
                          )}
                </div>
            </div>
        );
    }

    const solved = result?.outcome === "solved";
    const rated = answer.attemptId !== null && !casual && result !== null && !result.casual;
    const firstTry = firstTryText(answer, feedback, result);
    let guidance: string | null = null;
    if (feedback === "correct" && !answer.solved) {
        guidance = rated
            ? pgettext(
                  "Endless puzzles: correct after a rated miss or hint",
                  "This solve is practice and does not affect your rating.",
              )
            : pgettext(
                  "Endless puzzles: correct after a miss or hint",
                  "You solved it in practice.",
              );
    } else if (rated && retryEarnsPoints) {
        guidance = pgettext(
            "Endless puzzles: after a rated miss without a hint",
            "Only your first try can affect your rating. You can still earn points if you solve it now without hints or Explore answer.",
        );
    } else if (feedback !== "correct" || result?.outcome === "failed") {
        guidance = rated
            ? pgettext(
                  "Endless puzzles: rated attempt",
                  "Only your first try can affect your rating. Further play is practice.",
              )
            : pgettext("Endless puzzles: after the first answer", "Further play is practice.");
    } else if (result) {
        guidance = pgettext(
            "Endless puzzles: shown after the result is recorded",
            "You can keep playing, or step through the moves to see the solution.",
        );
    }

    return (
        <div className="EndlessPuzzleResult">
            <div className="explore" role="status" id={statusId}>
                {firstTry && result && !feedback ? (
                    <div className={"outcome " + (solved ? "solved" : "failed")}>
                        <i
                            aria-hidden="true"
                            className={"fa " + (solved ? "fa-check-circle-o" : "fa-times-circle-o")}
                        />{" "}
                        {firstTry}
                    </div>
                ) : (
                    firstTry && <div>{firstTry}</div>
                )}
                {casual && <div className="not-rated">{notRatedText(casual)}</div>}
                {!finished && !onSendAgain && answer.attemptId !== null && (
                    <div className="submitting">
                        {pgettext(
                            "Endless puzzles: sending the first answer",
                            "Sending your first answer...",
                        )}
                    </div>
                )}
                {onSendAgain && (
                    <div>
                        {pgettext(
                            "Endless puzzles: no confirmation from the server",
                            "Could not confirm your result. Send your first answer again.",
                        )}
                    </div>
                )}
                {guidance}
            </div>
            {onSendAgain && (
                <button onClick={onSendAgain} aria-describedby={statusId}>
                    {pgettext(
                        "Endless puzzles: send the result again after it could not be recorded",
                        "Send again",
                    )}
                </button>
            )}
        </div>
    );
}

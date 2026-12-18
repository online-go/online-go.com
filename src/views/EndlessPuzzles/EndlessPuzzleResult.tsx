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
    /** The player reached a correct answer, at the first or a later try. */
    solved: boolean;
    exploring: boolean;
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

/** What an answer that is not recorded yet says, unless the banner already says it. */
function unsentAnswerText(answer: AttemptFinish, feedback: Feedback): string | null {
    if (answer.hintUsed) {
        return pgettext("Endless puzzle first answer", "You used a hint on your first try.");
    }
    if (feedback === (answer.solved ? "correct" : "wrong")) {
        return null;
    }
    return answer.solved
        ? pgettext("Endless puzzle first answer", "Your first answer was correct.")
        : pgettext("Endless puzzle first answer", "Your first answer was incorrect.");
}

/** Shows how the attempt stands, and what the Correct! or Incorrect banner does not say. */
export function EndlessPuzzleResult({
    answer,
    result,
    finished,
    feedback,
    casual,
    solved,
    exploring,
    onSendAgain,
}: EndlessPuzzleResultProps): React.ReactElement {
    const statusId = React.useId();

    if (result?.outcome === "void") {
        return (
            <div className="EndlessPuzzleResult">
                <div className="status" role="status">
                    {pgettext("Endless puzzles: void result", "This puzzle does not count.")}
                </div>
            </div>
        );
    }

    const solvedFirst = result ? result.outcome === "solved" : answer.solved;
    const practiceSolve = solved && !solvedFirst && feedback !== "wrong";
    const trying = !solved && !solvedFirst && !feedback && !exploring && !onSendAgain;

    return (
        <div className="EndlessPuzzleResult">
            <div className="status" role="status" id={statusId}>
                {practiceSolve && (
                    <div>
                        {pgettext(
                            "Endless puzzles: correct after a miss or hint",
                            "You solved it in practice.",
                        )}
                    </div>
                )}
                {trying && (
                    <div>
                        {answer.hintUsed
                            ? pgettext(
                                  "Endless puzzles: encouragement to play on after a hint",
                                  "Give it a try",
                              )
                            : pgettext(
                                  "Endless puzzles: encouragement to play on after a wrong answer",
                                  "Keep going!",
                              )}
                    </div>
                )}
                {result && solvedFirst && !feedback && (
                    <div className="solved">
                        <i aria-hidden="true" className="fa fa-check-circle-o" />{" "}
                        {pgettext("Endless puzzle outcome", "Solved on the first try")}
                    </div>
                )}
                {result && solvedFirst && feedback === "correct" && (
                    <div>
                        {pgettext(
                            "Endless puzzles: shown after the result is recorded",
                            "You can keep playing, or step through the moves to see the solution.",
                        )}
                    </div>
                )}
                {casual && <div>{notRatedText(casual)}</div>}
                {finished && !result && (
                    <div>
                        {pgettext(
                            "Endless puzzles: already finished",
                            "Attempt already finished. Result details are unavailable.",
                        )}
                    </div>
                )}
                {!finished && !onSendAgain && answer.attemptId !== null && (
                    <div>
                        {pgettext(
                            "Endless puzzles: sending the first answer",
                            "Sending your first answer...",
                        )}
                    </div>
                )}
                {onSendAgain && (
                    <div>
                        {unsentAnswerText(answer, feedback)}{" "}
                        {pgettext(
                            "Endless puzzles: no confirmation from the server",
                            "Could not confirm your result. Send your first answer again.",
                        )}
                    </div>
                )}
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

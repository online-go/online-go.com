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
import { interpolate, pgettext } from "@/lib/translate";
import { errorAlerter } from "@/lib/misc";
import { rankString } from "@/lib/rank_utils";
import { postVote, ResultResponse } from "@/lib/endless_puzzles";
import { openReport } from "@/components/Report";
import "./EndlessPuzzleResult.css";

interface EndlessPuzzleResultProps {
    /** Null when the result could not be recorded. */
    result: ResultResponse | null;
    /** Null for anonymous players, who cannot vote or report. Voting also needs a recorded result. */
    attemptId: number | null | undefined;
    puzzleId: number;
    loadingNext: boolean;
    onNext: () => void;
}

type Vote = -1 | 0 | 1;

function signed(n: number): string {
    return n > 0 ? `+${n}` : `${n}`;
}

export function EndlessPuzzleResult({
    result,
    attemptId,
    puzzleId,
    loadingNext,
    onNext,
}: EndlessPuzzleResultProps): React.ReactElement {
    const [vote, setVote] = React.useState<Vote>(0);
    const signedIn = attemptId !== null && attemptId !== undefined;

    const castVote = (value: Vote) => {
        if (!signedIn) {
            return;
        }
        const next: Vote = vote === value ? 0 : value;
        postVote(attemptId, next)
            .then(() => setVote(next))
            .catch(errorAlerter);
    };

    const report = () => {
        openReport({ reported_endless_puzzle_id: puzzleId, report_type: "endless_puzzle" });
    };

    const solved = result?.outcome === "solved";
    const ratingChange =
        result?.rating_before !== undefined && result?.rating_after !== undefined
            ? Math.round(result.rating_after - result.rating_before)
            : null;

    return (
        <div className="EndlessPuzzleResult">
            {result ? (
                <div className={"outcome " + (solved ? "solved" : "failed")}>
                    <i className={"fa " + (solved ? "fa-check-circle-o" : "fa-times-circle-o")} />{" "}
                    {solved
                        ? pgettext("Endless puzzle outcome", "Solved")
                        : pgettext("Endless puzzle outcome", "Not solved")}
                </div>
            ) : (
                <div className="outcome">
                    {pgettext("Endless puzzle outcome", "Your result could not be recorded.")}
                </div>
            )}

            {ratingChange !== null && (
                <div className="rating-change">
                    {interpolate(pgettext("Endless puzzle rating change", "Rating change: %s"), [
                        signed(ratingChange),
                    ])}
                </div>
            )}
            {result?.rank !== undefined && (
                <div className="rank">
                    {interpolate(pgettext("Endless puzzles: rank", "Your puzzle rank: %s"), [
                        rankString(result.rank, true),
                    ])}
                </div>
            )}

            <div className="explore">
                {pgettext(
                    "Endless puzzles: shown after the result is recorded",
                    "You can keep playing, or step through the moves to see the solution.",
                )}
            </div>

            <div className="actions">
                {signedIn && result && (
                    <>
                        <button
                            className={"vote" + (vote === 1 ? " active" : "")}
                            title={pgettext("Vote for an endless puzzle", "Good puzzle")}
                            onClick={() => castVote(1)}
                        >
                            <i className="fa fa-thumbs-o-up" />
                        </button>
                        <button
                            className={"vote" + (vote === -1 ? " active" : "")}
                            title={pgettext("Vote against an endless puzzle", "Bad puzzle")}
                            onClick={() => castVote(-1)}
                        >
                            <i className="fa fa-thumbs-o-down" />
                        </button>
                    </>
                )}
                {signedIn && (
                    <button className="report" onClick={report}>
                        {pgettext("Report an endless puzzle", "Report")}
                    </button>
                )}
                <button className="primary next" onClick={onNext} disabled={loadingNext}>
                    {pgettext("Go to the next endless puzzle", "Next")}
                </button>
            </div>
        </div>
    );
}

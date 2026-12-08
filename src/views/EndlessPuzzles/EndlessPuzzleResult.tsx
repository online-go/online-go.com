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
import { rankString } from "@/lib/rank_utils";
import { ResultResponse } from "@/lib/endless_puzzles";
import "./EndlessPuzzleResult.css";

interface EndlessPuzzleResultProps {
    /** Null when the result could not be recorded. */
    result: ResultResponse | null;
}

function signed(n: number): string {
    return n > 0 ? `+${n}` : `${n}`;
}

/** The rated result of the first try: solved or not, the rating change and the new rank. */
export function EndlessPuzzleResult({ result }: EndlessPuzzleResultProps): React.ReactElement {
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
        </div>
    );
}

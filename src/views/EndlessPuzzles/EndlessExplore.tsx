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
import { Link } from "react-router-dom";
import { _, pgettext } from "@/lib/translate";
import { ExploreState } from "./ExploreAnalysis";
import "./EndlessExplore.css";

interface EndlessExploreProps {
    /** A site supporter; the AI server analyzes positions only for them. */
    supporter: boolean;
    exploring: boolean;
    /** The state of the analysis while exploring. */
    state: ExploreState;
    onExplore: () => void;
    onLeave: () => void;
}

function statusText({ status, bestMoveOutside }: ExploreState): string[] {
    const lines: string[] = [];
    switch (status) {
        case "analyzing":
            lines.push(pgettext("Endless puzzles: waiting for the AI analysis", "Analyzing..."));
            break;
        case "disconnected":
            lines.push(
                pgettext(
                    "Endless puzzles: the AI server is not connected",
                    "The AI server is not connected.",
                ),
            );
            break;
        case "failed":
            lines.push(
                pgettext(
                    "Endless puzzles: the AI server did not analyze the position",
                    "The AI could not analyze this position.",
                ),
            );
            break;
    }
    if (bestMoveOutside) {
        lines.push(
            pgettext(
                "Endless puzzles: the AI's best move is outside the zoomed part of the board",
                "The AI's best move is elsewhere on the board",
            ),
        );
    }
    return lines;
}

/** The Explore answer button of a finished endless puzzle, and the AI analysis status. */
export function EndlessExplore({
    supporter,
    exploring,
    state,
    onExplore,
    onLeave,
}: EndlessExploreProps): React.ReactElement {
    const [offerShown, setOfferShown] = React.useState(false);

    if (exploring) {
        return (
            <div className="EndlessExplore">
                {statusText(state).map((line) => (
                    <div key={line} className="status">
                        {line}
                    </div>
                ))}
                <button onClick={onLeave}>
                    {pgettext(
                        "Endless puzzles: leave the AI analysis and go back to the puzzle",
                        "Stop exploring",
                    )}
                </button>
            </div>
        );
    }

    return (
        <div className="EndlessExplore">
            <button onClick={supporter ? onExplore : () => setOfferShown(true)}>
                {pgettext(
                    "Endless puzzles: explore the answer with AI analysis, playing moves for either color",
                    "Explore answer",
                )}
            </button>
            {offerShown && !supporter && (
                <>
                    <div className="status">
                        {pgettext(
                            "Endless puzzles: exploring the answer with AI analysis needs a site supporter",
                            "Exploring the answer with the AI is a feature for site supporters.",
                        )}
                    </div>
                    <Link to="/supporter">
                        {_("Become a site supporter today for in-depth interactive AI reviews")}
                    </Link>
                </>
            )}
        </div>
    );
}

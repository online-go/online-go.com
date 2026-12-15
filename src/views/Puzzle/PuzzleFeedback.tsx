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
import { GobanRenderer } from "goban";
import { _ } from "@/lib/translate";
import { Markdown } from "@/components/Markdown";
import "./PuzzleFeedback.css";

interface PuzzleFeedbackProps {
    goban: GobanRenderer;
    show_correct?: boolean;
    show_wrong?: boolean;
    /** Where "Correct!" links to; "#" when omitted. */
    next_to?: string;
    /** When given, "Correct!" calls this instead of following its link. */
    onNext?: () => void;
    onTryAgain: () => void;
    /** Shown under the puzzle text, e.g. the rating and the next actions. */
    children?: React.ReactNode;
}

/**
 * The Correct! / Incorrect / Try again feedback and the puzzle and move text. A click on
 * "Correct!" goes to the next puzzle; a click on "Incorrect" tries again.
 */
export function PuzzleFeedback({
    goban,
    show_correct,
    show_wrong,
    next_to,
    onNext,
    onTryAgain,
    children,
}: PuzzleFeedbackProps): React.ReactElement {
    const followNext =
        onNext &&
        ((ev: React.MouseEvent) => {
            ev.preventDefault();
            onNext();
        });

    return (
        <div className="puzzle-node-content">
            {(show_correct || null) && (
                <Link to={next_to ?? `#`} className="success" onClick={followNext}>
                    <i className="fa fa-check-circle-o"></i> {_("Correct!")}
                </Link>
            )}

            {(show_wrong || null) && (
                <>
                    <button type="button" className="incorrect" onClick={onTryAgain}>
                        <i className="fa fa-times-circle-o reject-text"></i> {_("Incorrect")}
                    </button>
                    <div className="try-again">
                        <button className="try-again-button" onClick={onTryAgain}>
                            <i className="fa fa-refresh"></i> {_("Try again")}
                        </button>
                    </div>
                </>
            )}

            <div className="content">
                {(goban.engine.cur_move.parent == null || null) && (
                    <Markdown source={goban.engine.puzzle_description} />
                )}
                {(goban.engine.cur_move.text || null) && (
                    <Markdown source={goban.engine.cur_move.text} />
                )}
            </div>

            {children}
        </div>
    );
}

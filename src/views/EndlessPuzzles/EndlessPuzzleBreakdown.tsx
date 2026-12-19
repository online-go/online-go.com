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
import { BONUS_KINDS, bonusExplanation, bonusLabel } from "@/lib/endless_puzzles";
import { pgettext } from "@/lib/translate";
import { pointsHelpTitle } from "./EndlessPuzzlePointsModal";
import { PointsChange } from "./usePlayerStats";
import "./EndlessPuzzleBreakdown.css";

interface EndlessPuzzleBreakdownProps {
    points: PointsChange;
    /** Called to show how all the points are earned. */
    onHelp: () => void;
}

const amountText = (amount: number) => (amount > 0 ? `+${amount}` : "0");

/**
 * Every way to earn points on a puzzle, with what this puzzle earned, as the content of a
 * popover. The title of each row explains it. The help button shows all the explanations, also
 * for touch and keyboard.
 */
export function EndlessPuzzleBreakdown({
    points,
    onHelp,
}: EndlessPuzzleBreakdownProps): React.ReactElement {
    const dialog = React.useRef<HTMLDivElement>(null);
    const titleId = React.useId();

    React.useEffect(() => {
        dialog.current?.focus({ preventScroll: true });
    }, []);

    const helpLabel = pointsHelpTitle();

    return (
        <div
            ref={dialog}
            className="EndlessPuzzleBreakdown"
            role="dialog"
            aria-labelledby={titleId}
            tabIndex={-1}
        >
            <div className="header">
                <span id={titleId}>
                    {pgettext(
                        "Endless puzzles: title of the list of all the ways to earn points, with what this puzzle earned",
                        "Points for this puzzle",
                    )}
                </span>
                <button
                    type="button"
                    className="help"
                    title={helpLabel}
                    aria-label={helpLabel}
                    aria-haspopup="dialog"
                    onClick={onHelp}
                >
                    <i className="fa fa-question-circle-o" aria-hidden="true" />
                </button>
            </div>
            <ul>
                {BONUS_KINDS.map((kind) => {
                    const earned = points.bonuses.find((bonus) => bonus.kind === kind)?.points ?? 0;
                    return (
                        <li
                            key={kind}
                            className={earned > 0 ? "earned" : undefined}
                            title={bonusExplanation(kind)}
                        >
                            <span>{bonusLabel(kind)}</span>{" "}
                            <span className="amount">{amountText(earned)}</span>
                        </li>
                    );
                })}
            </ul>
            <div className="total">
                <span>
                    {pgettext("Endless puzzles: all the points this puzzle earned", "Total")}
                </span>{" "}
                <span className="amount">{amountText(points.earned)}</span>
            </div>
        </div>
    );
}

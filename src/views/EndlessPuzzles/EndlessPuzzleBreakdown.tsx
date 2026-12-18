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
import { BONUS_KINDS, bonusExplanation, bonusLabel, EndlessBonus } from "@/lib/endless_puzzles";
import { pgettext } from "@/lib/translate";
import "./EndlessPuzzleBreakdown.css";

interface EndlessPuzzleBreakdownProps {
    /** The parts that earned points. The others show 0. */
    bonuses: EndlessBonus[];
    /** All the points earned on the puzzle shown. */
    total: number;
    /** Called to show how all the points are earned. */
    onHelp: () => void;
}

/**
 * Every way to earn points on a puzzle, with what this puzzle earned, as the content of a
 * popover. The title of each row explains it. The help button shows all the explanations, also
 * for touch and keyboard.
 */
export function EndlessPuzzleBreakdown({
    bonuses,
    total,
    onHelp,
}: EndlessPuzzleBreakdownProps): React.ReactElement {
    const dialog = React.useRef<HTMLDivElement>(null);
    const titleId = React.useId();

    React.useEffect(() => {
        dialog.current?.focus({ preventScroll: true });
    }, []);

    const helpLabel = pgettext(
        "Endless puzzles: button that explains all the ways to earn points",
        "How points are earned",
    );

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
                    const points = bonuses.find((bonus) => bonus.kind === kind)?.points ?? 0;
                    return (
                        <li
                            key={kind}
                            className={points > 0 ? "earned" : undefined}
                            title={bonusExplanation(kind)}
                        >
                            <span>{bonusLabel(kind)}</span>{" "}
                            <span className="amount">{points > 0 ? `+${points}` : 0}</span>
                        </li>
                    );
                })}
            </ul>
            <div className="total">
                <span>
                    {pgettext("Endless puzzles: all the points this puzzle earned", "Total")}
                </span>{" "}
                <span className="amount">{total > 0 ? `+${total}` : 0}</span>
            </div>
        </div>
    );
}

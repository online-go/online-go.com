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
import { bonusLabel, EndlessBonus } from "@/lib/endless_puzzles";
import "./EndlessPuzzleBonuses.css";

interface EndlessPuzzleBonusesProps {
    bonuses: Array<EndlessBonus & { appearing: boolean }>;
    /** One bonus on each line, to go with the expanded stats. */
    expanded: boolean;
}

/**
 * The bonuses earned on the puzzle shown, by name. The element is there with no bonuses too,
 * so that screen readers announce the bonuses when they come.
 */
export function EndlessPuzzleBonuses({
    bonuses,
    expanded,
}: EndlessPuzzleBonusesProps): React.ReactElement {
    return (
        <div className={"EndlessPuzzleBonuses" + (expanded ? " expanded" : "")} role="status">
            {bonuses.length > 0 && (
                <ul>
                    {bonuses.map(({ kind, points, appearing }) => (
                        <li key={kind} className={appearing ? "appearing" : undefined}>
                            <span>{bonusLabel(kind)}</span>{" "}
                            <span className="amount">+{points}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

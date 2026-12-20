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
import { bonusLabel } from "@/lib/endless_puzzles";
import { EndlessPuzzleBreakdownButton } from "./EndlessPuzzleBreakdownButton";
import { APPEAR_MS, useChangeAnimation } from "./useChangeAnimation";
import { PointsChange } from "./usePlayerStats";
import "./EndlessPuzzleBonuses.css";

interface EndlessPuzzleBonusesProps {
    points: PointsChange | null;
    /** One bonus on each line, to go with the expanded stats. */
    expanded: boolean;
}

/**
 * The bonuses earned on the puzzle shown, by name. The status element is there with no bonuses
 * too, so that screen readers announce the bonuses when they come. The button lies over the
 * whole list, and outside the status element, so that it is not part of the announcement.
 */
export function EndlessPuzzleBonuses({
    points,
    expanded,
}: EndlessPuzzleBonusesProps): React.ReactElement {
    const bonuses = points?.bonuses ?? [];
    // The newest bonus is the last to finish, so its animation renders the steps for all of them.
    const { stage } = useChangeAnimation(bonuses[bonuses.length - 1]?.at ?? null);
    const isAppearing = (at: number) => stage === "appear" && performance.now() - at < APPEAR_MS;

    return (
        <div className={"EndlessPuzzleBonuses" + (expanded ? " expanded" : "")}>
            <div role="status">
                {bonuses.length > 0 && (
                    <ul>
                        {bonuses.map(({ kind, points: amount, at }) => (
                            <li key={kind} className={isAppearing(at) ? "appearing" : undefined}>
                                <span>{bonusLabel(kind)}</span>{" "}
                                <span className="amount">+{amount}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
            {points && bonuses.length > 0 && <EndlessPuzzleBreakdownButton points={points} />}
        </div>
    );
}

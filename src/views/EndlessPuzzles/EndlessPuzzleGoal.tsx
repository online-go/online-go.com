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
import { PlayerColor } from "goban";
import { pgettext } from "@/lib/translate";
import { EndlessGoal, goalText } from "@/lib/endless_puzzles";
import "./EndlessPuzzleGoal.css";

interface EndlessPuzzleGoalProps {
    goal: EndlessGoal;
    /** The colour to play on the board as shown, after any colour swap. */
    color: PlayerColor;
    /**
     * Given when the marked stones show only on request. It is called with
     * whether to show them: the mouse is on the goal, the goal has the
     * keyboard focus, or a tap toggles them.
     */
    onReveal?: (shown: boolean) => void;
    /** Whether the marked stones are shown now; a tap shows the opposite. */
    revealed?: boolean;
}

/** The goal of an endless puzzle, such as "Black to play: capture the marked stones". */
export function EndlessPuzzleGoal({
    goal,
    color,
    onReveal,
    revealed = false,
}: EndlessPuzzleGoalProps): React.ReactElement {
    const text = goalText(goal, color);
    if (!onReveal) {
        return <span className="EndlessPuzzleGoal">{text}</span>;
    }
    const isMouse = (ev: React.PointerEvent) => ev.pointerType === "mouse";
    return (
        <span
            className="EndlessPuzzleGoal reveal"
            tabIndex={0}
            title={pgettext(
                "Endless puzzles: tooltip of the goal when the marked stones show only on hover",
                "Hover to show the marked stones",
            )}
            onPointerEnter={(ev) => isMouse(ev) && onReveal(true)}
            onPointerLeave={(ev) => isMouse(ev) && onReveal(false)}
            onPointerDown={(ev) => !isMouse(ev) && onReveal(!revealed)}
            onFocus={() => onReveal(true)}
            onBlur={() => onReveal(false)}
        >
            {text}
        </span>
    );
}

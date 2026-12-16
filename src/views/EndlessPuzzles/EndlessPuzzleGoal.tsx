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
    /**
     * The colour to play, shown beside the goal. Given on touch devices, where no stone
     * follows the pointer on the board to show it.
     */
    color?: PlayerColor;
    /**
     * Given when the marked stones show only on request. It is called with
     * whether to show them: the mouse is on the goal, the goal has the
     * keyboard focus, or a tap toggles them.
     */
    onReveal?: (shown: boolean) => void;
    /** Whether the marked stones are shown now; a tap shows the opposite. */
    revealed?: boolean;
}

function toPlayText(color: PlayerColor): string {
    return color === "black"
        ? pgettext("Endless puzzles: the colour to play, beside the goal", "Black to play")
        : pgettext("Endless puzzles: the colour to play, beside the goal", "White to play");
}

/** The goal of an endless puzzle, such as "Capture the stones", and the colour to play. */
export function EndlessPuzzleGoal({
    goal,
    color,
    onReveal,
    revealed = false,
}: EndlessPuzzleGoalProps): React.ReactElement {
    const text = goalText(goal);
    const isMouse = (ev: React.PointerEvent) => ev.pointerType === "mouse";
    return (
        <>
            {color && (
                <span className={"EndlessPuzzleGoal-to-play " + color}>{toPlayText(color)}</span>
            )}
            {onReveal ? (
                <span
                    className="EndlessPuzzleGoal reveal"
                    role="button"
                    aria-pressed={revealed}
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
            ) : (
                <span className="EndlessPuzzleGoal">{text}</span>
            )}
        </>
    );
}

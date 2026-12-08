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
import { EndlessGoal, goalText } from "@/lib/endless_puzzles";
import "./EndlessPuzzleGoal.css";

interface EndlessPuzzleGoalProps {
    goal: EndlessGoal;
    /** The colour to play on the board as shown, after any colour swap. */
    color: PlayerColor;
}

export function EndlessPuzzleGoal({ goal, color }: EndlessPuzzleGoalProps): React.ReactElement {
    return <div className="EndlessPuzzleGoal">{goalText(goal, color)}</div>;
}

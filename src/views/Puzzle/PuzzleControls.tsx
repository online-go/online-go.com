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
import "./PuzzleControls.css";

interface PuzzleControlsProps {
    /** The line at the top, e.g. whose move it is. Omitted to show none. */
    heading?: React.ReactNode;
    /** Shown under the heading: the feedback and the result. */
    children?: React.ReactNode;
    /** Shown at the bottom of the panel. */
    bottom?: React.ReactNode;
}

/** The top and bottom halves of a puzzle page's always-visible panel. */
export function PuzzleControls({
    heading,
    children,
    bottom,
}: PuzzleControlsProps): React.ReactElement {
    return (
        <>
            <div className="puzzle-controls-top">
                {heading && <div className="game-state">{heading}</div>}
                {children}
            </div>
            <div className="puzzle-controls-bottom">{bottom}</div>
        </>
    );
}

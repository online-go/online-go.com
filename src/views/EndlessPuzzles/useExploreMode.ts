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
import { GobanBounds, GobanRenderer, MoveTree } from "goban";
import { Feedback } from "./EndlessPuzzleResult";
import { ExploreAnalysis, ExploreState } from "./ExploreAnalysis";

/** Explore mode: the board is in analyze mode with the AI analysis on it. */
export interface Exploring {
    analysis: ExploreAnalysis;
    /** The position and banner when the player started; leaving goes back to them. */
    from: MoveTree;
    feedback: Feedback;
}

/**
 * The explore mode of the endless puzzle page. `ref` holds the explore mode in progress, so
 * that callbacks see a change at once; `exploring` is the same for rendering.
 */
export function useExploreMode() {
    const ref = React.useRef<Exploring | null>(null);
    const [exploring, setExploring] = React.useState(false);
    const [state, setState] = React.useState<ExploreState>({ status: "analyzing" });

    /**
     * Starts the AI analysis on `goban`, which is already in analyze mode. `bounds` is the
     * zoomed area, or undefined when the board is not zoomed. `onZoomOut` is called when the
     * analysis zooms the board out to all of the board.
     */
    const start = React.useCallback(
        (
            goban: GobanRenderer,
            channelKey: string,
            bounds: GobanBounds | undefined,
            from: MoveTree,
            feedback: Feedback,
            onZoomOut: () => void,
        ) => {
            ref.current = {
                analysis: new ExploreAnalysis(goban, channelKey, bounds, setState, onZoomOut),
                from,
                feedback,
            };
            setExploring(true);
        },
        [],
    );

    /** Stops the AI analysis and removes it from the board. */
    const stop = React.useCallback(() => {
        ref.current?.analysis.stop();
        ref.current = null;
        setExploring(false);
    }, []);

    return { ref, exploring, state, start, stop };
}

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

/** How long the change shows before the numbers start to count. */
export const APPEAR_MS = 700;
/** How long the numbers count. */
export const COUNT_MS = 800;
export const ANIMATION_MS = APPEAR_MS + COUNT_MS;

/**
 * Where a change is in its animation. "appear": the change shows next to the old number.
 * "count": the number counts to the new value. "done": the new value shows, with the change.
 * "idle": there is no change.
 */
export type ChangeStage = "idle" | "appear" | "count" | "done";

export interface ChangeAnimation {
    stage: ChangeStage;
    /** In the "count" stage, how far the count is, eased, from 0 to 1. */
    progress: number;
}

function reducedMotion(): boolean {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function easeOut(t: number): number {
    return 1 - (1 - t) ** 3;
}

/**
 * Steps a change through its animation, from `startedAt` (a `performance.now()` time). The
 * time runs from `startedAt`, so a component that mounts again after the end shows the end.
 * With reduced motion the animation is "done" at once.
 */
export function useChangeAnimation(startedAt: number | null): ChangeAnimation {
    const [now, setNow] = React.useState(() => performance.now());

    React.useLayoutEffect(() => {
        if (startedAt === null || reducedMotion()) {
            return;
        }
        let frame = 0;
        const step = () => {
            const t = performance.now();
            setNow(t);
            if (t - startedAt < ANIMATION_MS) {
                frame = requestAnimationFrame(step);
            }
        };
        step();
        return () => cancelAnimationFrame(frame);
    }, [startedAt]);

    if (startedAt === null) {
        return { stage: "idle", progress: 0 };
    }
    if (reducedMotion()) {
        return { stage: "done", progress: 1 };
    }
    const elapsed = now - startedAt;
    if (elapsed < APPEAR_MS) {
        return { stage: "appear", progress: 0 };
    }
    if (elapsed < ANIMATION_MS) {
        return { stage: "count", progress: easeOut((elapsed - APPEAR_MS) / COUNT_MS) };
    }
    return { stage: "done", progress: 1 };
}

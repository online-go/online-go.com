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

const COUNT_MS = 800;
const LABEL_MS = 1500;
const FADE_MS = 500;
/** How long a change shows, from the start of the count to the end of the label fade. */
export const COUNT_UP_SHOWN_MS = LABEL_MS + FADE_MS;

/** A change of a number to count up or down to; `key` is new for each change. */
export interface CountChange {
    delta: number;
    key: number;
}

export interface CountUp {
    /** The number to show now. */
    shown: number;
    /** The rounded change to show next to the number; null when there is none to show. */
    delta: number | null;
    /** True once the delta label must fade out. */
    fading: boolean;
}

function reducedMotion(): boolean {
    return window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
}

function easeOut(t: number): number {
    return 1 - (1 - t) ** 3;
}

/**
 * Counts from `value - change.delta` to `value` in about 0.8 seconds, and shows the delta
 * for about 2 seconds. With reduced motion the number does not count. When `change` is
 * null, or its delta rounds to 0, it shows `value` and no delta.
 */
export function useCountUp(value: number, change: CountChange | null): CountUp {
    const [counting, setCounting] = React.useState<number | null>(null);
    const [label, setLabel] = React.useState<{ delta: number; fading: boolean } | null>(null);
    const key = change?.key;
    const delta = change ? Math.round(change.delta) : 0;

    React.useLayoutEffect(() => {
        setCounting(null);
        setLabel(null);
        if (key === undefined || delta === 0) {
            return;
        }
        setLabel({ delta, fading: false });
        const timers = [
            setTimeout(() => setLabel({ delta, fading: true }), LABEL_MS),
            setTimeout(() => setLabel(null), LABEL_MS + FADE_MS),
        ];
        let frame = 0;
        if (!reducedMotion()) {
            const from = value - delta;
            const start = performance.now();
            const step = (now: number) => {
                const t = (now - start) / COUNT_MS;
                if (t >= 1) {
                    setCounting(null);
                    return;
                }
                setCounting(from + delta * easeOut(Math.max(0, t)));
                frame = requestAnimationFrame(step);
            };
            setCounting(from);
            frame = requestAnimationFrame(step);
        }
        return () => {
            timers.forEach(clearTimeout);
            cancelAnimationFrame(frame);
        };
    }, [key, delta, value]);

    return {
        shown: counting ?? value,
        delta: label?.delta ?? null,
        fading: label?.fading ?? false,
    };
}

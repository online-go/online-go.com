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

import type { GobanRendererConfig } from "goban";
import * as preferences from "@/lib/preferences";

export type LabelConfig = Pick<
    GobanRendererConfig,
    "draw_top_labels" | "draw_left_labels" | "draw_right_labels" | "draw_bottom_labels"
>;

/** Which board edges get coordinates, from a label-positioning preference. */
export function labelConfig(
    key: "label-positioning" | "label-positioning-puzzles" = "label-positioning",
    enabled: boolean = true,
): LabelConfig {
    const position = preferences.get(key);
    const draw = (edge: string) => enabled && (position === "all" || position.includes(edge));
    return {
        draw_top_labels: draw("top"),
        draw_left_labels: draw("left"),
        draw_right_labels: draw("right"),
        draw_bottom_labels: draw("bottom"),
    };
}

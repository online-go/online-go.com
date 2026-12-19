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
import type { GroupHighlightStyle, LabelPosition } from "goban";
import { useUser } from "@/lib/hooks";
import * as preferences from "@/lib/preferences";
import { pgettext } from "@/lib/translate";
import { DIFFICULTIES, difficultyLabel, EndlessDifficulty } from "@/lib/endless_puzzles";
import { PuzzleSettings, PuzzleSettingsChoice } from "@/views/Puzzle/PuzzleSettings";
import type { TransformSettings } from "@/views/Puzzle/PuzzleTransform";

export type Transformation = "transform_x" | "transform_h" | "transform_v" | "transform_color";

interface EndlessPuzzleSettingsProps {
    transform: TransformSettings;
    zoom: boolean;
    zoomable: boolean;
    onToggleTransform: (what: Transformation) => void;
    onToggleZoom: () => void;
    onCoordinatesChange: (label_position: LabelPosition) => void;
}

/** The puzzle settings, with the difficulty and how the marked stones show. */
export function EndlessPuzzleSettings({
    transform,
    onToggleTransform,
    ...settings
}: EndlessPuzzleSettingsProps): React.ReactElement {
    const user = useUser();
    const [difficulty, setDifficulty] = preferences.usePreference("endless-puzzles.difficulty");
    const [highlightStyle, setHighlightStyle] = preferences.usePreference(
        "endless-puzzles.highlight-style",
    );
    const [highlightAlways, setHighlightAlways] = preferences.usePreference(
        "endless-puzzles.highlight-always",
    );

    const difficultyChoice: PuzzleSettingsChoice<EndlessDifficulty> = {
        key: "difficulty",
        icon: "fa fa-signal",
        label: pgettext("Endless puzzle difficulty setting", "Difficulty"),
        value: difficulty,
        options: DIFFICULTIES.map((d) => ({ value: d, label: difficultyLabel(d) })),
        onChange: setDifficulty,
    };

    const highlightChoice: PuzzleSettingsChoice<GroupHighlightStyle> = {
        key: "marked_stones_style",
        icon: "fa fa-paint-brush",
        label: pgettext("How the stones a puzzle is about are marked", "Marked stones"),
        value: highlightStyle,
        options: [
            {
                value: "outline",
                label: pgettext("How the stones a puzzle is about are marked", "Outline"),
            },
            {
                value: "fill",
                label: pgettext("How the stones a puzzle is about are marked", "Highlight"),
            },
        ],
        onChange: setHighlightStyle,
    };

    return (
        <PuzzleSettings
            {...settings}
            transform_x={transform.transform_x}
            transform_h={transform.transform_h}
            transform_v={transform.transform_v}
            transform_color={transform.transform_color}
            onToggleTransformX={() => onToggleTransform("transform_x")}
            onToggleTransformH={() => onToggleTransform("transform_h")}
            onToggleTransformV={() => onToggleTransform("transform_v")}
            onToggleTransformColor={() => onToggleTransform("transform_color")}
            choices={user.anonymous ? [highlightChoice] : [difficultyChoice, highlightChoice]}
            toggles={[
                {
                    key: "marked_stones_always",
                    icon: "fa fa-eye",
                    label: pgettext(
                        "Show the marks on the stones a puzzle is about all the time, not only on hover",
                        "Always show marked stones",
                    ),
                    checked: highlightAlways,
                    onChange: setHighlightAlways,
                },
            ]}
        />
    );
}

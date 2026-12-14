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
import * as preferences from "@/lib/preferences";
import * as data from "@/lib/data";
import { _, pgettext } from "@/lib/translate";
import { Toggle } from "@/components/Toggle";
import { PuzzleCollectionAcl } from "./PuzzleCollectionAcl";
import "./PuzzleSettings.css";

interface PuzzleSettingsCollection {
    id: number;
    /** Gates the collection settings — see the server's owner-only checks. */
    is_owner: boolean;
    private: boolean;
    position_transform_enabled: boolean;
    color_transform_enabled: boolean;
    /** Updates a single collection flag server-side; parent re-fetches. */
    onToggleFlag: (
        flag: "private" | "position_transform_enabled" | "color_transform_enabled",
        value: boolean,
    ) => void;
}

/** How the stones a puzzle is about are marked on the board. */
interface PuzzleSettingsMarkedStones {
    style: GroupHighlightStyle;
    /** When false, the marks show only while the player points at the goal. */
    always: boolean;
    onStyleChange: (style: GroupHighlightStyle) => void;
    onAlwaysChange: (always: boolean) => void;
}

/** A setting with a few values, shown as a row of buttons. */
export interface PuzzleSettingsChoice<T extends string = string> {
    key: string;
    /** The icon classes, for example "fa fa-signal". */
    icon: string;
    label: string;
    value: T;
    options: { value: T; label: string }[];
    /** A method, so that a choice of a narrower value type is a `PuzzleSettingsChoice`. */
    onChange(value: T): void;
}

interface PuzzleSettingsProps {
    transform_x: boolean;
    transform_h: boolean;
    transform_v: boolean;
    transform_color: boolean;
    zoom: boolean;
    zoomable: boolean;
    owner_id?: number;
    /** Omitted on pages without a collection: every transform is then allowed. */
    collection?: PuzzleSettingsCollection;
    onToggleTransformX: () => void;
    onToggleTransformH: () => void;
    onToggleTransformV: () => void;
    onToggleTransformColor: () => void;
    onToggleZoom: () => void;
    /** Called after the coordinates preference changes, with its new value. */
    onCoordinatesChange: (label_position: LabelPosition) => void;
    /** Called after a randomize preference changes. */
    onRandomizeChange?: () => void;
    /** Omitted on pages that do not mark the stones of the puzzle: the rows are then not shown. */
    marked_stones?: PuzzleSettingsMarkedStones;
    /** Page settings shown first in the list. */
    choices?: PuzzleSettingsChoice[];
}

interface ToggleRow {
    key: string;
    icon: string;
    label: string;
    checked: boolean;
    disabled?: boolean;
    onChange: (checked: boolean) => void;
}

export function PuzzleSettings({
    transform_x,
    transform_h,
    transform_v,
    transform_color,
    zoom,
    zoomable,
    owner_id,
    collection,
    onToggleTransformX,
    onToggleTransformH,
    onToggleTransformV,
    onToggleTransformColor,
    onToggleZoom,
    onCoordinatesChange,
    onRandomizeChange,
    marked_stones,
    choices,
}: PuzzleSettingsProps): React.ReactElement {
    const [randomize_transform, setRandomizeTransform] = React.useState(
        preferences.get("puzzle.randomize.transform"),
    );
    const [randomize_color, setRandomizeColor] = React.useState(
        preferences.get("puzzle.randomize.color"),
    );
    const [sound, setSound] = React.useState(preferences.get("puzzle.sound"));
    const [label_positioning, setLabelPositioning] = preferences.usePreference(
        "label-positioning-puzzles",
    );
    const [debug, setDebug] = React.useState(false);

    const user = data.get("user");
    // The debug rows are local-only; the collection settings hit the server,
    // which accepts the collection's owner alone.
    const show_debug_toggle = !!user && (user.is_moderator || user.id === owner_id);
    const position_transform_enabled = collection?.position_transform_enabled ?? true;
    const color_transform_enabled = collection?.color_transform_enabled ?? true;

    const handleCoordinates = () => {
        const label_position = label_positioning === "all" ? "none" : "all";
        setLabelPositioning(label_position);
        onCoordinatesChange(label_position);
    };

    const handleRandomizeTransform = (checked: boolean) => {
        preferences.set("puzzle.randomize.transform", checked);
        setRandomizeTransform(checked);
        onRandomizeChange?.();
    };

    const handleRandomizeColor = (checked: boolean) => {
        preferences.set("puzzle.randomize.color", checked);
        setRandomizeColor(checked);
        onRandomizeChange?.();
    };

    const handleSound = (checked: boolean) => {
        preferences.set("puzzle.sound", checked);
        setSound(checked);
    };

    const settings: ToggleRow[] = [
        ...(zoomable
            ? [
                  {
                      key: "zoom",
                      icon: "fa fa-arrows-alt",
                      label: pgettext(
                          "Toggle zoom when viewing a puzzle (whole board or only some stones)",
                          "Zoom",
                      ),
                      checked: zoom,
                      onChange: onToggleZoom,
                  },
              ]
            : []),
        {
            key: "coordinates",
            icon: "ogs-coordinates",
            label: pgettext("Show or hide coordinates when viewing a puzzle", "Show coordinates"),
            checked: label_positioning === "all",
            onChange: handleCoordinates,
        },
        {
            key: "randomize_transform",
            icon: "fa fa-random",
            label: _("Randomly transform puzzles"),
            checked: randomize_transform,
            onChange: handleRandomizeTransform,
        },
        {
            key: "randomize_color",
            icon: "fa fa-adjust",
            label: _("Randomize colors"),
            checked: randomize_color,
            onChange: handleRandomizeColor,
        },
        {
            key: "sound",
            icon: sound ? "fa fa-volume-up" : "fa fa-volume-off",
            label: _("Sound"),
            checked: sound,
            onChange: handleSound,
        },
        ...(show_debug_toggle
            ? [
                  {
                      key: "debug",
                      icon: "fa fa-bug",
                      label: _("Debug"),
                      checked: debug,
                      onChange: (v: boolean) => setDebug(v),
                  },
              ]
            : []),
    ];

    const marked_stones_rows: ToggleRow[] = marked_stones
        ? [
              {
                  key: "marked_stones_always",
                  icon: "fa fa-eye",
                  label: pgettext(
                      "Show the marks on the stones a puzzle is about all the time, not only on hover",
                      "Always show marked stones",
                  ),
                  checked: marked_stones.always,
                  onChange: marked_stones.onAlwaysChange,
              },
          ]
        : [];

    const collection_rows: ToggleRow[] = collection
        ? [
              {
                  key: "collection_position_transform",
                  icon: "fa fa-random",
                  label: _("Allow position transforms"),
                  checked: collection.position_transform_enabled,
                  onChange: (v) => collection.onToggleFlag("position_transform_enabled", v),
              },
              {
                  key: "collection_color_transform",
                  icon: "fa fa-adjust",
                  label: _("Allow color transforms"),
                  checked: collection.color_transform_enabled,
                  onChange: (v) => collection.onToggleFlag("color_transform_enabled", v),
              },
              {
                  key: "collection_private",
                  icon: "fa fa-lock",
                  label: _("Private"),
                  checked: collection.private,
                  onChange: (v) => collection.onToggleFlag("private", v),
              },
          ]
        : [];

    const debug_rows: ToggleRow[] = [
        {
            key: "transform_x",
            icon: "fa fa-expand",
            label: pgettext("Transform the stone positions in a puzzle", "Flip diagonally"),
            checked: transform_x,
            disabled: !position_transform_enabled,
            onChange: onToggleTransformX,
        },
        {
            key: "transform_h",
            icon: "fa fa-arrows-h",
            label: pgettext("Transform the stone positions in a puzzle", "Flip horizontally"),
            checked: transform_h,
            disabled: !position_transform_enabled,
            onChange: onToggleTransformH,
        },
        {
            key: "transform_v",
            icon: "fa fa-arrows-v",
            label: pgettext("Transform the stone positions in a puzzle", "Flip vertically"),
            checked: transform_v,
            disabled: !position_transform_enabled,
            onChange: onToggleTransformV,
        },
        {
            key: "transform_color",
            icon: "fa fa-adjust",
            label: pgettext("Transform the colors of the stones in a puzzle", "Reverse colors"),
            checked: transform_color,
            disabled: !color_transform_enabled,
            onChange: onToggleTransformColor,
        },
    ];

    const renderToggleRow = (row: ToggleRow) => {
        const id = `puzzle-settings-${row.key}`;
        return (
            <li key={row.key} className={row.disabled ? "disabled" : undefined}>
                <label className="PuzzleSettings-row" htmlFor={id}>
                    <i className={`PuzzleSettings-row-icon ${row.icon}`} />
                    <span className="PuzzleSettings-row-label">{row.label}</span>
                    <Toggle
                        id={id}
                        checked={row.checked}
                        disabled={row.disabled}
                        onChange={row.onChange}
                    />
                </label>
            </li>
        );
    };

    const all_choices: PuzzleSettingsChoice[] = [...(choices ?? [])];
    if (marked_stones) {
        const marked_stones_choice: PuzzleSettingsChoice<GroupHighlightStyle> = {
            key: "marked_stones_style",
            icon: "fa fa-paint-brush",
            label: pgettext("How the stones a puzzle is about are marked", "Marked stones"),
            value: marked_stones.style,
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
            onChange: marked_stones.onStyleChange,
        };
        all_choices.push(marked_stones_choice);
    }

    const renderChoiceRow = (choice: PuzzleSettingsChoice) => (
        <li key={choice.key}>
            <div className="PuzzleSettings-row PuzzleSettings-choice-row">
                <i className={`PuzzleSettings-row-icon ${choice.icon}`} />
                <span className="PuzzleSettings-row-label">{choice.label}</span>
                <span className="btn-group PuzzleSettings-choice">
                    {choice.options.map(({ value, label }) => (
                        <button
                            key={value}
                            className={"xs" + (choice.value === value ? " active" : "")}
                            aria-pressed={choice.value === value}
                            onClick={() => choice.onChange(value)}
                        >
                            {label}
                        </button>
                    ))}
                </span>
            </div>
        </li>
    );

    return (
        <div className="PuzzleSettings">
            <h3 className="PuzzleSettings-heading">{_("Settings")}</h3>
            <ul className="PuzzleSettings-list">
                {all_choices.map(renderChoiceRow)}
                {marked_stones_rows.map(renderToggleRow)}
                {settings.map(renderToggleRow)}
            </ul>

            {collection?.is_owner && (
                <>
                    <h3 className="PuzzleSettings-heading">{_("Puzzle Collection Settings")}</h3>
                    <ul className="PuzzleSettings-list">{collection_rows.map(renderToggleRow)}</ul>
                    {collection.private && (
                        <div className="PuzzleSettings-subsection">
                            <h4 className="PuzzleSettings-subheading">{_("Access control")}</h4>
                            <PuzzleCollectionAcl collection_id={collection.id} />
                        </div>
                    )}
                </>
            )}

            {show_debug_toggle && debug && (
                <>
                    <h3 className="PuzzleSettings-heading">{_("Debug")}</h3>
                    <ul className="PuzzleSettings-list">{debug_rows.map(renderToggleRow)}</ul>
                </>
            )}
        </div>
    );
}

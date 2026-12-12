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
import { fireEvent, render, screen } from "@testing-library/react";
import { PuzzleSettings } from "./PuzzleSettings";

jest.mock("./PuzzleCollectionAcl", () => ({ PuzzleCollectionAcl: () => null }));

function renderSettings(
    marked_stones?: React.ComponentProps<typeof PuzzleSettings>["marked_stones"],
) {
    const noop = () => undefined;
    return render(
        <PuzzleSettings
            transform_x={false}
            transform_h={false}
            transform_v={false}
            transform_color={false}
            zoom={false}
            zoomable={false}
            onToggleTransformX={noop}
            onToggleTransformH={noop}
            onToggleTransformV={noop}
            onToggleTransformColor={noop}
            onToggleZoom={noop}
            onCoordinatesChange={noop}
            marked_stones={marked_stones}
        />,
    );
}

test("the regular puzzle page's settings have no marked stones rows", () => {
    renderSettings();
    expect(screen.getByText("Show coordinates")).toBeInTheDocument();
    expect(screen.queryByText("Marked stones")).toBeNull();
    expect(screen.queryByText("Always show marked stones")).toBeNull();
    expect(screen.queryByRole("button", { name: "Highlight" })).toBeNull();
});

test("the marked stones rows show the settings given and report changes", () => {
    const onStyleChange = jest.fn();
    const onAlwaysChange = jest.fn();
    renderSettings({ style: "outline", always: true, onStyleChange, onAlwaysChange });

    expect(screen.getByRole("button", { name: "Outline" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Highlight" }));
    expect(onStyleChange).toHaveBeenCalledWith("fill");

    fireEvent.click(screen.getByLabelText("Always show marked stones"));
    expect(onAlwaysChange).toHaveBeenCalledWith(false, expect.anything(), expect.anything());
});

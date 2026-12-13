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
import { Collapsible } from "./Collapsible";

test("closed by default: children absent, toggle not expanded", () => {
    render(
        <Collapsible summary="More">
            <p>Detail</p>
        </Collapsible>,
    );
    expect(screen.queryByText("Detail")).toBeNull();
    expect(screen.getByRole("button", { name: "More" }).getAttribute("aria-expanded")).toBe(
        "false",
    );
});

test("clicking the toggle shows the children and flips aria-expanded; clicking again hides them", () => {
    render(
        <Collapsible summary="More">
            <p>Detail</p>
        </Collapsible>,
    );
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByText("Detail")).toBeTruthy();
    expect(screen.getByRole("button", { name: "More" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.queryByText("Detail")).toBeNull();
});

test("defaultOpen renders the children at once", () => {
    render(
        <Collapsible summary="More" defaultOpen>
            <p>Detail</p>
        </Collapsible>,
    );
    expect(screen.getByText("Detail")).toBeTruthy();
});

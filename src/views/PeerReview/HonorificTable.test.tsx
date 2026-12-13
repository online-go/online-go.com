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
import { render, screen } from "@testing-library/react";
import { HonorificTable, bandLabel, outreachLabel } from "./HonorificTable";
import type { HonorificRow } from "./types";

jest.mock("@/lib/translate", () => ({
    _: (s: string) => s,
    pgettext: (_c: string, s: string) => s,
    llm_pgettext: (_c: string, s: string) => s,
    interpolate: (s: string, p: Record<string, unknown> | unknown[]) =>
        Array.isArray(p)
            ? s.replace(/%s/g, () => String(p.shift()))
            : s.replace(/{{(\w+)}}/g, (_m, k) => String((p as Record<string, unknown>)[k])),
}));

const rows: HonorificRow[] = [
    {
        name: "Sensei P Rev",
        band: "pro",
        min_reviews: 1,
        min_score: null,
        outreach: { band: "sdk", share: 30 },
    },
    {
        name: "DDK Rev",
        band: { min: 15, max: 20 },
        min_reviews: 25,
        min_score: 3.5,
        outreach: null,
    },
    { name: "Welcome Rev", band: null, min_reviews: 0, min_score: null, outreach: null },
];

test("band labels", () => {
    expect(bandLabel("pro")).toBe("Professional");
    expect(bandLabel(null)).toBe("Any rank");
    expect(bandLabel({ min: 15, max: 20 })).toBe("15 Kyu to 10 Kyu");
});

test("outreach labels", () => {
    expect(outreachLabel(null)).toBe("none");
    expect(outreachLabel({ band: "sdk", share: 30 })).toBe(
        "30% of reviews from 9 Kyu to 1 Kyu requesters",
    );
    expect(outreachLabel({ band: "ddk", share: 30 })).toBe(
        "30% of reviews from 25 Kyu to 10 Kyu requesters",
    );
});

test("one row per honorific in table order with the formatted cells", () => {
    render(<HonorificTable rows={rows} />);
    const body = screen.getAllByRole("row").slice(1);
    expect(body.map((r) => r.children[0].textContent)).toEqual([
        "Sensei P Rev",
        "DDK Rev",
        "Welcome Rev",
    ]);
    expect(body[1].textContent).toContain("3.5");
    expect(body[2].textContent).toContain("none");
});

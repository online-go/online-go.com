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
import { RankTable } from "./RankTable";
import type { PeerReviewRules } from "./types";

jest.mock("@/lib/translate", () => ({
    _: (s: string) => s,
    pgettext: (_c: string, s: string) => s,
    llm_pgettext: (_c: string, s: string) => s,
    interpolate: (s: string, p: Record<string, unknown> | unknown[]) =>
        Array.isArray(p)
            ? s.replace(/%s/g, () => String(p.shift()))
            : s.replace(/{{(\w+)}}/g, (_m, k) => String((p as Record<string, unknown>)[k])),
}));

const rules = {
    rank_restrictions: true,
    min_reviewer_rank: 15,
    rank_table: { "38": 37, "15": 8, "14": 7 },
} as unknown as PeerReviewRules;

test("rows at or above the cutoff, strongest first, long rank names", () => {
    render(<RankTable rules={rules} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("9 Dan");
    expect(rows[0].textContent).toContain("8 Dan");
    expect(rows[1].textContent).toContain("15 Kyu");
    expect(rows[1].textContent).toContain("22 Kyu");
    expect(screen.queryByText(/16 Kyu/)).toBeNull();
});

test("the example sentence uses the first and last rows", () => {
    render(<RankTable rules={rules} />);
    expect(
        screen.getByText(
            /a 9 Dan reviewer can review games from players in the 8 Dan to 25 Kyu range/,
        ),
    ).toBeTruthy();
    expect(
        screen.getByText(
            /A 15 Kyu reviewer will be able to review games from 22 Kyu to 25 Kyu players/,
        ),
    ).toBeTruthy();
});

test("rank restrictions off replaces the table with one line", () => {
    render(<RankTable rules={{ ...rules, rank_restrictions: false }} />);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText(/every reviewer currently sees the whole range/)).toBeTruthy();
});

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
import { MemoryRouter } from "react-router-dom";
import { RequestInfoPage } from "./RequestInfoPage";
import * as hook from "./usePeerReviewRules";
import type { PeerReviewRules } from "./types";

jest.mock("@/lib/translate", () => ({
    _: (s: string) => s,
    pgettext: (_c: string, s: string) => s,
    llm_pgettext: (_c: string, s: string) => s,
    npgettext: (_c: string, one: string, many: string, n: number) => (n === 1 ? one : many),
    interpolate: (s: string, p: Record<string, unknown> | unknown[]) =>
        Array.isArray(p)
            ? s.replace(/%s/g, () => String(p.shift()))
            : s.replace(/{{(\w+)}}/g, (_m, k) => String((p as Record<string, unknown>)[k])),
}));
jest.mock("./usePeerReviewRules", () => ({ usePeerReviewRules: jest.fn() }));
jest.mock("./AvailabilityNotice", () => ({ AvailabilityNotice: () => null }));
const mockUser = { anonymous: false, id: 42 };
jest.mock("@/lib/hooks", () => ({ useUser: () => mockUser }));

const mockedHook = hook as jest.Mocked<typeof hook>;
const live = {
    rank_restrictions: true,
    cooldown_days: 7,
    min_rank_for_9x9: 21,
} as unknown as PeerReviewRules;

function renderPage() {
    return render(
        <MemoryRouter>
            <RequestInfoPage />
        </MemoryRouter>,
    );
}

beforeEach(() => {
    mockUser.anonymous = false;
});

test("live values in the cooldown line and the 9x9 criterion, inside the pulldown", () => {
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: live, loaded: true });
    renderPage();
    expect(screen.getByText(/one review every 7 days/)).toBeTruthy();
    expect(screen.queryByText(/9x9 games are available/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand here for more information" }));
    expect(screen.getByText(/9x9 games are available for 9 Kyu and above/)).toBeTruthy();
    expect(
        screen.getByRole("link", { name: "Go to your OGS Profile Page" }).getAttribute("href"),
    ).toBe("/user/view/42");
});

test("rank restrictions off hides the 9x9 criterion", () => {
    mockedHook.usePeerReviewRules.mockReturnValue({
        rules: { ...live, rank_restrictions: false },
        loaded: true,
    });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Expand here for more information" }));
    expect(screen.queryByText(/9x9 games are available/)).toBeNull();
    expect(screen.getByText(/A% complete/)).toBeTruthy();
});

test("without rules the prose still renders and the 9x9 line keeps its placeholder", () => {
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: null, loaded: true });
    renderPage();
    expect(screen.getByText(/On the board, we are adversaries/)).toBeTruthy();
    expect(screen.getByText(/one review at a time/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Expand here for more information" }));
    expect(screen.getByText(/available for B kyu and above/)).toBeTruthy();
});

test("anonymous: step 1 is plain text", () => {
    mockUser.anonymous = true;
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: live, loaded: true });
    renderPage();
    expect(screen.queryByRole("link", { name: "Go to your OGS Profile Page" })).toBeNull();
    expect(screen.getByText("Go to your OGS Profile Page")).toBeTruthy();
});

test("a one day cooldown reads in the singular", () => {
    mockedHook.usePeerReviewRules.mockReturnValue({
        rules: { ...live, cooldown_days: 1 },
        loaded: true,
    });
    renderPage();
    expect(screen.getByText(/one review every day\./)).toBeTruthy();
    expect(screen.queryByText(/1 days/)).toBeNull();
});

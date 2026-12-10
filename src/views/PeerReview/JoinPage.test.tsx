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
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { JoinPage } from "./JoinPage";
import * as api from "./api";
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
jest.mock("./api", () => ({
    fetchMyProfile: jest.fn(),
    joinPool: jest.fn(),
    patchProfile: jest.fn(),
}));
jest.mock("@/lib/ogsHistory", () => ({ browserHistory: { push: jest.fn() } }));
const mockUser = { anonymous: false, id: 42 };
jest.mock("@/lib/hooks", () => ({ useUser: () => mockUser }));

const mocked = api as jest.Mocked<typeof api>;
const mockedHook = hook as jest.Mocked<typeof hook>;
const live = {
    rank_restrictions: true,
    min_reviewer_rank: 15,
    claim_hours: 48,
    grace_hours: 24,
    rank_table: { "38": 37, "15": 8 },
    honorific_table: [
        { name: "Welcome Rev", band: null, min_reviews: 0, min_score: null, outreach: null },
    ],
} as unknown as PeerReviewRules;

function renderPage() {
    return render(
        <MemoryRouter>
            <JoinPage />
        </MemoryRouter>,
    );
}

async function flush() {
    await act(async () => {
        await Promise.resolve();
    });
}

beforeEach(() => {
    jest.clearAllMocks();
    mockUser.anonymous = false;
    mocked.fetchMyProfile.mockRejectedValue(new Error("404"));
});

test("not yet joined: the agree button is present and the rank table opens from its pulldown", async () => {
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: live, loaded: true });
    renderPage();
    await flush();
    expect(screen.getByRole("button", { name: "I agree, join the pool" })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand to see the rank table" }));
    expect(screen.getByText("9 Dan")).toBeTruthy();
});

test("claim and grace hours come from the rules", async () => {
    mockedHook.usePeerReviewRules.mockReturnValue({
        rules: { ...live, claim_hours: 72, grace_hours: 12 },
        loaded: true,
    });
    renderPage();
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Expand here to see the DOs and DON'Ts" }));
    expect(screen.getByText(/within 72 hours/)).toBeTruthy();
    expect(screen.getByText(/12 hours before your review times out/)).toBeTruthy();
});

test("honorific pulldown shows the live table", async () => {
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: live, loaded: true });
    renderPage();
    await flush();
    fireEvent.click(
        screen.getByRole("button", {
            name: "Expand here to learn about the review rating and honorific system",
        }),
    );
    expect(screen.getByText("Welcome Rev")).toBeTruthy();
    expect(screen.getByText("5 Excellent")).toBeTruthy();
});

test("anonymous: sign-in line, no join button, prose present", async () => {
    mockUser.anonymous = true;
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: null, loaded: true });
    renderPage();
    await flush();
    expect(screen.getByText("Sign in to join the reviewer pool.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "I agree, join the pool" })).toBeNull();
    expect(screen.getByText(/On the board, we are adversaries/)).toBeTruthy();
});

test("a one hour claim or grace reads in the singular", async () => {
    mockedHook.usePeerReviewRules.mockReturnValue({
        rules: { ...live, claim_hours: 1, grace_hours: 1 },
        loaded: true,
    });
    renderPage();
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Expand here to see the DOs and DON'Ts" }));
    expect(screen.getByText(/within 1 hour\./)).toBeTruthy();
    expect(screen.getByText(/1 hour before your review times out/)).toBeTruthy();
});

test("the guide describes the clock's real home and does not promise live updates", async () => {
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: live, loaded: true });
    renderPage();
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Expand here to see the DOs and DON'Ts" }));
    expect(screen.getByText(/clock on your My queue tab/)).toBeTruthy();
    expect(screen.queryByText(/on your OGS user page/)).toBeNull();
    expect(screen.queryByText(/updated in real time/)).toBeNull();
});

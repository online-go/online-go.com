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
import { act, render, screen } from "@testing-library/react";
import * as api from "./api";
import type { PeerReviewRules } from "./types";
import { resetPeerReviewRulesCache, usePeerReviewRules } from "./usePeerReviewRules";

jest.mock("./api", () => ({ fetchRules: jest.fn() }));
const mocked = api as jest.Mocked<typeof api>;

function Probe() {
    const { rules, loaded } = usePeerReviewRules();
    return <span>{!loaded ? "loading" : rules ? `claim ${rules.claim_hours}` : "no rules"}</span>;
}

async function flush() {
    await act(async () => {
        await Promise.resolve();
    });
}

beforeEach(() => {
    jest.clearAllMocks();
    resetPeerReviewRulesCache();
});

test("two consumers share one fetch", async () => {
    mocked.fetchRules.mockResolvedValue({ claim_hours: 48 } as unknown as PeerReviewRules);
    render(
        <>
            <Probe />
            <Probe />
        </>,
    );
    await flush();
    expect(mocked.fetchRules).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("claim 48")).toHaveLength(2);
});

test("a failed fetch resolves to null and the next mount retries", async () => {
    mocked.fetchRules.mockRejectedValueOnce(new Error("down"));
    mocked.fetchRules.mockResolvedValueOnce({ claim_hours: 48 } as unknown as PeerReviewRules);
    const first = render(<Probe />);
    await flush();
    expect(screen.getByText("no rules")).toBeTruthy();
    first.unmount();
    render(<Probe />);
    await flush();
    expect(mocked.fetchRules).toHaveBeenCalledTimes(2);
    expect(screen.getByText("claim 48")).toBeTruthy();
});

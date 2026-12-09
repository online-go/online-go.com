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
import { MemoryRouter } from "react-router-dom";
import { PeerReviewRequest } from "./PeerReviewRequest";
import * as api from "@/views/PeerReview/api";
import type { GameRequestStatus } from "@/views/PeerReview/types";

jest.mock("@/lib/translate", () => ({
    _: (s: string) => s,
    pgettext: (_c: string, s: string) => s,
    interpolate: (s: string, p: Record<string, unknown>) =>
        s.replace(/{{(\w+)}}/g, (_m, k) => String(p[k])),
    moment: () => ({ fromNow: () => "in 3 days" }),
}));
jest.mock("@/views/PeerReview/api", () => ({
    fetchGameRequestStatus: jest.fn(),
    createRequest: jest.fn(),
    requestAction: jest.fn(),
}));
jest.mock("@/views/PeerReview/usePeerReviewAvailability", () => ({
    usePeerReviewAvailability: () => ({ loaded: true, available: true, live: true }),
}));
jest.mock("@/components/Errcode", () => ({
    format_message: (m: { message_id: string }) => m.message_id,
}));
jest.mock("@/lib/rank_utils", () => ({
    ...jest.requireActual("@/lib/rank_utils"),
    rankString: () => "9k",
}));

const mocked = api as jest.Mocked<typeof api>;

const refused: GameRequestStatus = {
    may_request: false,
    reason: null,
    cooldown_until: null,
    min_rank_for_9x9: 21,
    request: null,
};

async function renderWith(status: GameRequestStatus) {
    mocked.fetchGameRequestStatus.mockResolvedValue(status);
    const result = render(
        <MemoryRouter>
            <PeerReviewRequest gameId={7} />
        </MemoryRouter>,
    );
    await act(async () => {
        await Promise.resolve();
    });
    return result;
}

test.each([
    "peer_review_9x9_rank",
    "peer_review_board_size",
    "peer_review_bot_game",
    "peer_review_private_game",
])("a %s refusal shows nothing: the Request page explains the criteria", async (reason) => {
    const { container } = await renderWith({ ...refused, reason });
    expect(container.querySelector(".PeerReviewRequest")).toBeNull();
});

test("a cooldown refusal still says when the next request is allowed", async () => {
    await renderWith({
        ...refused,
        reason: "peer_review_cooldown",
        cooldown_until: "2026-12-12T00:00:00Z",
    });
    expect(screen.getByText("You can request another peer review in 3 days")).toBeTruthy();
});

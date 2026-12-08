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
import * as DynamicHelp from "react-dynamic-help";
import { PeerReviewFeedbackPanel } from "./PeerReviewFeedbackPanel";
import * as api from "@/views/PeerReview/api";

jest.mock("@/lib/translate", () => ({
    _: (s: string) => s,
    pgettext: (_c: string, s: string) => s,
    llm_pgettext: (_c: string, s: string) => s,
    interpolate: (s: string, p: Record<string, unknown>) =>
        s.replace(/{{(\w+)}}/g, (_m, k) => String(p[k])),
    moment: () => ({ fromNow: () => "in 2 days" }),
}));
jest.mock("@/views/PeerReview/api", () => ({
    fetchReviewFeedbackStatus: jest.fn(),
    markReviewSeen: jest.fn(),
    saveFeedback: jest.fn(),
}));
jest.mock("@/components/Errcode", () => ({
    format_message: (m: { message_id: string }) => m.message_id,
}));
const mockUser = { anonymous: false };
jest.mock("@/lib/hooks", () => ({
    useUser: () => mockUser,
}));

const mocked = api as jest.Mocked<typeof api>;

beforeEach(() => {
    jest.clearAllMocks();
    mockUser.anonymous = false;
});
const base = {
    request_id: 5,
    state: "submitted" as const,
    review_seen_at: null,
    feedback_due_at: null,
    max_chars: 20,
    feedback: null,
};

/** A help API double that records which flow the panel triggers. */
function helpApi(triggerFlow: jest.Mock): DynamicHelp.AppApi {
    return {
        registerTargetItem: () => ({ ref: () => {}, active: () => true, used: () => {} }),
        triggerFlow,
        signalUsed: () => {},
    } as unknown as DynamicHelp.AppApi;
}

function renderPanel(triggerFlow: jest.Mock = jest.fn()) {
    return render(
        <DynamicHelp.Api.Provider value={helpApi(triggerFlow)}>
            <PeerReviewFeedbackPanel reviewId={77} />
        </DynamicHelp.Api.Provider>,
    );
}

async function flush() {
    await act(async () => {
        await Promise.resolve();
    });
}

test("renders nothing when the request is not submitted and does not mark seen", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...base,
        role: "requester",
        state: "claimed",
    });
    const { container } = renderPanel();
    await flush();
    expect(container.querySelector(".PeerReviewFeedbackPanel")).toBeNull();
    expect(mocked.markReviewSeen).not.toHaveBeenCalled();
});

test("anonymous viewers make no request and see nothing", async () => {
    mockUser.anonymous = true;
    const { container } = renderPanel();
    await flush();
    expect(mocked.fetchReviewFeedbackStatus).not.toHaveBeenCalled();
    expect(container.querySelector(".PeerReviewFeedbackPanel")).toBeNull();
});

test("requester: marks seen once, saves a rating, then shows delivered", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({ ...base, role: "requester" });
    const seen = {
        ...base,
        role: "requester" as const,
        review_seen_at: new Date().toISOString(),
        feedback_due_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
    };
    mocked.markReviewSeen.mockResolvedValue(seen);
    mocked.saveFeedback.mockResolvedValue({
        ...seen,
        feedback: { score: 4, text: "nice", none_provided: false, delivered: false },
    });
    renderPanel();
    await flush();
    expect(mocked.markReviewSeen).toHaveBeenCalledWith(5);
    fireEvent.click(screen.getAllByRole("radio")[3]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "nice" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await flush();
    expect(mocked.saveFeedback).toHaveBeenCalledWith(5, 4, "nice");
    expect(screen.getByText("Saved")).toBeTruthy();
});

test("reviewer: shows the feedback the server has already frozen", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...base,
        role: "reviewer",
        feedback: { score: 5, text: "thanks", none_provided: false, delivered: true },
    });
    renderPanel();
    await flush();
    expect(screen.getByText("thanks")).toBeTruthy();
    expect(mocked.markReviewSeen).not.toHaveBeenCalled();
});

test("requester: has the rating guidelines pulldown and triggers the intro flow once", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({ ...base, role: "requester" });
    mocked.markReviewSeen.mockResolvedValue({
        ...base,
        role: "requester",
        review_seen_at: "x",
        feedback_due_at: null,
    });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    const toggle = screen.getByRole("button", { name: "Expand here to see the rating guidelines" });
    fireEvent.click(toggle);
    expect(screen.getByText("5 Excellent")).toBeTruthy();
    expect(triggerFlow).toHaveBeenCalledTimes(1);
    expect(triggerFlow).toHaveBeenCalledWith("peer-review-feedback-intro");
});

test("reviewer: no guidelines pulldown and no flow", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...base,
        role: "reviewer",
        feedback: null,
    });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    expect(
        screen.queryByRole("button", { name: "Expand here to see the rating guidelines" }),
    ).toBeNull();
    expect(triggerFlow).not.toHaveBeenCalled();
});

test("requester whose feedback is already delivered: pulldown present, no intro flow", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...base,
        role: "requester",
        review_seen_at: "x",
        feedback: { score: 4, text: "", none_provided: false, delivered: true },
    });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    expect(
        screen.getByRole("button", { name: "Expand here to see the rating guidelines" }),
    ).toBeTruthy();
    expect(triggerFlow).not.toHaveBeenCalled();
});

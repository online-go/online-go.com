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
    sendFeedback: jest.fn(),
}));
jest.mock("@/components/Errcode", () => ({
    format_message: (m: { message_id: string }) => m.message_id,
}));
const mockUser = { anonymous: false };
jest.mock("@/lib/hooks", () => ({
    useUser: () => mockUser,
}));
const dataStore = new Map<string, unknown>();
jest.mock("@/lib/data", () => ({
    ...jest.requireActual("@/lib/data"),
    get: (key: string, def?: unknown) => (dataStore.has(key) ? dataStore.get(key) : def),
    set: (key: string, value: unknown) => dataStore.set(key, value),
    remove: (key: string) => dataStore.delete(key),
}));
jest.mock("@/lib/misc", () => ({ ...jest.requireActual("@/lib/misc"), errorAlerter: jest.fn() }));

const mocked = api as jest.Mocked<typeof api>;

beforeEach(() => {
    jest.clearAllMocks();
    mockUser.anonymous = false;
    dataStore.clear();
});
const base = {
    request_id: 5,
    state: "submitted" as const,
    review_seen_at: null,
    feedback_due_at: null,
    max_chars: 20,
    feedback: null,
};
const open = {
    ...base,
    role: "requester" as const,
    review_seen_at: new Date().toISOString(),
    feedback_due_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
};
const sentFeedback = { score: 4, text: "nice", none_provided: false, sent: true };
const guidelinesToggle = () =>
    screen.queryByRole("button", { name: "Expand here to see the rating guidelines" });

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

test("requester: send is disabled until a rating is chosen, then sends once and shows the sent state", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({ ...base, role: "requester" });
    mocked.markReviewSeen.mockResolvedValue(open);
    mocked.sendFeedback.mockResolvedValue({ ...open, feedback: sentFeedback });
    renderPanel();
    await flush();
    expect(mocked.markReviewSeen).toHaveBeenCalledWith(5);
    const button = screen.getByRole("button", { name: "Send to reviewer" });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getAllByRole("radio")[3]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "nice" } });
    expect(screen.getByText("You cannot change your feedback after sending.")).toBeTruthy();
    fireEvent.click(button);
    fireEvent.click(button);
    await flush();
    expect(mocked.sendFeedback).toHaveBeenCalledTimes(1);
    expect(mocked.sendFeedback).toHaveBeenCalledWith(5, 4, "nice");
    expect(screen.getByText("Your feedback")).toBeTruthy();
    expect(screen.getByText("Sent to reviewer")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("Rate this review")).toBeNull();
    const stars = document.querySelector(".StarRating");
    const toggle = guidelinesToggle();
    expect(stars).toBeTruthy();
    expect(toggle).toBeTruthy();
    expect(
        (stars as Element).compareDocumentPosition(toggle as Element) &
            Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect((toggle as Element).closest(".Collapsible")?.classList.contains("muted")).toBe(true);
});

test("requester: the unsent draft survives a remount and is cleared on send", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue(open);
    const first = renderPanel();
    await flush();
    fireEvent.click(screen.getAllByRole("radio")[2]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "draft" } });
    expect(dataStore.get("peer-review-feedback-draft.5")).toEqual({ score: 3, text: "draft" });
    first.unmount();
    mocked.sendFeedback.mockResolvedValue({
        ...open,
        feedback: { ...sentFeedback, score: 3, text: "draft" },
    });
    renderPanel();
    await flush();
    expect(screen.getByRole("textbox")).toHaveValue("draft");
    fireEvent.click(screen.getByRole("button", { name: "Send to reviewer" }));
    await flush();
    expect(mocked.sendFeedback).toHaveBeenCalledWith(5, 3, "draft");
    expect(dataStore.has("peer-review-feedback-draft.5")).toBe(false);
});

test("requester: a draft is dropped when the server already has sent feedback", async () => {
    dataStore.set("peer-review-feedback-draft.5", { score: 1, text: "stale" });
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({ ...open, feedback: sentFeedback });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    expect(screen.getByText("Sent to reviewer")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send to reviewer" })).toBeNull();
    expect(dataStore.has("peer-review-feedback-draft.5")).toBe(false);
    expect(triggerFlow).not.toHaveBeenCalled();
});

test("requester: a send refused as already sent refetches and shows the server state", async () => {
    mocked.fetchReviewFeedbackStatus
        .mockResolvedValueOnce(open)
        .mockResolvedValueOnce({ ...open, feedback: sentFeedback });
    mocked.sendFeedback.mockRejectedValue({
        responseJSON: { errcode: "peer_review_feedback_sent" },
    });
    renderPanel();
    await flush();
    fireEvent.click(screen.getAllByRole("radio")[3]);
    fireEvent.click(screen.getByRole("button", { name: "Send to reviewer" }));
    await flush();
    await flush();
    expect(mocked.fetchReviewFeedbackStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Sent to reviewer")).toBeTruthy();
});

test("requester: a closed window without feedback has no send button", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...open,
        feedback_due_at: new Date(Date.now() - 1000).toISOString(),
    });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    expect(screen.getByText("The feedback window has closed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send to reviewer" })).toBeNull();
    expect(triggerFlow).not.toHaveBeenCalled();
});

test("reviewer: shows the feedback the requester has sent", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...base,
        role: "reviewer",
        feedback: { score: 5, text: "thanks", none_provided: false, sent: true },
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
    const toggle = guidelinesToggle();
    expect(toggle).toBeTruthy();
    fireEvent.click(toggle as Element);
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
    expect(guidelinesToggle()).toBeNull();
    expect(triggerFlow).not.toHaveBeenCalled();
});

test("requester whose feedback is already sent: pulldown present, no intro flow", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...base,
        role: "requester",
        review_seen_at: "x",
        feedback: { score: 4, text: "", none_provided: false, sent: true },
    });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    expect(guidelinesToggle()).toBeTruthy();
    expect(triggerFlow).not.toHaveBeenCalled();
});

test("requester: a lodged none-provided row is the closed state, not sent feedback", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...open,
        feedback_due_at: new Date(Date.now() - 1000).toISOString(),
        feedback: { score: null, text: "", none_provided: true, sent: false },
    });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    expect(screen.getByText("The feedback window has closed")).toBeTruthy();
    expect(screen.queryByText("Your feedback")).toBeNull();
    expect(screen.queryByText("No feedback given")).toBeNull();
    expect(screen.queryByRole("button", { name: "Send to reviewer" })).toBeNull();
    expect(triggerFlow).not.toHaveBeenCalled();
});

test("requester: a stored draft is neither shown nor kept once the window has closed", async () => {
    dataStore.set("peer-review-feedback-draft.5", { score: 3, text: "late" });
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...open,
        feedback_due_at: new Date(Date.now() - 1000).toISOString(),
    });
    renderPanel();
    await flush();
    expect(screen.getByText("The feedback window has closed")).toBeTruthy();
    expect(document.querySelectorAll(".StarRating .star.filled")).toHaveLength(0);
    expect(screen.queryByText("late")).toBeNull();
    expect(dataStore.has("peer-review-feedback-draft.5")).toBe(false);
});

test("requester: an unsent feedback row past the deadline is the closed state", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...open,
        feedback_due_at: new Date(Date.now() - 1000).toISOString(),
        feedback: { score: 3, text: "", none_provided: false, sent: false },
    });
    renderPanel();
    await flush();
    expect(screen.getByText("The feedback window has closed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send to reviewer" })).toBeNull();
});

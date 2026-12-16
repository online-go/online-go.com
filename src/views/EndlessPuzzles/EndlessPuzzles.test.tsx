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
import type { GobanRendererConfig } from "goban";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
    MemoryRouter,
    Route,
    Routes,
    useLocation,
    useNavigate,
    useNavigationType,
} from "react-router-dom";

import {
    EndlessModerationDetail,
    fetchNext,
    fetchPuzzle,
    getTasterDone,
    finishAttempt,
    NextResponse,
    postRating,
} from "@/lib/endless_puzzles";
import * as data from "@/lib/data";
import { errorAlerter } from "@/lib/misc";
import { MODERATOR_POWERS } from "@/lib/moderation";
import * as preferences from "@/lib/preferences";
import { get, post } from "@/lib/requests";
import { ai_socket } from "@/lib/sockets";
import { rankString, rating_to_rank } from "@/lib/rank_utils";
import { TEST_USER } from "@/views/Game/test_user";
import { toast } from "@/lib/toast";
import { moment } from "@/lib/translate";
import { TransformSettings } from "@/views/Puzzle/PuzzleTransform";
import { openReport } from "@/components/Report";
import { EndlessPuzzles } from "./EndlessPuzzles";

jest.mock("@/lib/endless_puzzles", () => ({
    ...jest.requireActual("@/lib/endless_puzzles"),
    fetchNext: jest.fn(),
    fetchPuzzle: jest.fn(),
    finishAttempt: jest.fn(),
    postRating: jest.fn(),
}));

jest.mock("@/lib/requests", () => ({ get: jest.fn(), post: jest.fn() }));

jest.mock("@/lib/misc", () => ({
    ...jest.requireActual("@/lib/misc"),
    errorAlerter: jest.fn(),
}));

jest.mock("@/lib/sockets", () => {
    const { EventEmitter: MockEventEmitter } = jest.requireActual("eventemitter3");
    return {
        ...jest.requireActual("@/lib/sockets"),
        ai_socket: Object.assign(new MockEventEmitter(), {
            connected: true,
            send: jest.fn(),
            sendPromise: jest.fn(),
        }),
    };
});

jest.mock("@/components/AIReview/positionAnalysis", () => ({
    ...jest.requireActual("@/components/AIReview/positionAnalysis"),
    drawAnalysis: jest.fn(),
}));

jest.mock("@/lib/toast", () => ({ toast: jest.fn() }));
jest.mock("@/lib/sfx", () => ({ sfx: { play: jest.fn() } }));
jest.mock("@/components/Report", () => ({ openReport: jest.fn() }));

type Listener = (...args: unknown[]) => void;

/** The 9x9 board of the mock goban, with the stone at C3 of the puzzle. */
const BOARD = Array.from({ length: 9 }, (_, y) =>
    Array.from({ length: 9 }, (_, x) => (x === 2 && y === 2 ? 1 : 0)),
);

/** A stand-in for goban: it records listeners so a test can send goban's events. */
class MockGoban {
    listeners: { [event: string]: Listener[] } = {};
    engine = {
        cur_move: {
            move_number: 0,
            branches: [],
            correct_answer: false,
            parent: null,
            state: { board: BOARD, player: 1, black_prisoners: 0, white_prisoners: 0 },
            getMoveStringToThisPoint: () => "aa",
            findBranchesWithCorrectAnswer: () => [],
            clearAIMarks() {},
        },
        move_tree: { traverse() {} },
        rules: "japanese",
        komi: 0,
        width: 9,
        height: 9,
        jumpTo: jest.fn(),
        place: jest.fn(),
    };
    waiting_for_puzzle_reply = false;
    on(event: string, listener: Listener) {
        (this.listeners[event] ??= []).push(listener);
    }
    off(event: string, listener: Listener) {
        this.listeners[event] = (this.listeners[event] ?? []).filter((l) => l !== listener);
    }
    emit(event: string, ...args: unknown[]) {
        (this.listeners[event] ?? []).forEach((listener) => listener(...args));
    }
    setMode = jest.fn();
    setBounds = jest.fn();
    disableStonePlacement = jest.fn();
    updateTitleAndStonePlacement = jest.fn();
    showFirst() {}
    showPrevious = jest.fn(() => {
        const cur = this.engine.cur_move as { parent: unknown };
        if (cur.parent) {
            (this.engine as { cur_move: unknown }).cur_move = cur.parent;
        }
    });
    setMarks() {}
    setHeatmap() {}
    setColoredCircles() {}
    redraw() {}
    setCustomMark = jest.fn();
    setMoveTreeContainer = jest.fn();
    setGroupHighlights = jest.fn();
    deleteCustomMark() {}
}

const mockGobans: MockGoban[] = [];
const mockConfigs: unknown[] = [];

jest.mock("@/lib/GobanController", () => ({
    GobanController: class {
        goban = new MockGoban();
        constructor(config: unknown) {
            mockGobans.push(this.goban);
            mockConfigs.push(config);
        }
        destroy() {}
    },
}));

interface MockTabProps {
    type: string;
    title?: string;
    onClick?: () => void;
    onToggle?: (active: boolean) => void;
    disabled?: boolean;
    children?: React.ReactNode;
}

jest.mock("@/components/GobanView", () => {
    const { useState } = jest.requireActual<typeof React>("react");
    const GobanView = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
    function MockTab({ type, title, onClick, onToggle, disabled, children }: MockTabProps) {
        const [on, setOn] = useState(false);
        if (type === "toggle") {
            const toggle = () => {
                setOn(!on);
                onToggle?.(!on);
            };
            return (
                <>
                    <button onClick={toggle}>{title}</button>
                    {on && <div>{children}</div>}
                </>
            );
        }
        return onClick ? (
            <button onClick={onClick} disabled={disabled}>
                {title}
            </button>
        ) : (
            <div>{children}</div>
        );
    }
    GobanView.Tab = MockTab;
    return { GobanView };
});

const mockFetchNext = fetchNext as unknown as jest.Mock;
const mockFetchPuzzle = fetchPuzzle as unknown as jest.Mock;
const mockFinishAttempt = finishAttempt as unknown as jest.Mock;
const mockPostRating = postRating as unknown as jest.Mock;
const mockGet = get as unknown as jest.Mock;
const mockPost = post as unknown as jest.Mock;
const mockAiSend = ai_socket.send as unknown as jest.Mock;
const mockAiSendPromise = ai_socket.sendPromise as unknown as jest.Mock;

const SIGNED_IN_NEXT = {
    attempt_id: 5,
    code: "aBcD2345",
    casual: null,
    rating: 1500,
    deviation: 100,
    puzzle: {
        id: 9,
        revision: 1,
        rating: 1600,
        deviation: 90,
        stars_average: 3.5,
        content: {
            width: 9,
            height: 9,
            initial_player: "black",
            initial_state: { black: "cc", white: "dd" },
            move_tree: { x: -1, y: -1 },
            goal: "kill",
            target: "dd",
        },
    },
} satisfies NextResponse;

/** A rated attempt at another puzzle. */
const OTHER_NEXT = {
    ...SIGNED_IN_NEXT,
    attempt_id: 6,
    code: "eFgH6789",
    puzzle: { ...SIGNED_IN_NEXT.puzzle, id: 10 },
} satisfies NextResponse;

/** Shows the address and how the last navigation changed the history, with the browser's Back. */
function LocationProbe() {
    const location = useLocation();
    const navigationType = useNavigationType();
    const navigate = useNavigate();
    return (
        <>
            <div data-testid="location">{`${navigationType} ${location.pathname}`}</div>
            <button onClick={() => void navigate(-1)}>Browser back</button>
        </>
    );
}

function renderPage(path = "/puzzles/endless") {
    return render(
        <MemoryRouter initialEntries={[path]}>
            <Routes>
                <Route path="/puzzles/endless" element={<EndlessPuzzles />} />
                <Route path="/puzzles/endless/:puzzle_key" element={<EndlessPuzzles />} />
            </Routes>
            <LocationProbe />
        </MemoryRouter>,
    );
}

function enabledNextButtons(): HTMLElement[] {
    return screen
        .queryAllByRole("button", { name: "Next" })
        .filter((button) => !button.hasAttribute("disabled"));
}

function panel(): HTMLElement {
    return document.querySelector(".EndlessModPanel") as HTMLElement;
}

function lastGoban(): MockGoban {
    return mockGobans[mockGobans.length - 1];
}

function moderationDetail(id: number, state = "active"): EndlessModerationDetail {
    return {
        id,
        state: state as EndlessModerationDetail["state"],
        rank: 20,
        deviation: 80,
        attempts: 10,
        rated_attempts: 8,
        solves: 4,
        stars_average: null,
        stars_count: 0,
        open_reports: 0,
        created: "2026-12-01T00:00:00Z",
        content: SIGNED_IN_NEXT.puzzle.content,
    };
}

/**
 * Serves the moderation endpoints: the detail of any id, and for the list `nextId` as the
 * puzzle after the current one.
 */
function serveModeration(nextId: number | null = null) {
    mockGet.mockImplementation((url: string) => {
        const match = url.match(/moderate\/puzzles\/(\d+)$/);
        if (match) {
            return Promise.resolve(moderationDetail(Number(match[1])));
        }
        if (url === "endless_puzzles/moderate/puzzles") {
            return Promise.resolve({ results: nextId === null ? [] : [{ id: nextId }] });
        }
        return new Promise(() => undefined);
    });
}

async function openModPanel() {
    data.set("user", { ...TEST_USER, is_moderator: true });
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    renderPage();
    await screen.findByText("Capture the stones");
    fireEvent.click(screen.getByRole("button", { name: "Moderator" }));
    await screen.findByText("Puzzle #9");
}

async function openByNumber(id: number) {
    fireEvent.change(screen.getByLabelText("Puzzle number"), { target: { value: String(id) } });
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await screen.findByText(`Puzzle #${id}`);
}

beforeEach(() => {
    mockGobans.length = 0;
    // Requests the tests do not serve, such as the user config refresh, never answer.
    mockGet.mockReset().mockReturnValue(new Promise(() => undefined));
    mockPost.mockReset();
    data.set("user", TEST_USER);
    data.remove("endless-puzzles.taster-done");
    mockFetchNext.mockReset();
    mockFetchPuzzle.mockReset();
    mockFinishAttempt.mockReset();
    mockPostRating.mockReset().mockResolvedValue(undefined);
    (toast as jest.Mock).mockReset();
    mockAiSend.mockReset();
    // The AI server never answers unless a test says otherwise.
    mockAiSendPromise.mockReset().mockReturnValue(new Promise(() => undefined));
    (errorAlerter as jest.Mock).mockReset();
    preferences.set("puzzle.randomize.color", true);
    preferences.set("puzzle.randomize.transform", true);
    preferences.set("endless-puzzles.highlight-style", "outline");
    preferences.set("endless-puzzles.highlight-always", true);
    preferences.set("endless-puzzles.stats-expanded", false);
    preferences.set("endless-puzzles.difficulty", "normal");
    // Below one half, so no transform applies unless a test says otherwise.
    jest.spyOn(Math, "random").mockReturnValue(0.1);
});

afterEach(() => {
    jest.restoreAllMocks();
    setReducedMotion(undefined);
});

/** jsdom has no matchMedia; with `reduce` set, the stats row shows new numbers at once. */
function setReducedMotion(reduce: boolean | undefined) {
    Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value:
            reduce === undefined
                ? undefined
                : (query: string) => ({
                      matches: reduce && query === "(prefers-reduced-motion: reduce)",
                  }),
    });
}

test("an empty pool shows a message and no error", async () => {
    mockFetchNext.mockResolvedValue({ puzzle: null });

    renderPage();

    expect(await screen.findByText("No puzzles available right now")).toBeInTheDocument();
    expect(errorAlerter).not.toHaveBeenCalled();
});

test("only the first answer is recorded, and a later correct answer does not say Not solved", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "failed", rank: 19 });
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-wrong-answer");
        lastGoban().emit("puzzle-correct-answer");
    });

    await screen.findByText("You can keep playing, or step through the moves to see the solution.");
    expect(screen.getByText("Correct!")).toBeInTheDocument();
    expect(screen.queryByText("Not solved")).not.toBeInTheDocument();
    expect(mockFinishAttempt).toHaveBeenCalledTimes(1);
    expect(mockFinishAttempt).toHaveBeenCalledWith(
        expect.objectContaining({ attemptId: 5, moves: "aa", solved: false, hintUsed: false }),
    );
});

test("a hint ends the attempt as a hinted failure", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "failed" });
    renderPage();

    fireEvent.click(await screen.findByText("Hint (counts as not solved)"));

    await screen.findByText("Not solved");
    expect(mockFinishAttempt).toHaveBeenCalledWith(
        expect.objectContaining({ attemptId: 5, solved: false, hintUsed: true }),
    );
});

test("a wrong answer offers Try again, not Next, until the player sees a hint", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({
        outcome: "failed",
        rating_before: 1500,
        rating_after: 1450,
    });
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-wrong-answer");
    });

    expect(await screen.findByText("\u221250")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try again/ })).toBeInTheDocument();
    expect(enabledNextButtons()).toHaveLength(0);
    expect(screen.queryByText("Rate puzzle")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hint" }));

    await waitFor(() => expect(enabledNextButtons()).not.toHaveLength(0));
});

test("Try again goes back to just before the wrong move, not to the start", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({
        outcome: "failed",
        rating_before: 1500,
        rating_after: 1450,
    });
    renderPage();
    await screen.findByText("Capture the stones");
    const goban = lastGoban();
    const gobansBefore = mockGobans.length;
    const node = (player: number, parent: object | null, correct_answer = false) => ({
        ...goban.engine.cur_move,
        player,
        parent,
        correct_answer,
        branches: [] as object[],
    });
    const root = node(0, null);
    const b1 = node(1, root);
    const w1 = node(2, b1);
    const b2 = node(1, w1, true);
    const wrong = node(1, w1);
    root.branches.push(b1);
    b1.branches.push(w1);
    w1.branches.push(b2, wrong);
    (goban.engine as { cur_move: unknown }).cur_move = wrong;

    act(() => {
        goban.emit("puzzle-wrong-answer");
    });
    fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));

    expect(goban.engine.cur_move).toBe(w1);
    expect(mockGobans).toHaveLength(gobansBefore);
    expect(screen.queryByRole("button", { name: /Try again/ })).not.toBeInTheDocument();
});

/** The div the last board was drawn in. */
function boardDiv(): HTMLElement {
    return (mockConfigs[mockConfigs.length - 1] as GobanRendererConfig).board_div as HTMLElement;
}

test("a click on the Incorrect banner tries again too", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({
        outcome: "failed",
        rating_before: 1500,
        rating_after: 1450,
    });
    renderPage();
    await screen.findByText("Capture the stones");
    const goban = lastGoban();
    const gobansBefore = mockGobans.length;
    const node = (player: number, parent: object | null, correct_answer = false) => ({
        ...goban.engine.cur_move,
        player,
        parent,
        correct_answer,
        branches: [] as object[],
    });
    const root = node(0, null);
    const b1 = node(1, root);
    const w1 = node(2, b1);
    const b2 = node(1, w1, true);
    const wrong = node(1, w1);
    root.branches.push(b1);
    b1.branches.push(w1);
    w1.branches.push(b2, wrong);
    (goban.engine as { cur_move: unknown }).cur_move = wrong;

    act(() => {
        goban.emit("puzzle-wrong-answer");
    });
    fireEvent.click(await screen.findByRole("button", { name: /Incorrect/ }));

    expect(goban.engine.cur_move).toBe(w1);
    expect(mockGobans).toHaveLength(gobansBefore);
    expect(screen.queryByRole("button", { name: /Try again/ })).not.toBeInTheDocument();
});

test("after a wrong answer the board takes no moves, until Explore answer or Try again", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({
        outcome: "failed",
        rating_before: 1500,
        rating_after: 1450,
    });
    renderPage();
    await screen.findByText("Capture the stones");
    const goban = lastGoban();
    const board = boardDiv();
    expect(board).not.toHaveClass("locked");

    act(() => {
        goban.emit("puzzle-wrong-answer");
    });

    expect(board).toHaveClass("locked");
    expect(goban.disableStonePlacement).toHaveBeenCalled();

    fireEvent.click(await screen.findByRole("button", { name: "Explore answer" }));
    expect(board).not.toHaveClass("locked");
    expect(goban.updateTitleAndStonePlacement).toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Stop exploring" }));
    expect(board).toHaveClass("locked");

    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(boardDiv()).not.toHaveClass("locked");
});

test("a correct answer leaves the board open", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await waitFor(() => expect(enabledNextButtons()).not.toHaveLength(0));
    expect(boardDiv()).not.toHaveClass("locked");
    expect(lastGoban().disableStonePlacement).not.toHaveBeenCalled();
});

test("Try again while exploring stops exploring, then goes back to just before the wrong move", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({
        outcome: "failed",
        rating_before: 1500,
        rating_after: 1450,
    });
    renderPage();
    await screen.findByText("Capture the stones");
    const goban = lastGoban();
    const engine = goban.engine as { cur_move: unknown; jumpTo: jest.Mock };
    engine.jumpTo.mockImplementation((move: unknown) => {
        engine.cur_move = move;
    });
    const node = (player: number, parent: object | null, correct_answer = false) => ({
        ...goban.engine.cur_move,
        player,
        parent,
        correct_answer,
        branches: [] as object[],
    });
    const root = node(0, null);
    const b1 = node(1, root);
    const w1 = node(2, b1);
    const b2 = node(1, w1, true);
    const wrong = node(1, w1);
    const explored = node(2, wrong);
    root.branches.push(b1);
    b1.branches.push(w1);
    w1.branches.push(b2, wrong);
    wrong.branches.push(explored);
    engine.cur_move = wrong;
    act(() => {
        goban.emit("puzzle-wrong-answer");
    });
    fireEvent.click(await screen.findByRole("button", { name: "Explore answer" }));
    engine.cur_move = explored;

    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));

    expect(aiMessages()).toContain("ai-analyze-unsubscribe");
    expect(goban.setMode).toHaveBeenLastCalledWith("puzzle", true);
    expect(screen.queryByRole("button", { name: "Stop exploring" })).not.toBeInTheDocument();
    expect(engine.cur_move).toBe(w1);
});

test("a void result says so and loads the next puzzle in place of it in the history", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "void" });
    renderPage();
    await screen.findByText("Capture the stones");
    mockFetchNext.mockResolvedValue(OTHER_NEXT);

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await waitFor(() => expect(mockFetchNext).toHaveBeenCalledTimes(2));
    await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent(
            "REPLACE /puzzles/endless/eFgH6789",
        ),
    );
    expect(toast).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Solved")).not.toBeInTheDocument();
});

test("on a transformed board the result reports the transform", async () => {
    (Math.random as jest.Mock).mockReturnValue(0.9);
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await screen.findByText("You can keep playing, or step through the moves to see the solution.");
    expect(mockFinishAttempt).toHaveBeenCalledWith(
        expect.objectContaining({
            solved: true,
            transform: new TransformSettings(true, true, true, true),
        }),
    );
});

test("if loading fails after a void result, Next is offered again", async () => {
    mockFetchNext.mockResolvedValueOnce(SIGNED_IN_NEXT).mockRejectedValueOnce(new Error("down"));
    mockFinishAttempt.mockResolvedValue({ outcome: "void" });
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    expect(await screen.findAllByRole("button", { name: "Next" })).not.toHaveLength(0);
    expect(errorAlerter).toHaveBeenCalledTimes(1);
});

test("when the result is not recorded, Report is offered but not rating", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockRejectedValue(new Error("down"));
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-wrong-answer");
    });

    expect(await screen.findByText("Your result could not be recorded.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Report" })).toBeInTheDocument();
    expect(screen.queryByText("Rate puzzle")).not.toBeInTheDocument();
});

test("a signed-in player rates the puzzle of the attempt with stars", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    const { container } = renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });
    await screen.findByText("Rate puzzle");
    const rating = () =>
        container.querySelector(".rate-puzzle:not(.rate-puzzle-compact) .StarRating")!;
    expect(rating()).toHaveClass("unrated");
    expect(rating().querySelectorAll(".fa-star")).toHaveLength(3);
    fireEvent.click(rating().querySelectorAll("i")[3]);

    expect(mockPostRating).toHaveBeenCalledWith(5, 4);
    expect(rating()).toHaveClass("rated");
    expect(rating().querySelectorAll(".fa-star")).toHaveLength(4);
});

test("an anonymous player can neither rate nor report", async () => {
    mockFetchNext.mockResolvedValue({ ...SIGNED_IN_NEXT, attempt_id: null });
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    expect(
        await screen.findByText(
            "You can keep playing, or step through the moves to see the solution.",
        ),
    ).toBeInTheDocument();
    expect(screen.queryByText("Rate puzzle")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Report" })).not.toBeInTheDocument();
});

test("Correct! loads the next puzzle only once the result is in", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    let resolveFinish: (value: { outcome: string }) => void = () => undefined;
    mockFinishAttempt.mockReturnValue(
        new Promise((resolve) => {
            resolveFinish = resolve;
        }),
    );
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });
    fireEvent.click(screen.getByText("Correct!"));
    expect(mockFetchNext).toHaveBeenCalledTimes(1);

    await act(async () => {
        resolveFinish({ outcome: "solved" });
    });
    await screen.findByText("You can keep playing, or step through the moves to see the solution.");
    fireEvent.click(screen.getByText("Correct!"));

    await waitFor(() => expect(mockFetchNext).toHaveBeenCalledTimes(2));
});

test("the outcome line is shown only when the banner does not already say it", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });
    await screen.findByText("You can keep playing, or step through the moves to see the solution.");
    expect(screen.queryByText("Solved")).not.toBeInTheDocument();

    // Stepping back leaves the position the banner was about.
    act(() => {
        lastGoban().emit("cur_move", { move_number: -1 });
    });
    expect(screen.getByText("Solved")).toBeInTheDocument();
});

test("the target and rival stones are outlined as whole chains", async () => {
    const puzzle = SIGNED_IN_NEXT.puzzle;
    mockFetchNext.mockResolvedValue({
        ...SIGNED_IN_NEXT,
        puzzle: { ...puzzle, content: { ...puzzle.content, goal: "race", rival: "cc" } },
    });
    renderPage();
    await screen.findByText("Win the capturing race");

    const config = mockConfigs[mockConfigs.length - 1] as GobanRendererConfig;
    expect(config.group_highlights).toEqual([
        { stones: "dd", kind: "target", expand: "chain", style: "outline" },
        { stones: "cc", kind: "rival", expand: "chain", style: "outline" },
    ]);
    expect(lastGoban().setCustomMark).not.toHaveBeenCalled();
});

/** The group highlights the page last gave the board. */
function shownHighlights(): unknown[] {
    const calls = lastGoban().setGroupHighlights.mock.calls;
    return calls[calls.length - 1][0];
}

test("the highlight style setting reaches the board, and a change updates the same board", async () => {
    preferences.set("endless-puzzles.highlight-style", "fill");
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    renderPage();
    await screen.findByText("Capture the stones");

    const config = mockConfigs[mockConfigs.length - 1] as GobanRendererConfig;
    expect(config.group_highlights).toEqual([
        { stones: "dd", kind: "target", expand: "chain", style: "fill" },
    ]);

    const boards = mockGobans.length;
    fireEvent.click(screen.getByRole("button", { name: "Outline" }));
    expect(shownHighlights()).toEqual([
        { stones: "dd", kind: "target", expand: "chain", style: "outline" },
    ]);
    expect(preferences.get("endless-puzzles.highlight-style")).toBe("outline");
    expect(mockGobans.length).toBe(boards);
});

/** jsdom has no PointerEvent; its fallback, a plain Event, has no pointerType. */
class TestPointerEvent extends MouseEvent {
    readonly pointerType: string;

    constructor(type: string, pointerType: string) {
        super(type, { bubbles: true });
        this.pointerType = pointerType;
    }
}

function pointer(element: HTMLElement, type: string, pointerType: string): void {
    fireEvent(element, new TestPointerEvent(type, pointerType));
}

test("with Always show marked stones off, the goal shows them on hover, focus or tap", async () => {
    preferences.set("endless-puzzles.highlight-always", false);
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    renderPage();
    const goal = await screen.findByText("Capture the stones");
    const marked = [{ stones: "dd", kind: "target", expand: "chain", style: "outline" }];

    const config = mockConfigs[mockConfigs.length - 1] as GobanRendererConfig;
    expect(config.group_highlights).toEqual([]);
    expect(shownHighlights()).toEqual([]);
    expect(goal).toHaveAttribute("tabindex", "0");
    expect(goal).toHaveAttribute("title", "Hover to show the marked stones");

    pointer(goal, "pointerover", "mouse");
    expect(shownHighlights()).toEqual(marked);
    pointer(goal, "pointerout", "mouse");
    expect(shownHighlights()).toEqual([]);

    act(() => goal.focus());
    expect(shownHighlights()).toEqual(marked);
    act(() => goal.blur());
    expect(shownHighlights()).toEqual([]);

    pointer(goal, "pointerdown", "touch");
    expect(shownHighlights()).toEqual(marked);
    pointer(goal, "pointerdown", "touch");
    expect(shownHighlights()).toEqual([]);

    fireEvent.click(screen.getByLabelText("Always show marked stones"));
    expect(shownHighlights()).toEqual(marked);
    expect(preferences.get("endless-puzzles.highlight-always")).toBe(true);
    expect(goal).not.toHaveAttribute("tabindex");
});

test("a moderator with the endless puzzles power sees the gavel, a plain player does not", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    const { unmount } = renderPage();
    await screen.findByText("Capture the stones");
    expect(screen.queryByRole("button", { name: "Moderator" })).not.toBeInTheDocument();
    unmount();

    data.set("user", {
        ...TEST_USER,
        moderator_powers: MODERATOR_POWERS.HANDLE_ENDLESS_PUZZLES,
    });
    renderPage();
    expect(await screen.findByRole("button", { name: "Moderator" })).toBeInTheDocument();
});

test("a puzzle opened from the panel posts no result and changes no rating", async () => {
    serveModeration();
    await openModPanel();

    await openByNumber(42);
    expect(mockGet).toHaveBeenCalledWith("endless_puzzles/moderate/puzzles/42");
    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await screen.findByText("Correct!");
    expect(mockFinishAttempt).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
    expect(screen.queryByText(/Rating change/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your puzzle rank/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Report" })).not.toBeInTheDocument();
});

test("the panel's Next asks for the first puzzle above the current id", async () => {
    serveModeration(15);
    await openModPanel();

    fireEvent.click(within(panel()).getByRole("button", { name: "Next" }));

    await screen.findByText("Puzzle #15");
    expect(mockGet).toHaveBeenCalledWith("endless_puzzles/moderate/puzzles", {
        min_id: 10,
        ordering: "id",
        page_size: 1,
    });
});

test("Back opens the puzzle seen before", async () => {
    serveModeration();
    await openModPanel();
    const back = () => within(panel()).getByRole("button", { name: "Back" });
    expect(back()).toBeDisabled();

    await openByNumber(30);
    await openByNumber(31);
    fireEvent.click(back());
    await screen.findByText("Puzzle #30");
    fireEvent.click(back());
    await screen.findByText("Puzzle #9");

    expect(back()).toBeDisabled();
});

test("retire posts the reason of the button and stays on the puzzle", async () => {
    serveModeration();
    mockPost.mockResolvedValue(moderationDetail(9, "retired"));
    await openModPanel();
    const retireWrong = await screen.findByRole("button", { name: "Retire: wrong" });
    await waitFor(() => expect(retireWrong).toBeEnabled());

    fireEvent.click(retireWrong);

    await screen.findByText("Retired");
    expect(mockPost).toHaveBeenCalledWith("endless_puzzles/moderate/puzzles/9/action", {
        action: "retire",
        reason: "wrong",
    });
    expect(screen.getByText("Puzzle #9")).toBeInTheDocument();
    expect(retireWrong).toBeDisabled();
});

test("showing the move tree during a rated attempt counts as a hint", async () => {
    serveModeration();
    mockFinishAttempt.mockResolvedValue({ outcome: "failed" });
    await openModPanel();

    fireEvent.click(within(panel()).getByRole("switch"));

    await screen.findByText("Not solved");
    expect(mockFinishAttempt).toHaveBeenCalledWith(
        expect.objectContaining({ attemptId: 5, solved: false, hintUsed: true }),
    );
});

/** Plays a puzzle to a wrong (or correct) answer and waits for the result to be recorded. */
async function answer(
    how: "puzzle-wrong-answer" | "puzzle-correct-answer",
    next: NextResponse = SIGNED_IN_NEXT,
) {
    mockFetchNext.mockResolvedValue(next);
    mockFinishAttempt.mockResolvedValue({
        outcome: how === "puzzle-wrong-answer" ? "failed" : "solved",
        rating_before: 1500,
        rating_after: 1450,
    });
    renderPage();
    await screen.findByText("Capture the stones");
    act(() => {
        lastGoban().emit(how);
    });
    await screen.findByText(how === "puzzle-wrong-answer" ? "\u221250" : "Rate puzzle");
}

function aiMessages(): string[] {
    return [...mockAiSend.mock.calls, ...mockAiSendPromise.mock.calls]
        .map((call) => call[0] as string)
        .filter((command) => command.startsWith("ai-analyze"));
}

test("an anonymous visitor is not offered Explore answer", async () => {
    data.set("user", { ...TEST_USER, anonymous: true, supporter: false, supporter_level: 0 });
    mockFetchNext.mockResolvedValue({ ...SIGNED_IN_NEXT, attempt_id: null });
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await screen.findByText("You can keep playing, or step through the moves to see the solution.");
    expect(screen.queryByRole("button", { name: "Explore answer" })).not.toBeInTheDocument();
});

test("a signed-in player who is not a supporter is told so, and nothing goes to the AI", async () => {
    data.set("user", { ...TEST_USER, supporter: false, supporter_level: 0 });
    await answer("puzzle-wrong-answer");

    fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));

    expect(
        screen.getByText("Exploring the answer with the AI is a feature for site supporters."),
    ).toBeInTheDocument();
    expect(
        screen.getByRole("link", {
            name: "Become a site supporter today for in-depth interactive AI reviews",
        }),
    ).toHaveAttribute("href", "/supporter");
    expect(aiMessages()).toEqual([]);
    expect(lastGoban().setMode).not.toHaveBeenCalledWith("analyze", true);
});

test("a supporter is offered Explore answer only once the answer is marked and recorded", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    let resolveFinish: (value: { outcome: string }) => void = () => undefined;
    mockFinishAttempt.mockReturnValue(
        new Promise((resolve) => {
            resolveFinish = resolve;
        }),
    );
    renderPage();
    await screen.findByText("Capture the stones");
    expect(screen.queryByRole("button", { name: "Explore answer" })).not.toBeInTheDocument();

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });
    expect(screen.getByText("Recording your result...")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Explore answer" })).not.toBeInTheDocument();

    await act(async () => {
        resolveFinish({ outcome: "solved" });
    });
    expect(await screen.findByRole("button", { name: "Explore answer" })).toBeInTheDocument();
});

test("Explore answer subscribes, then sends the board on screen for analysis", async () => {
    await answer("puzzle-wrong-answer");

    fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));

    expect(lastGoban().setMode).toHaveBeenCalledWith("analyze", true);
    expect(aiMessages()).toEqual(["ai-analyze-subscribe", "ai-analyze-position"]);
    const channel_id = mockAiSend.mock.calls[0][1].channel_id;
    expect(channel_id).toMatch(/^ai-position-analysis-stream-endless-aBcD2345-/);
    expect(mockAiSendPromise).toHaveBeenCalledWith(
        "ai-analyze-position",
        expect.objectContaining({
            channel_id,
            board: BOARD,
            player: 1,
            black_prisoners: 0,
            white_prisoners: 0,
            moves: [],
        }),
    );
    expect(mockAiSend.mock.invocationCallOrder[0]).toBeLessThan(
        mockAiSendPromise.mock.invocationCallOrder[0],
    );
    expect(screen.getByText("Analyzing...")).toBeInTheDocument();
});

describe("changing the layout keeps the position on the board", () => {
    const BOUNDS = { left: 0, top: 0, right: 4, bottom: 3 };

    /** Shows the puzzle, cropped to BOUNDS, with the moves C3 (black) then B2 (white) played. */
    async function playing() {
        data.set("user", { ...TEST_USER, is_moderator: true });
        preferences.set("puzzle.zoom", true);
        const puzzle = SIGNED_IN_NEXT.puzzle;
        mockFetchNext.mockResolvedValue({
            ...SIGNED_IN_NEXT,
            puzzle: { ...puzzle, content: { ...puzzle.content, bounds: BOUNDS } },
        });
        renderPage();
        await screen.findByText("Capture the stones");
        lastGoban().engine.cur_move.getMoveStringToThisPoint = () => "ccbb";
    }

    function flipHorizontally() {
        fireEvent.click(screen.getByRole("switch", { name: "Debug" }));
        fireEvent.click(screen.getByRole("switch", { name: "Flip horizontally" }));
    }

    test("zooming changes the area shown on the same board", async () => {
        await playing();
        const boards = mockGobans.length;

        fireEvent.click(screen.getByRole("switch", { name: "Zoom" }));
        expect(lastGoban().setBounds).toHaveBeenLastCalledWith({
            top: 0,
            left: 0,
            bottom: 8,
            right: 8,
        });
        fireEvent.click(screen.getByRole("switch", { name: "Zoom" }));
        expect(lastGoban().setBounds).toHaveBeenLastCalledWith(BOUNDS);
        expect(mockGobans.length).toBe(boards);
    });

    test("a flipped board plays the moves again, flipped", async () => {
        await playing();
        const boards = mockGobans.length;

        flipHorizontally();
        expect(mockGobans.length).toBe(boards + 1);
        expect(lastGoban().engine.place.mock.calls.map(([x, y]) => [x, y])).toEqual([
            [6, 2],
            [7, 1],
        ]);
    });

    test("a move that waits for the puzzle's reply is not played again", async () => {
        await playing();
        lastGoban().waiting_for_puzzle_reply = true;

        flipHorizontally();
        expect(lastGoban().engine.place.mock.calls.map(([x, y]) => [x, y])).toEqual([[6, 2]]);
    });

    test("exploring continues on the flipped board", async () => {
        data.set("user", { ...TEST_USER, is_moderator: true });
        await answer("puzzle-wrong-answer");
        fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
        lastGoban().engine.cur_move.getMoveStringToThisPoint = () => "cc";
        mockAiSend.mockClear();

        flipHorizontally();
        expect(lastGoban().setMode).toHaveBeenCalledWith("analyze", true);
        expect(screen.getByRole("button", { name: "Stop exploring" })).toBeInTheDocument();
        expect(aiMessages()).toContain("ai-analyze-subscribe");
    });
});

describe("exploring a zoomed board", () => {
    const BOUNDS = { left: 0, top: 0, right: 4, bottom: 3 };

    async function exploreZoomed() {
        preferences.set("puzzle.zoom", true);
        preferences.set("puzzle.randomize.transform", false);
        const puzzle = SIGNED_IN_NEXT.puzzle;
        await answer("puzzle-wrong-answer", {
            ...SIGNED_IN_NEXT,
            puzzle: { ...puzzle, content: { ...puzzle.content, bounds: BOUNDS } },
        });
        fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
    }

    /** Sends the AI's analysis of the board on screen, with its blue move at `x`, `y`. */
    function analysis(x: number, y: number, intermediate = false) {
        const channel_id = mockAiSend.mock.calls[0][1].channel_id as string;
        const channels = ai_socket as unknown as { emit(channel: string, data: unknown): void };
        act(() => {
            channels.emit(channel_id, {
                board_string: BOARD.flat().join(""),
                intermediate,
                final: !intermediate,
                analysis: {
                    score: 0,
                    win_rate: 0.5,
                    branches: [{ moves: [{ x, y }], visits: 10, score: 0, win_rate: 0.5 }],
                },
            });
        });
    }

    test("the board stays zoomed while the blue move is in the area shown", async () => {
        await exploreZoomed();
        analysis(4, 3);
        expect(lastGoban().setBounds).not.toHaveBeenCalled();
    });

    test("the board zooms out while the blue move is outside the area shown", async () => {
        await exploreZoomed();
        analysis(5, 3);
        expect(lastGoban().setBounds).toHaveBeenCalledWith({
            top: 0,
            left: 0,
            bottom: 8,
            right: 8,
        });

        analysis(2, 2);
        expect(lastGoban().setBounds).toHaveBeenLastCalledWith(BOUNDS);
        expect(lastGoban().setBounds).toHaveBeenCalledTimes(2);
    });

    test("the zoom does not change until the AI's search is final", async () => {
        await exploreZoomed();
        analysis(8, 8, true);
        expect(lastGoban().setBounds).not.toHaveBeenCalled();

        analysis(8, 8);
        expect(lastGoban().setBounds).toHaveBeenCalledTimes(1);
    });

    test("leaving explore zooms back in", async () => {
        await exploreZoomed();
        analysis(8, 8);
        fireEvent.click(screen.getByRole("button", { name: "Stop exploring" }));
        expect(lastGoban().setBounds).toHaveBeenLastCalledWith(BOUNDS);
    });
});

test("exploring posts no result", async () => {
    await answer("puzzle-correct-answer");

    fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
    act(() => {
        lastGoban().emit("cur_move", { move_number: 2 });
        lastGoban().emit("cur_move", { move_number: 1 });
    });
    fireEvent.click(screen.getByRole("button", { name: "Stop exploring" }));

    expect(mockFinishAttempt).toHaveBeenCalledTimes(1);
    expect(mockPost).not.toHaveBeenCalled();
    expect(mockPostRating).not.toHaveBeenCalled();
});

test("exploring after a wrong answer offers Next", async () => {
    await answer("puzzle-wrong-answer");
    expect(enabledNextButtons()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));

    // The action bar's Next and the Next in the feedback box.
    expect(enabledNextButtons()).toHaveLength(2);
});

test("leaving explore mode, and Next, unsubscribe from the analysis", async () => {
    await answer("puzzle-wrong-answer");
    const unsubscribed = () =>
        mockAiSend.mock.calls.filter(([command]) => command === "ai-analyze-unsubscribe");

    fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
    const first = mockAiSend.mock.calls[0][1].channel_id;
    fireEvent.click(screen.getByRole("button", { name: "Stop exploring" }));

    expect(unsubscribed()).toEqual([["ai-analyze-unsubscribe", { channel_id: first }]]);
    expect(lastGoban().setMode).toHaveBeenLastCalledWith("puzzle", true);
    expect(screen.getByText("Incorrect")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
    const second = mockAiSend.mock.calls[mockAiSend.mock.calls.length - 1][1].channel_id;
    fireEvent.click(enabledNextButtons()[0]);

    expect(unsubscribed()).toEqual([
        ["ai-analyze-unsubscribe", { channel_id: first }],
        ["ai-analyze-unsubscribe", { channel_id: second }],
    ]);
    await waitFor(() => expect(mockFetchNext).toHaveBeenCalledTimes(2));
});

test("the address gets the code of a rated puzzle, with no new history entry", async () => {
    data.set("user", { ...TEST_USER, is_moderator: true });
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    renderPage();
    await screen.findByText("Capture the stones");

    expect(screen.getByTestId("location")).toHaveTextContent("REPLACE /puzzles/endless/aBcD2345");
    expect(mockFetchNext).toHaveBeenCalledTimes(1);
    expect(mockFetchPuzzle).not.toHaveBeenCalled();
});

test("Next adds a history entry, and the browser's Back opens the puzzle before it", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    renderPage();
    await screen.findByText("Capture the stones");
    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });
    mockFetchNext.mockResolvedValue(OTHER_NEXT);
    await waitFor(() => expect(enabledNextButtons()).not.toHaveLength(0));

    fireEvent.click(enabledNextButtons()[0]);
    await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent("PUSH /puzzles/endless/eFgH6789"),
    );

    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "played" });
    const boardsBefore = mockConfigs.length;
    fireEvent.click(screen.getByRole("button", { name: "Browser back" }));
    expect(screen.getByTestId("location")).toHaveTextContent("POP /puzzles/endless/aBcD2345");
    await waitFor(() => expect(mockFetchPuzzle).toHaveBeenCalledWith("aBcD2345"));
    await waitFor(() => expect(mockConfigs.length).toBeGreaterThan(boardsBefore));
    expect(screen.getByTestId("location")).toHaveTextContent("POP /puzzles/endless/aBcD2345");
});

test("a puzzle opened from the panel puts its id in the address", async () => {
    serveModeration();
    await openModPanel();

    await openByNumber(42);

    expect(screen.getByTestId("location")).toHaveTextContent("PUSH /puzzles/endless/42");
    expect(mockFetchPuzzle).not.toHaveBeenCalled();
});

test("the code in the address opens that puzzle and stays, and Next goes back to normal play", async () => {
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "link" });
    renderPage("/puzzles/endless/aBcD2345");
    await screen.findByText("Capture the stones");

    expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
    expect(mockFetchPuzzle).toHaveBeenCalledWith("aBcD2345");
    expect(mockFetchNext).not.toHaveBeenCalled();
    expect(screen.getByTestId("location")).toHaveTextContent("POP /puzzles/endless/aBcD2345");

    mockFetchNext.mockResolvedValue(OTHER_NEXT);
    // A casual attempt can be left before it is answered.
    fireEvent.click(enabledNextButtons()[0]);

    await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent("/puzzles/endless/eFgH6789"),
    );
    expect(mockFetchNext).toHaveBeenCalledTimes(1);
    expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
});

test("a puzzle solved before says when, offers Explore answer at once, and can be solved again", async () => {
    mockFetchPuzzle.mockResolvedValue({
        ...SIGNED_IN_NEXT,
        casual: "played",
        solved_at: "2026-03-04T05:06:00+00:00",
    });
    mockFinishAttempt.mockResolvedValue({ outcome: "solved", casual: true });
    renderPage("/puzzles/endless/aBcD2345");
    await screen.findByText("Capture the stones");
    const goban = lastGoban();

    expect(
        screen.getByText(
            `You solved this puzzle on ${moment("2026-03-04T05:06:00+00:00").format("LL")}.`,
        ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explore answer" })).toBeInTheDocument();
    expect(enabledNextButtons()).not.toHaveLength(0);
    expect(document.querySelector(".actions .btn.primary")).toHaveTextContent("Next");
    expect(boardDiv()).not.toHaveClass("locked");

    act(() => {
        goban.emit("puzzle-correct-answer");
    });

    expect(await screen.findByText("Not rated: played before")).toBeInTheDocument();
    expect(mockFinishAttempt).toHaveBeenCalledWith(expect.objectContaining({ solved: true }));
    expect(screen.queryByText(/You solved this puzzle on/)).not.toBeInTheDocument();
});

test("Explore answer on a puzzle solved before explores from the start", async () => {
    mockFetchPuzzle.mockResolvedValue({
        ...SIGNED_IN_NEXT,
        casual: "played",
        solved_at: "2026-03-04T05:06:00+00:00",
    });
    renderPage("/puzzles/endless/aBcD2345");
    await screen.findByText("Capture the stones");

    fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));

    expect(lastGoban().setMode).toHaveBeenLastCalledWith("analyze", true);
    expect(screen.getByRole("button", { name: "Stop exploring" })).toBeInTheDocument();
    expect(mockFinishAttempt).not.toHaveBeenCalled();

    mockFetchNext.mockResolvedValue(OTHER_NEXT);
    fireEvent.click(document.querySelector(".actions .btn.primary") as HTMLElement);
    await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent("/puzzles/endless/eFgH6789"),
    );
});

test("a puzzle played but not solved before offers no Explore answer until it is answered", async () => {
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "played" });
    renderPage("/puzzles/endless/aBcD2345");
    await screen.findByText("Capture the stones");

    expect(screen.queryByText(/You solved this puzzle on/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Explore answer" })).not.toBeInTheDocument();
    expect(document.querySelector(".actions .btn.primary")).toBeNull();
});

test("a casual result says why it is not rated and shows no rating change", async () => {
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "played" });
    mockFinishAttempt.mockResolvedValue({ outcome: "failed", wrong_line: "aa", casual: true });
    renderPage("/puzzles/endless/aBcD2345");
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-wrong-answer");
    });

    expect(await screen.findByText("Not rated: played before")).toBeInTheDocument();
    expect(mockFinishAttempt).toHaveBeenCalledWith(
        expect.objectContaining({ attemptId: 5, casual: true }),
    );
    expect(screen.queryByText(/Rating change/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your puzzle rank/)).not.toBeInTheDocument();
});

test("an anonymous visitor's link open does not count toward the taster", async () => {
    data.set("user", { ...TEST_USER, anonymous: true, supporter: false, supporter_level: 0 });
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, attempt_id: null, casual: "link" });
    mockFinishAttempt.mockImplementation(
        jest.requireActual<typeof import("@/lib/endless_puzzles")>("@/lib/endless_puzzles")
            .finishAttempt,
    );
    renderPage("/puzzles/endless/aBcD2345");
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    expect(await screen.findByText("Not rated: opened from a link")).toBeInTheDocument();
    expect(getTasterDone()).toBe(0);
    expect(mockPost).not.toHaveBeenCalled();
    expect(screen.queryByText(/Rating change/)).not.toBeInTheDocument();
});

test("the address of a puzzle that does not exist says so and offers Next", async () => {
    mockFetchPuzzle.mockRejectedValue({ error_code: "not_found", error: "Puzzle not found" });
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    renderPage("/puzzles/endless/12345");

    expect(await screen.findByText("This puzzle does not exist.")).toBeInTheDocument();
    expect(mockFetchPuzzle).toHaveBeenCalledWith("12345");
    expect(errorAlerter).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    await screen.findByText("Capture the stones");
    expect(screen.getByTestId("location")).toHaveTextContent("REPLACE /puzzles/endless/aBcD2345");
});

test("a retired puzzle opened from a link says so", async () => {
    mockFetchPuzzle.mockResolvedValue({
        ...SIGNED_IN_NEXT,
        casual: "link",
        puzzle: { ...SIGNED_IN_NEXT.puzzle, retired: true },
    });
    renderPage("/puzzles/endless/aBcD2345");

    expect(
        await screen.findByText("This puzzle is retired and is no longer served."),
    ).toBeInTheDocument();
});

test("a moderator's numeric address stays, and the panel's Back goes through the ids", async () => {
    data.set("user", { ...TEST_USER, is_moderator: true });
    serveModeration();
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "link" });
    renderPage("/puzzles/endless/9");
    await screen.findByText("Capture the stones");

    expect(screen.getByTestId("location")).toHaveTextContent("POP /puzzles/endless/9");
    fireEvent.click(screen.getByRole("button", { name: "Moderator" }));
    await screen.findByText("Puzzle #9");
    await openByNumber(30);
    expect(screen.getByTestId("location")).toHaveTextContent("PUSH /puzzles/endless/30");

    fireEvent.click(within(panel()).getByRole("button", { name: "Back" }));

    await screen.findByText("Puzzle #9");
    expect(screen.getByTestId("location")).toHaveTextContent("PUSH /puzzles/endless/9");
    expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
    expect(mockFetchPuzzle).toHaveBeenCalledWith("9");
});

test("a moderator's code address stays, and the puzzle loads once", async () => {
    data.set("user", { ...TEST_USER, is_moderator: true });
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "link" });
    renderPage("/puzzles/endless/aBcD2345");
    await screen.findByText("Capture the stones");
    await act(async () => undefined);

    expect(screen.getByTestId("location")).toHaveTextContent("POP /puzzles/endless/aBcD2345");
    expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
    expect(mockGobans).toHaveLength(1);
});

test("Report sends the code of the attempt, also for a puzzle opened by its id", async () => {
    data.set("user", { ...TEST_USER, is_moderator: true });
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "link" });
    renderPage("/puzzles/endless/9");
    await screen.findByText("Capture the stones");

    fireEvent.click(screen.getByRole("button", { name: "Report" }));

    expect(openReport).toHaveBeenCalledWith({
        reported_endless_puzzle_code: "aBcD2345",
        report_type: "endless_puzzle",
    });
});

/** A taster puzzle as a signed-out visitor gets it: no attempt, no code and no id. */
const TASTER_NEXT = {
    ...SIGNED_IN_NEXT,
    attempt_id: null,
    code: null,
    puzzle: { ...SIGNED_IN_NEXT.puzzle, id: undefined },
} satisfies NextResponse;

test("a taster puzzle stays at the address of the page", async () => {
    data.set("user", { ...TEST_USER, anonymous: true, supporter: false, supporter_level: 0 });
    mockFetchNext.mockResolvedValue(TASTER_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    renderPage();
    await screen.findByText("Capture the stones");
    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });
    await waitFor(() => expect(enabledNextButtons()).not.toHaveLength(0));

    fireEvent.click(enabledNextButtons()[0]);

    await waitFor(() => expect(mockGobans).toHaveLength(2));
    expect(screen.getByTestId("location")).toHaveTextContent("POP /puzzles/endless");
    expect(screen.getByTestId("location")).not.toHaveTextContent("/puzzles/endless/");
    expect(mockFetchNext).toHaveBeenCalledTimes(2);
});

test("Next from a code link to a taster puzzle goes to the address of the page, and loads once", async () => {
    data.set("user", { ...TEST_USER, anonymous: true, supporter: false, supporter_level: 0 });
    mockFetchPuzzle.mockResolvedValue({ ...TASTER_NEXT, code: "aBcD2345", casual: "link" });
    mockFetchNext.mockResolvedValue(TASTER_NEXT);
    renderPage("/puzzles/endless/aBcD2345");
    await screen.findByText("Capture the stones");

    fireEvent.click(enabledNextButtons()[0]);

    await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent(/^PUSH \/puzzles\/endless$/),
    );
    await act(async () => undefined);
    expect(mockFetchNext).toHaveBeenCalledTimes(1);
    expect(mockGobans).toHaveLength(2);
});

test("at the end of the taster, a signed-out visitor is asked to sign in or register", async () => {
    data.set("user", { ...TEST_USER, anonymous: true, supporter: false, supporter_level: 0 });
    mockFetchNext.mockResolvedValue({ puzzle: null, sign_in_required: true });
    renderPage();

    expect(
        await screen.findByText(
            "You have done the free puzzles. Sign in or create an account to get more puzzles at your strength.",
        ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sign In" })).toHaveAttribute(
        "href",
        "/sign-in#/puzzles/endless",
    );
    expect(screen.getByRole("link", { name: "Register" })).toHaveAttribute(
        "href",
        "/register#/puzzles/endless",
    );
    expect(screen.queryByText("No puzzles available right now")).not.toBeInTheDocument();
    expect(errorAlerter).not.toHaveBeenCalled();
});

test("the end of the taster after a code link takes the address of the page", async () => {
    data.set("user", { ...TEST_USER, anonymous: true, supporter: false, supporter_level: 0 });
    mockFetchPuzzle.mockResolvedValue({ ...TASTER_NEXT, code: "aBcD2345", casual: "link" });
    mockFetchNext.mockResolvedValue({ puzzle: null, sign_in_required: true });
    renderPage("/puzzles/endless/aBcD2345");
    await screen.findByText("Capture the stones");

    fireEvent.click(enabledNextButtons()[0]);

    expect(
        await screen.findByText(
            "You have done the free puzzles. Sign in or create an account to get more puzzles at your strength.",
        ),
    ).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent(/^REPLACE \/puzzles\/endless$/);
    await act(async () => undefined);
    expect(mockFetchNext).toHaveBeenCalledTimes(1);
    expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
});

const STATS = { points: 1284, run: 4, best_run: 12, daily_solves: 2 };

const STATS_NEXT = { ...SIGNED_IN_NEXT, stats: STATS } satisfies NextResponse;

/** The row of points and rating at the bottom of the panel. */
function statsRow(): HTMLElement {
    return document.querySelector(".EndlessPuzzleStats") as HTMLElement;
}

/** The flame and the run next to the points; null when there is no run. */
function streak(): HTMLElement | null {
    return statsRow().querySelector(".streak");
}

function deltas(): string[] {
    return Array.from(statsRow().querySelectorAll(".delta")).map((d) => d.textContent ?? "");
}

/** A rated solve that earns 21 points and 12 rating points. */
const RATED_SOLVE = {
    outcome: "solved",
    rating_before: 1500,
    rating_after: 1512,
    rank: rating_to_rank(1512),
    points: { base: 15, run_bonus: 6, daily_bonus: 0, total: 21 },
    stats: { points: 1305, run: 5, best_run: 12, daily_solves: 3 },
};

test("the stats row shows the points, the run and the rating, with no rank", async () => {
    mockFetchNext.mockResolvedValue(STATS_NEXT);
    renderPage();
    await screen.findByText("Capture the stones");

    expect(statsRow()).toHaveAttribute("aria-expanded", "false");
    expect(within(statsRow()).getByTitle("Points")).toHaveTextContent(/^1,284/);
    expect(statsRow()).not.toHaveTextContent(/points/i);
    expect(streak()).toHaveTextContent("4");
    expect(statsRow().querySelector(".rating")).toHaveTextContent(/^1500$/);
    expect(statsRow()).not.toHaveTextContent(rankString(rating_to_rank(1500)));
    expect(screen.queryByText(/Your puzzle rank/)).not.toBeInTheDocument();
    expect(deltas()).toEqual([]);
});

test("the difficulty is in the settings, and the panel shows no puzzle number", async () => {
    mockFetchNext.mockResolvedValue(STATS_NEXT);
    renderPage();
    await screen.findByText("Capture the stones");

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "#9" })).not.toBeInTheDocument();
    const settings = within(document.querySelector(".PuzzleSettings") as HTMLElement);
    expect(settings.getByText("Difficulty")).toBeInTheDocument();
    expect(settings.getByRole("button", { name: "Normal" })).toHaveAttribute(
        "aria-pressed",
        "true",
    );

    fireEvent.click(settings.getByRole("button", { name: "Harder" }));

    expect(preferences.get("endless-puzzles.difficulty")).toBe("harder");
    expect(settings.getByRole("button", { name: "Harder" })).toHaveAttribute(
        "aria-pressed",
        "true",
    );
});

test("a click on the stats row shows each number on its own line, and is remembered", async () => {
    mockFetchNext.mockResolvedValue(STATS_NEXT);
    const { unmount } = renderPage();
    await screen.findByText("Capture the stones");

    fireEvent.click(statsRow());

    expect(statsRow()).toHaveAttribute("aria-expanded", "true");
    expect(preferences.get("endless-puzzles.stats-expanded")).toBe(true);
    const row = within(statsRow());
    expect(row.getByText("Points")).toBeInTheDocument();
    expect(row.getByText("1,284")).toBeInTheDocument();
    expect(row.getByText(/^1500 ± \d+$/)).toBeInTheDocument();
    expect(statsRow()).not.toHaveTextContent(rankString(rating_to_rank(1500)));
    expect(row.getByText("Streak")).toBeInTheDocument();
    expect(streak()).toHaveTextContent("4");
    expect(statsRow()).not.toHaveTextContent(/in a row|Daily bonus/);
    unmount();

    renderPage();
    await screen.findByText("Capture the stones");
    expect(statsRow()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(statsRow());
    expect(preferences.get("endless-puzzles.stats-expanded")).toBe(false);
});

test("a signed-out visitor sees no rating, only the prompt to sign in to earn points", async () => {
    preferences.set("endless-puzzles.stats-expanded", true);
    data.set("user", { ...TEST_USER, anonymous: true, supporter: false, supporter_level: 0 });
    mockFetchNext.mockResolvedValue(TASTER_NEXT);
    renderPage();
    await screen.findByText("Capture the stones");

    expect(screen.getByText("Sign in to earn points")).toBeInTheDocument();
    expect(statsRow()).toBeNull();
    expect(screen.queryByText(/1500/)).not.toBeInTheDocument();
    expect(screen.queryByText("Puzzle Rating")).not.toBeInTheDocument();
});

test("a rated result shows the new totals with the changes, and the next puzzle clears them", async () => {
    setReducedMotion(true);
    preferences.set("endless-puzzles.stats-expanded", true);
    mockFetchNext.mockResolvedValue(STATS_NEXT);
    mockFinishAttempt.mockResolvedValue(RATED_SOLVE);
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await waitFor(() => expect(deltas()).toEqual(["+21", "+12"]));
    const row = within(statsRow());
    expect(row.getByText("1,305")).toBeInTheDocument();
    expect(row.getByText(/^1512 ± \d+$/)).toBeInTheDocument();
    expect(streak()).toHaveTextContent("5");
    expect(screen.queryByText(/Rating change/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Your puzzle rank/)).not.toBeInTheDocument();

    mockFetchNext.mockResolvedValue({
        ...SIGNED_IN_NEXT,
        rating: 1512,
        code: OTHER_NEXT.code,
        puzzle: OTHER_NEXT.puzzle,
        stats: RATED_SOLVE.stats,
    });
    fireEvent.click(enabledNextButtons()[0]);

    await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent("/puzzles/endless/eFgH6789"),
    );
    expect(deltas()).toEqual([]);
    expect(within(statsRow()).getByText("1,305")).toBeInTheDocument();
});

test("a rated solve shows the run from before it first, then the run after it", async () => {
    mockFetchNext.mockResolvedValue(STATS_NEXT);
    mockFinishAttempt.mockResolvedValue(RATED_SOLVE);
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await waitFor(() => expect(deltas()).toEqual(["+21", "+12"]));
    expect(streak()).toHaveTextContent("4");
    await waitFor(() => expect(streak()).toHaveTextContent("5"), { timeout: 3000 });
});

test("a rated result updates the rating uncertainty from the deviation after it", async () => {
    setReducedMotion(true);
    preferences.set("endless-puzzles.stats-expanded", true);
    mockFetchNext.mockResolvedValue(STATS_NEXT);
    mockFinishAttempt.mockResolvedValue({ ...RATED_SOLVE, deviation_after: 60 });
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await waitFor(() => expect(deltas()).toEqual(["+21", "+12"]));
    expect(within(statsRow()).getByText(/±/)).toHaveTextContent(/^\+121512 ± 60$/);
});

test("a rated miss shows only the rating change, and the run goes away", async () => {
    setReducedMotion(true);
    mockFetchNext.mockResolvedValue(STATS_NEXT);
    mockFinishAttempt.mockResolvedValue({
        outcome: "failed",
        rating_before: 1500,
        rating_after: 1488,
        points: { base: 0, run_bonus: 0, daily_bonus: 0, total: 0 },
        stats: { ...STATS, run: 0 },
    });
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-wrong-answer");
    });

    await waitFor(() => expect(deltas()).toEqual(["\u221212"]));
    expect(within(statsRow()).getByText("1,284")).toBeInTheDocument();
    expect(streak()).toBeNull();
});

test("a casual result changes nothing in the stats row", async () => {
    mockFetchPuzzle.mockResolvedValue({ ...STATS_NEXT, casual: "link" });
    mockFinishAttempt.mockResolvedValue({ outcome: "solved", casual: true });
    renderPage("/puzzles/endless/aBcD2345");
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    expect(await screen.findByText("Not rated: opened from a link")).toBeInTheDocument();
    expect(deltas()).toEqual([]);
    expect(within(statsRow()).getByText("1,284")).toBeInTheDocument();
});

test("a signed-out visitor's rated result shows no rating change and posts nothing", async () => {
    setReducedMotion(true);
    data.set("user", { ...TEST_USER, anonymous: true, supporter: false, supporter_level: 0 });
    mockFetchNext.mockResolvedValue({ ...SIGNED_IN_NEXT, attempt_id: null, code: null });
    mockFinishAttempt.mockImplementation(
        jest.requireActual<typeof import("@/lib/endless_puzzles")>("@/lib/endless_puzzles")
            .finishAttempt,
    );
    renderPage();
    await screen.findByText("Capture the stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await waitFor(() => expect(getTasterDone()).toBe(1));
    expect(statsRow()).toBeNull();
    expect(screen.queryByText(/1500/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Rating change/)).not.toBeInTheDocument();
    expect(screen.getByText("Sign in to earn points")).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
});

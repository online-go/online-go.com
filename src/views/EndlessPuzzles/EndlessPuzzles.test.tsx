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
import { GobanConfig, GobanRendererConfig, MoveTreeJson, TestGoban } from "goban";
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
    postRetry,
    ResultResponse,
} from "@/lib/endless_puzzles";
import * as data from "@/lib/data";
import { errorAlerter } from "@/lib/misc";
import { MODERATOR_POWERS } from "@/lib/moderation";
import * as preferences from "@/lib/preferences";
import { get, post } from "@/lib/requests";
import { ai_socket } from "@/lib/sockets";
import { TEST_USER } from "@/views/Game/test_user";
import { toast } from "@/lib/toast";
import { moment } from "@/lib/translate";
import { TransformSettings } from "@/views/Puzzle/PuzzleTransform";
import * as puzzleTransform from "@/views/Puzzle/PuzzleTransform";
import type { EndlessPuzzleReportContext, EndlessPuzzleReportMove } from "@/components/Report";
import * as endlessBoard from "./endlessBoard";
import { EndlessPuzzles } from "./EndlessPuzzles";

jest.mock("@/lib/endless_puzzles", () => ({
    ...jest.requireActual("@/lib/endless_puzzles"),
    fetchNext: jest.fn(),
    fetchPuzzle: jest.fn(),
    finishAttempt: jest.fn(),
    postRating: jest.fn(),
    postRetry: jest.fn(),
}));

jest.mock("@/lib/requests", () => ({
    get: jest.fn(),
    post: jest.fn(),
    api1: (url: string) => url,
}));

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
jest.mock("@/lib/swal_config", () => ({ alert: { fire: jest.fn(async () => ({})) } }));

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

/** The goban engine with a goban that draws nothing; a test can tap on it. */
class MockRealGoban extends TestGoban {
    click(x: number, y: number) {
        this.tapAtImpl(x, y, false, false, false, 0);
    }
}

const mockGobans: MockGoban[] = [];
const mockConfigs: unknown[] = [];
/** The boards built use MockRealGoban; else MockGoban. */
let mockRealGoban = false;

jest.mock("@/lib/GobanController", () => ({
    GobanController: class {
        goban: MockGoban;
        constructor(config: GobanConfig) {
            this.goban = mockRealGoban
                ? (new MockRealGoban(config) as unknown as MockGoban)
                : new MockGoban();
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
const mockPostRetry = postRetry as unknown as jest.Mock;
const mockGet = get as unknown as jest.Mock;
const mockPost = post as unknown as jest.Mock;
const mockAiSend = ai_socket.send as unknown as jest.Mock;
const mockAiSendPromise = ai_socket.sendPromise as unknown as jest.Mock;

const SIGNED_IN_NEXT = {
    attempt_id: 5,
    code: "aBcD2345",
    casual: null,
    rating: 1500.4,
    deviation: 99.75,
    puzzle: {
        id: 9,
        revision: 1,
        rating: 1600.625,
        deviation: 90.25,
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

const ANONYMOUS_USER = { ...TEST_USER, anonymous: true, supporter: false, supporter_level: 0 };

/** A rated miss that costs 50 rating points. */
const RATED_MISS = {
    outcome: "failed",
    rating_before: SIGNED_IN_NEXT.rating,
    rating_after: 1450.4,
    deviation_after: 89.25,
    puzzle_rating: SIGNED_IN_NEXT.puzzle.rating,
} satisfies ResultResponse;

const realFinishAttempt =
    jest.requireActual<typeof import("@/lib/endless_puzzles")>(
        "@/lib/endless_puzzles",
    ).finishAttempt;

/** Holds back the result of the attempt until the returned function is called with it. */
function deferFinish(): (value: { outcome: string }) => void {
    let resolveFinish: (value: { outcome: string }) => void = () => undefined;
    mockFinishAttempt.mockReturnValue(
        new Promise((resolve) => {
            resolveFinish = resolve;
        }),
    );
    return (value) => resolveFinish(value);
}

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
            <button onClick={() => void navigate(1)}>Browser forward</button>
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

/** Renders the page at `path` and waits for the puzzle. */
async function showPuzzle(path?: string) {
    const result = renderPage(path);
    await screen.findByText("Capture the stones");
    return result;
}

/** Waits for the address the router shows. The router commits a navigation in its own render. */
async function expectLocation(text: string | RegExp) {
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(text));
}

/** Sends a goban event from the board shown. */
function emit(event: string, ...args: unknown[]) {
    act(() => {
        lastGoban().emit(event, ...args);
    });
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
        rating: 1876.75,
        deviation: 80.375,
        seed_rating: 1750.5,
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
    await showPuzzle();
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
    mockRealGoban = false;
    // Requests the tests do not serve, such as the user config refresh, never answer.
    mockGet.mockReset().mockReturnValue(new Promise(() => undefined));
    mockPost.mockReset();
    data.set("user", TEST_USER);
    data.remove("endless-puzzles.taster-done");
    mockFetchNext.mockReset().mockResolvedValue(SIGNED_IN_NEXT);
    mockFetchPuzzle.mockReset();
    mockFinishAttempt.mockReset();
    mockPostRating.mockReset().mockResolvedValue({});
    mockPostRetry.mockReset().mockResolvedValue({});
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
    const dialog = document.querySelector(".Report-container");
    if (dialog) {
        fireEvent.click(dialog);
    }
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
                      addEventListener: jest.fn(),
                      removeEventListener: jest.fn(),
                  }),
    });
}

test("the loading indicator clears when the first puzzle arrives", async () => {
    renderPage();

    const loading = screen.getByRole("status", { name: "Loading puzzle" });
    expect(loading.querySelector(".loading-spinner")).toBeInTheDocument();
    await screen.findByText("Capture the stones");
    expect(loading).not.toBeInTheDocument();
});

test("an empty pool shows a message and no error", async () => {
    mockFetchNext.mockResolvedValue({ puzzle: null });

    renderPage();

    expect(await screen.findByText("No puzzles available right now")).toBeInTheDocument();
    expect(errorAlerter).not.toHaveBeenCalled();
});

/** The whole text of the line that says how the attempt stands. */
function statusText(): string | null {
    return document.querySelector(".EndlessPuzzleResult [role=status]")!.textContent;
}

function expectPracticeSolve() {
    expect(screen.getByRole("link", { name: "Correct!" })).toBeInTheDocument();
    expect(statusText()).toBe("You solved it in practice.");
}

test("a late result applies to the first answer even after a practice solve", async () => {
    const resolveFinish = deferFinish();
    await showPuzzle();
    act(() => {
        lastGoban().emit("puzzle-wrong-answer");
        lastGoban().emit("puzzle-correct-answer");
    });

    expect(statusText()).toBe("You solved it in practice.Sending your first answer...");
    expect(deltas()).toEqual([]);

    await act(async () => resolveFinish(RATED_MISS));

    expectPracticeSolve();
    expect(deltas()).toEqual(["\u221250"]);
    expect(mockFinishAttempt).toHaveBeenCalledTimes(1);
    expect(mockFinishAttempt).toHaveBeenCalledWith(
        expect.objectContaining({ attemptId: 5, moves: "aa", solved: false, hintUsed: false }),
    );
});

test("a hint counts as a miss even when the player solves the puzzle afterward", async () => {
    mockFinishAttempt.mockResolvedValue(RATED_MISS);
    await showPuzzle();

    fireEvent.click(screen.getByText("Hint (counts as not solved)"));

    await waitFor(() => expect(statusText()).toBe("Give it a try"));
    emit("puzzle-correct-answer");
    expectPracticeSolve();
    expect(deltas()).toEqual(["\u221250"]);
    expect(mockFinishAttempt).toHaveBeenCalledTimes(1);
    expect(mockFinishAttempt).toHaveBeenCalledWith(
        expect.objectContaining({ attemptId: 5, solved: false, hintUsed: true }),
    );
});

test("a wrong answer offers Try again, not Next, until the player sees a hint", async () => {
    await answer("puzzle-wrong-answer");

    expect(screen.getByRole("button", { name: /Try again/ })).toBeInTheDocument();
    expect(enabledNextButtons()).toHaveLength(0);
    expect(screen.queryByText("Rate puzzle")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Hint" }));

    await waitFor(() => expect(enabledNextButtons()).not.toHaveLength(0));
});

/**
 * Builds the line B1, W1 from the start, with a correct B2 and a wrong move after W1, and puts
 * the board on the wrong move.
 */
function wrongMoveTree(goban: MockGoban) {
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
    return { node, w1, wrong };
}

test.each(["Try again", "Incorrect"])(
    "a click on %s goes back to just before the wrong move, not to the start",
    async (name) => {
        mockFinishAttempt.mockResolvedValue(RATED_MISS);
        await showPuzzle();
        const goban = lastGoban();
        const gobansBefore = mockGobans.length;
        const { w1 } = wrongMoveTree(goban);

        emit("puzzle-wrong-answer");
        fireEvent.click(await screen.findByRole("button", { name: new RegExp(name) }));

        expect(goban.engine.cur_move).toBe(w1);
        expect(mockGobans).toHaveLength(gobansBefore);
        expect(screen.queryByRole("button", { name: /Try again/ })).not.toBeInTheDocument();
    },
);

/** The div the last board was drawn in. */
function boardDiv(): HTMLElement {
    return (mockConfigs[mockConfigs.length - 1] as GobanRendererConfig).board_div as HTMLElement;
}

test("after a wrong answer the board takes no moves, until Explore answer or Try again", async () => {
    mockFinishAttempt.mockResolvedValue(RATED_MISS);
    await showPuzzle();
    const goban = lastGoban();
    const board = boardDiv();
    expect(board).not.toHaveClass("locked");

    emit("puzzle-wrong-answer");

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
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    await showPuzzle();

    emit("puzzle-correct-answer");

    await waitFor(() => expect(enabledNextButtons()).not.toHaveLength(0));
    expect(boardDiv()).not.toHaveClass("locked");
    expect(lastGoban().disableStonePlacement).not.toHaveBeenCalled();
});

test("a void result says so and loads the next puzzle in place of it in the history", async () => {
    mockFinishAttempt.mockResolvedValue({ outcome: "void" });
    await showPuzzle();
    mockFetchNext.mockResolvedValue(OTHER_NEXT);

    emit("puzzle-correct-answer");

    await waitFor(() => expect(mockFetchNext).toHaveBeenCalledTimes(2));
    await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent(
            "REPLACE /puzzles/endless/eFgH6789",
        ),
    );
    expect(toast).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".EndlessPuzzleResult")).not.toBeInTheDocument();
    expect(deltas()).toEqual([]);
});

test("on a transformed board the result reports the transform", async () => {
    (Math.random as jest.Mock).mockReturnValue(0.9);
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    await showPuzzle();

    emit("puzzle-correct-answer");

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
    await showPuzzle();

    emit("puzzle-correct-answer");

    expect(await screen.findByText("This puzzle does not count.")).toBeInTheDocument();
    expect(enabledNextButtons()).not.toHaveLength(0);
    expect(screen.queryByText("Rate puzzle")).not.toBeInTheDocument();
    expect(deltas()).toEqual([]);
    expect(errorAlerter).toHaveBeenCalledTimes(1);
});

test("Send again resends the original miss after a practice solve", async () => {
    mockFinishAttempt.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce(RATED_MISS);
    await showPuzzle();

    emit("puzzle-wrong-answer");

    await screen.findByText(/Could not confirm your result/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(statusText()).not.toMatch(/Keep going!/);
    emit("puzzle-correct-answer");
    const resend = screen.getByRole("button", { name: "Send again" });
    expect(resend).toHaveAccessibleDescription(
        /practice.*Your first answer was incorrect.*Send your first answer again/,
    );
    expect(deltas()).toEqual([]);
    expect(screen.getByRole("button", { name: "Report" })).toBeInTheDocument();
    expect(screen.queryByText("Rate puzzle")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Explore answer" })).not.toBeInTheDocument();
    expect(enabledNextButtons()).toHaveLength(0);
    lastGoban().engine.cur_move.getMoveStringToThisPoint = () => "aabb";

    fireEvent.click(resend);

    expect(await screen.findByText("\u221250")).toBeInTheDocument();
    expectPracticeSolve();
    expect(mockFinishAttempt).toHaveBeenCalledTimes(2);
    expect(mockFinishAttempt.mock.calls[1][0]).toEqual(mockFinishAttempt.mock.calls[0][0]);
    expect(mockFinishAttempt.mock.calls[1][0]).toMatchObject({ moves: "aa", solved: false });
    expect(screen.queryByRole("button", { name: "Send again" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explore answer" })).toBeInTheDocument();
});

test("Send again after a hint says that the hint was the first answer", async () => {
    mockFinishAttempt.mockRejectedValue(new Error("down"));
    await showPuzzle();

    fireEvent.click(screen.getByText("Hint (counts as not solved)"));

    expect(await screen.findByRole("button", { name: "Send again" })).toHaveAccessibleDescription(
        /You used a hint on your first try.*Send your first answer again/,
    );
});

test("when Send again finds the result already recorded, the player goes on", async () => {
    mockFinishAttempt
        .mockRejectedValueOnce(new Error("down"))
        .mockRejectedValueOnce({ error_code: "already_finished" });
    await showPuzzle();
    emit("puzzle-wrong-answer");
    await screen.findByText(/Could not confirm your result/);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    emit("puzzle-correct-answer");

    fireEvent.click(screen.getByRole("button", { name: "Send again" }));

    await screen.findByText(/Result details are unavailable/);
    expect(statusText()).toMatch(/^You solved it in practice\./);
    expect(statusText()).not.toMatch(/first/);
    expect(deltas()).toEqual([]);
    expect(screen.getByRole("button", { name: "Explore answer" })).toBeInTheDocument();
    expect(enabledNextButtons()).not.toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Send again" })).not.toBeInTheDocument();
    expect(errorAlerter).toHaveBeenCalledTimes(1);
});

test("a signed-in player rates the puzzle of the attempt with stars", async () => {
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    const { container } = await showPuzzle();

    emit("puzzle-correct-answer");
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

test("Correct! loads the next puzzle only once the result is in", async () => {
    const resolveFinish = deferFinish();
    await showPuzzle();

    emit("puzzle-correct-answer");
    fireEvent.click(screen.getByText("Correct!"));
    expect(mockFetchNext).toHaveBeenCalledTimes(1);

    await act(async () => {
        resolveFinish({ outcome: "solved" });
    });
    await screen.findByText("You can keep playing, or step through the moves to see the solution.");
    fireEvent.click(screen.getByText("Correct!"));

    await waitFor(() => expect(mockFetchNext).toHaveBeenCalledTimes(2));
});

test("after a miss, the page only encourages the player, until the player solves it", async () => {
    await answer("puzzle-wrong-answer");
    expect(statusText()).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(statusText()).toBe("Keep going!");
    expect(document.querySelector(".EndlessPuzzleResult i")).not.toBeInTheDocument();

    emit("puzzle-correct-answer");
    expectPracticeSolve();
    emit("cur_move", { move_number: -1 });
    expect(statusText()).toBe("You solved it in practice.");
});

test("exploring after a miss shows no encouragement", async () => {
    await answer("puzzle-wrong-answer");
    fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
    emit("cur_move", { move_number: -1 });

    expect(screen.queryByText("Incorrect")).not.toBeInTheDocument();
    expect(statusText()).toBe("");
});

test("the outcome line is shown only when the banner does not already say it", async () => {
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    await showPuzzle();

    emit("puzzle-correct-answer");
    await screen.findByText("You can keep playing, or step through the moves to see the solution.");
    expect(screen.queryByText(/first try|practice/i)).not.toBeInTheDocument();

    // Stepping back leaves the position the banner was about.
    emit("cur_move", { move_number: -1 });
    expect(screen.getByText("Solved on the first try")).toBeInTheDocument();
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
    await showPuzzle();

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

/** jsdom has no matchMedia; this one matches the touch-only device query. */
function emulateTouchOnlyDevice() {
    Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value: (query: string) => ({
            matches: query === "(any-hover: none) and (any-pointer: coarse)",
            addEventListener: jest.fn(),
            removeEventListener: jest.fn(),
        }),
    });
}

test("on a touch device the goal shows the colour to play, after any colour swap", async () => {
    emulateTouchOnlyDevice();
    (Math.random as jest.Mock).mockReturnValue(0.9);
    await showPuzzle();

    expect(screen.getByText("White to play")).toBeInTheDocument();
});

test("with a mouse the goal leaves the colour to play to the board", async () => {
    await showPuzzle();

    expect(screen.queryByText("Black to play")).not.toBeInTheDocument();
    expect(screen.queryByText("White to play")).not.toBeInTheDocument();
});

test("a moderator with the endless puzzles power sees the gavel, a plain player does not", async () => {
    const { unmount } = await showPuzzle();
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

    const transform = jest.spyOn(endlessBoard, "transformedBoard");
    await openByNumber(42);
    expect(mockGet).toHaveBeenCalledWith("endless_puzzles/moderate/puzzles/42");
    expect(within(panel()).getByText("Rating").nextElementSibling).toHaveTextContent(/^1877 ± 80$/);
    expect(transform).toHaveBeenCalledWith(
        expect.objectContaining({ id: 42, rating: 1876.75, deviation: 80.375 }),
        expect.any(TransformSettings),
    );
    emit("puzzle-correct-answer");

    await screen.findByText("Correct!");
    expect(document.querySelector(".EndlessPuzzleResult")).not.toBeInTheDocument();
    expect(statsRow().querySelector(".rating")).toHaveTextContent(/^1500$/);
    expect(mockFinishAttempt).not.toHaveBeenCalled();
    expect(mockPost).not.toHaveBeenCalled();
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

    await screen.findByText("Give it a try");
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
        ...RATED_MISS,
        outcome: how === "puzzle-wrong-answer" ? "failed" : "solved",
    });
    await showPuzzle();
    emit(how);
    await screen.findByText(how === "puzzle-wrong-answer" ? "\u221250" : "Rate puzzle");
}

function aiMessages(): string[] {
    return [...mockAiSend.mock.calls, ...mockAiSendPromise.mock.calls]
        .map((call) => call[0] as string)
        .filter((command) => command.startsWith("ai-analyze"));
}

test("an anonymous visitor can neither rate, report nor explore the answer", async () => {
    data.set("user", ANONYMOUS_USER);
    mockFetchNext.mockResolvedValue({ ...SIGNED_IN_NEXT, attempt_id: null });
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    await showPuzzle();

    emit("puzzle-correct-answer");

    await screen.findByText("You can keep playing, or step through the moves to see the solution.");
    expect(screen.queryByText("Rate puzzle")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Report" })).not.toBeInTheDocument();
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
    const resolveFinish = deferFinish();
    await showPuzzle();
    expect(screen.queryByRole("button", { name: "Explore answer" })).not.toBeInTheDocument();

    emit("puzzle-correct-answer");
    expect(screen.getByText("Sending your first answer...")).toBeInTheDocument();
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
        await showPuzzle();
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

    test("the board zooms out for a blue move outside the area shown, and stays zoomed out", async () => {
        await exploreZoomed();
        analysis(5, 3);
        expect(lastGoban().setBounds).toHaveBeenCalledWith({
            top: 0,
            left: 0,
            bottom: 8,
            right: 8,
        });

        analysis(2, 2);
        expect(lastGoban().setBounds).toHaveBeenCalledTimes(1);
    });

    test("the zoom does not change until the AI's search is final", async () => {
        await exploreZoomed();
        analysis(8, 8, true);
        expect(lastGoban().setBounds).not.toHaveBeenCalled();

        analysis(8, 8);
        expect(lastGoban().setBounds).toHaveBeenCalledTimes(1);
    });

    test("leaving explore keeps the board zoomed in when the AI did not zoom out", async () => {
        await exploreZoomed();
        analysis(4, 3);
        const boards = mockConfigs.length;
        fireEvent.click(screen.getByRole("button", { name: "Stop exploring" }));
        expect(mockConfigs).toHaveLength(boards + 1);
        expect((mockConfigs[boards] as GobanRendererConfig).bounds).toEqual(BOUNDS);
    });

    test("leaving explore after the AI zoomed out keeps all of the board shown", async () => {
        await exploreZoomed();
        analysis(8, 8);
        const boards = mockConfigs.length;
        fireEvent.click(screen.getByRole("button", { name: "Stop exploring" }));
        expect(mockConfigs).toHaveLength(boards + 1);
        expect((mockConfigs[boards] as GobanRendererConfig).bounds).toBeUndefined();
    });

    test("trying again while exploring zooms back in", async () => {
        await exploreZoomed();
        analysis(8, 8);
        const boards = mockConfigs.length;
        fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        expect((mockConfigs[boards] as GobanRendererConfig).bounds).toEqual(BOUNDS);
    });

    test("trying again after leaving explore zooms back in", async () => {
        await exploreZoomed();
        analysis(8, 8);
        fireEvent.click(screen.getByRole("button", { name: "Stop exploring" }));
        const boards = mockConfigs.length;
        fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        expect(mockConfigs).toHaveLength(boards + 1);
        expect((mockConfigs[boards] as GobanRendererConfig).bounds).toEqual(BOUNDS);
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
    expect(lastGoban().setMode).toHaveBeenLastCalledWith("puzzle");
    expect(screen.getByText("Incorrect")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
    const second = mockAiSend.mock.calls[mockAiSend.mock.calls.length - 1][1].channel_id;
    fireEvent.click(enabledNextButtons()[0]);

    await waitFor(() =>
        expect(unsubscribed()).toEqual([
            ["ai-analyze-unsubscribe", { channel_id: first }],
            ["ai-analyze-unsubscribe", { channel_id: second }],
        ]),
    );
    expect(mockFetchNext).toHaveBeenCalledTimes(2);
});

test("if Next fails while exploring, exploring goes on", async () => {
    await answer("puzzle-wrong-answer");
    fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
    mockFetchNext.mockRejectedValue(new Error("down"));

    fireEvent.click(enabledNextButtons()[0]);

    await waitFor(() => expect(errorAlerter).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button", { name: "Stop exploring" })).toBeInTheDocument();
    expect(aiMessages()).not.toContain("ai-analyze-unsubscribe");
    expect(enabledNextButtons()).not.toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Stop exploring" }));
    expect(lastGoban().setMode).toHaveBeenLastCalledWith("puzzle");
});

test("the address gets the code of a rated puzzle, with no new history entry", async () => {
    data.set("user", { ...TEST_USER, is_moderator: true });
    await showPuzzle();

    await expectLocation("REPLACE /puzzles/endless/aBcD2345");
    expect(mockFetchNext).toHaveBeenCalledTimes(1);
    expect(mockFetchPuzzle).not.toHaveBeenCalled();
});

test("Next adds a history entry, and the browser's Back opens the puzzle before it", async () => {
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    await showPuzzle();
    emit("puzzle-correct-answer");
    mockFetchNext.mockResolvedValue(OTHER_NEXT);
    await waitFor(() => expect(enabledNextButtons()).not.toHaveLength(0));

    fireEvent.click(enabledNextButtons()[0]);
    await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent("PUSH /puzzles/endless/eFgH6789"),
    );

    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "played" });
    const boardsBefore = mockConfigs.length;
    fireEvent.click(screen.getByRole("button", { name: "Browser back" }));
    await expectLocation("POP /puzzles/endless/aBcD2345");
    await waitFor(() => expect(mockFetchPuzzle).toHaveBeenCalledWith("aBcD2345"));
    await waitFor(() => expect(mockConfigs.length).toBeGreaterThan(boardsBefore));
    await expectLocation("POP /puzzles/endless/aBcD2345");
});

test("Forward before the puzzle of Back loads keeps the puzzle shown", async () => {
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    await showPuzzle();
    emit("puzzle-correct-answer");
    mockFetchNext.mockResolvedValue(OTHER_NEXT);
    await waitFor(() => expect(enabledNextButtons()).not.toHaveLength(0));
    fireEvent.click(enabledNextButtons()[0]);
    await expectLocation("PUSH /puzzles/endless/eFgH6789");
    emit("puzzle-correct-answer");
    await waitFor(() => expect(enabledNextButtons()).not.toHaveLength(0));
    let resolveBack: (value: NextResponse) => void = () => undefined;
    mockFetchPuzzle.mockReturnValue(new Promise((resolve) => (resolveBack = resolve)));
    const boardsBefore = mockConfigs.length;

    fireEvent.click(screen.getByRole("button", { name: "Browser back" }));
    await waitFor(() => expect(mockFetchPuzzle).toHaveBeenCalledWith("aBcD2345"));
    fireEvent.click(screen.getByRole("button", { name: "Browser forward" }));
    await expectLocation("POP /puzzles/endless/eFgH6789");
    await act(async () => {
        resolveBack({ ...SIGNED_IN_NEXT, casual: "played" });
    });

    await expectLocation("POP /puzzles/endless/eFgH6789");
    expect(mockConfigs.length).toBe(boardsBefore);
    expect(enabledNextButtons()).not.toHaveLength(0);
});

test("a puzzle opened from the panel puts its id in the address", async () => {
    serveModeration();
    await openModPanel();

    await openByNumber(42);

    await expectLocation("PUSH /puzzles/endless/42");
    expect(mockFetchPuzzle).not.toHaveBeenCalled();
});

test("the code in the address opens that puzzle and stays, and Next goes back to normal play", async () => {
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "link" });
    await showPuzzle("/puzzles/endless/aBcD2345");

    expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
    expect(mockFetchPuzzle).toHaveBeenCalledWith("aBcD2345");
    expect(mockFetchNext).not.toHaveBeenCalled();
    await expectLocation("POP /puzzles/endless/aBcD2345");

    mockFetchNext.mockResolvedValue(OTHER_NEXT);
    // A casual attempt can be left before it is answered.
    fireEvent.click(enabledNextButtons()[0]);

    await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent("/puzzles/endless/eFgH6789"),
    );
    expect(mockFetchNext).toHaveBeenCalledTimes(1);
    expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
});

test("the result of a puzzle left for Next does not finish the next attempt", async () => {
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "link" });
    await showPuzzle("/puzzles/endless/aBcD2345");
    let resolveNext: (value: NextResponse) => void = () => undefined;
    mockFetchNext.mockReturnValue(new Promise((resolve) => (resolveNext = resolve)));
    const resolveFinish = deferFinish();

    fireEvent.click(enabledNextButtons()[0]);
    emit("puzzle-wrong-answer");
    await act(async () => {
        resolveNext(OTHER_NEXT);
    });
    await expectLocation(/eFgH6789/);
    await act(async () => {
        resolveFinish({ outcome: "failed" });
    });

    expect(screen.getByRole("button", { name: "Hint (counts as not solved)" })).toBeInTheDocument();
    expect(enabledNextButtons()).toHaveLength(0);

    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    emit("puzzle-correct-answer");
    await waitFor(() => expect(mockFinishAttempt).toHaveBeenCalledTimes(2));
    expect(mockFinishAttempt).toHaveBeenLastCalledWith(expect.objectContaining({ attemptId: 6 }));
});

test("a puzzle solved before says when, offers Explore answer at once, and can be solved again", async () => {
    mockFetchPuzzle.mockResolvedValue({
        ...SIGNED_IN_NEXT,
        casual: "played",
        solved_at: "2026-03-04T05:06:00+00:00",
    });
    mockFinishAttempt.mockResolvedValue({ outcome: "solved", casual: true });
    await showPuzzle("/puzzles/endless/aBcD2345");

    expect(
        screen.getByText(
            `You solved this puzzle on ${moment("2026-03-04T05:06:00+00:00").format("LL")}.`,
        ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Explore answer" })).toBeInTheDocument();
    expect(enabledNextButtons()).not.toHaveLength(0);
    expect(document.querySelector(".actions .btn.primary")).toHaveTextContent("Next");
    expect(boardDiv()).not.toHaveClass("locked");

    emit("puzzle-correct-answer");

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
    await showPuzzle("/puzzles/endless/aBcD2345");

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
    await showPuzzle("/puzzles/endless/aBcD2345");

    expect(screen.queryByText(/You solved this puzzle on/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Explore answer" })).not.toBeInTheDocument();
    expect(document.querySelector(".actions .btn.primary")).toBeNull();
});

test("a casual result says why it is not rated and shows no rating change", async () => {
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "played" });
    mockFinishAttempt.mockResolvedValue({ outcome: "failed", wrong_line: "aa", casual: true });
    await showPuzzle("/puzzles/endless/aBcD2345");

    emit("puzzle-wrong-answer");

    await screen.findByText("Not rated: played before");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(statusText()).toBe("Keep going!Not rated: played before");
    emit("puzzle-correct-answer");
    expect(statusText()).toBe("You solved it in practice.Not rated: played before");
    expect(statsRow().querySelector(".rating")).toHaveTextContent(/^1500$/);
    expect(deltas()).toEqual([]);
    expect(mockFinishAttempt).toHaveBeenCalledWith(
        expect.objectContaining({ attemptId: 5, casual: true }),
    );
});

test("an anonymous visitor's link open does not count toward the taster", async () => {
    data.set("user", ANONYMOUS_USER);
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, attempt_id: null, casual: "link" });
    mockFinishAttempt.mockImplementation(realFinishAttempt);
    await showPuzzle("/puzzles/endless/aBcD2345");

    emit("puzzle-correct-answer");

    expect(await screen.findByText("Not rated: opened from a link")).toBeInTheDocument();
    expect(getTasterDone()).toBe(0);
    expect(mockPost).not.toHaveBeenCalled();
});

test("the address of a puzzle that does not exist says so and offers Next", async () => {
    mockFetchPuzzle.mockRejectedValue({ error_code: "not_found", error: "Puzzle not found" });
    renderPage("/puzzles/endless/12345");

    expect(await screen.findByText("This puzzle does not exist.")).toBeInTheDocument();
    expect(mockFetchPuzzle).toHaveBeenCalledWith("12345");
    expect(errorAlerter).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    await screen.findByText("Capture the stones");
    await expectLocation("REPLACE /puzzles/endless/aBcD2345");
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
    await showPuzzle("/puzzles/endless/9");

    await expectLocation("POP /puzzles/endless/9");
    fireEvent.click(screen.getByRole("button", { name: "Moderator" }));
    await screen.findByText("Puzzle #9");
    await openByNumber(30);
    await expectLocation("PUSH /puzzles/endless/30");

    fireEvent.click(within(panel()).getByRole("button", { name: "Back" }));

    await screen.findByText("Puzzle #9");
    await expectLocation("PUSH /puzzles/endless/9");
    expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
    expect(mockFetchPuzzle).toHaveBeenCalledWith("9");
});

test("a moderator's code address stays, and the puzzle loads once", async () => {
    data.set("user", { ...TEST_USER, is_moderator: true });
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "link" });
    await showPuzzle("/puzzles/endless/aBcD2345");
    await act(async () => undefined);

    await expectLocation("POP /puzzles/endless/aBcD2345");
    expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
    expect(mockGobans).toHaveLength(1);
});

const reportContext = {
    attempt_id: 5,
    revision: 1,
    transform: { transpose: false, flip_x: false, flip_y: false, swap_colors: false },
};

function openPuzzleReport() {
    fireEvent.click(screen.getByRole("button", { name: "Report" }));
}

async function submitPuzzleReport(context?: EndlessPuzzleReportContext) {
    const note = "Please check this position.";
    mockPost.mockResolvedValueOnce({});
    fireEvent.change(screen.getByRole("textbox"), { target: { value: note } });
    const button = screen.getByRole("button", { name: "Report Puzzle" });
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(button).not.toBeInTheDocument());
    const [url, payload] = mockPost.mock.calls[mockPost.mock.calls.length - 1];
    expect(url).toBe("moderation/incident");
    expect(JSON.parse(JSON.stringify(payload))).toStrictEqual({
        reported_endless_puzzle_code: SIGNED_IN_NEXT.code,
        report_type: "endless_puzzle",
        note,
        ...(context && { endless_puzzle_context: context }),
    });
}

test("Report sends the puzzle code for a puzzle opened by id even with a detached path", async () => {
    data.set("user", { ...TEST_USER, is_moderator: true });
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "link" });
    await showPuzzle("/puzzles/endless/9");

    openPuzzleReport();
    await submitPuzzleReport(reportContext);
});

test("Report does not treat missing root and current nodes as the starting position", async () => {
    await showPuzzle();
    const { engine } = lastGoban();
    Reflect.deleteProperty(engine, "move_tree");
    Reflect.deleteProperty(engine, "cur_move");
    // Render the page without the nodes. The "update" event would also clear the hint marks.
    act(() => data.set("user", { ...TEST_USER }));
    expect(screen.queryByRole("button", { name: "Reset" })).not.toBeInTheDocument();
    openPuzzleReport();
    await submitPuzzleReport(reportContext);
});

test("Report at the root of a shared link uses the viewer's attempt, revision and code", async () => {
    mockRealGoban = true;
    mockFetchPuzzle.mockResolvedValue({
        ...SIGNED_IN_NEXT,
        casual: "link",
        attempt_id: 27,
        puzzle: { ...SIGNED_IN_NEXT.puzzle, revision: 4 },
    });
    await showPuzzle("/puzzles/endless/sHaReD23");
    openPuzzleReport();
    mockFetchNext.mockResolvedValue(OTHER_NEXT);
    fireEvent.click(enabledNextButtons()[0]);
    await expectLocation("PUSH /puzzles/endless/eFgH6789");
    await submitPuzzleReport({ ...reportContext, attempt_id: 27, revision: 4, viewed_moves: [] });
});

test("Report omits context when a transform flag is unavailable", async () => {
    const settings = new TransformSettings();
    Reflect.set(settings, "transform_color", undefined);
    jest.spyOn(puzzleTransform, "randomTransformFlags").mockReturnValue(settings);
    await showPuzzle();
    openPuzzleReport();
    await submitPuzzleReport();
});

test.each([
    [0, 1],
    [5, 1.5],
])("Report omits invalid attempt %i or revision %f", async (attempt_id, revision) => {
    mockFetchNext.mockResolvedValue({
        ...SIGNED_IN_NEXT,
        attempt_id,
        puzzle: { ...SIGNED_IN_NEXT.puzzle, revision },
    });
    await showPuzzle();
    openPuzzleReport();
    await submitPuzzleReport();
});

/** A taster puzzle as a signed-out visitor gets it: no attempt, no code and no id. */
const TASTER_NEXT = {
    ...SIGNED_IN_NEXT,
    attempt_id: null,
    code: null,
    puzzle: { ...SIGNED_IN_NEXT.puzzle, id: undefined },
} satisfies NextResponse;

test("a taster puzzle stays at the address of the page", async () => {
    data.set("user", ANONYMOUS_USER);
    mockFetchNext.mockResolvedValue(TASTER_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    await showPuzzle();
    emit("puzzle-correct-answer");
    await waitFor(() => expect(enabledNextButtons()).not.toHaveLength(0));

    fireEvent.click(enabledNextButtons()[0]);

    await waitFor(() => expect(mockGobans).toHaveLength(2));
    await expectLocation("POP /puzzles/endless");
    expect(screen.getByTestId("location")).not.toHaveTextContent("/puzzles/endless/");
    expect(mockFetchNext).toHaveBeenCalledTimes(2);
});

test("Next from a code link to a taster puzzle goes to the address of the page, and loads once", async () => {
    data.set("user", ANONYMOUS_USER);
    mockFetchPuzzle.mockResolvedValue({ ...TASTER_NEXT, code: "aBcD2345", casual: "link" });
    mockFetchNext.mockResolvedValue(TASTER_NEXT);
    await showPuzzle("/puzzles/endless/aBcD2345");

    fireEvent.click(enabledNextButtons()[0]);

    await waitFor(() =>
        expect(screen.getByTestId("location")).toHaveTextContent(/^PUSH \/puzzles\/endless$/),
    );
    await act(async () => undefined);
    expect(mockFetchNext).toHaveBeenCalledTimes(1);
    expect(mockGobans).toHaveLength(2);
});

test("at the end of the taster, a signed-out visitor is asked to sign in or register", async () => {
    data.set("user", ANONYMOUS_USER);
    mockFetchNext.mockResolvedValue({ puzzle: null, sign_in_required: true });
    renderPage();

    expect(
        await screen.findByText(
            "Sign in or create an account to get more puzzles at your strength.",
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
    data.set("user", ANONYMOUS_USER);
    mockFetchPuzzle.mockResolvedValue({ ...TASTER_NEXT, code: "aBcD2345", casual: "link" });
    mockFetchNext.mockResolvedValue({ puzzle: null, sign_in_required: true });
    await showPuzzle("/puzzles/endless/aBcD2345");

    fireEvent.click(enabledNextButtons()[0]);

    expect(
        await screen.findByText(
            "Sign in or create an account to get more puzzles at your strength.",
        ),
    ).toBeInTheDocument();
    await expectLocation(/^REPLACE \/puzzles\/endless$/);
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
    rating_before: SIGNED_IN_NEXT.rating,
    rating_after: 1511.6,
    deviation_after: 59.625,
    puzzle_rating: SIGNED_IN_NEXT.puzzle.rating,
    points: { base: 15, run_bonus: 6, daily_bonus: 0, total: 21 },
    stats: { points: 1305, run: 5, best_run: 12, daily_solves: 3 },
} satisfies ResultResponse;

test("the stats row shows the points, the run and the rating", async () => {
    mockFetchNext.mockResolvedValue(STATS_NEXT);
    await showPuzzle();

    expect(statsRow()).toHaveAttribute("aria-expanded", "false");
    expect(within(statsRow()).getByTitle("Points")).toHaveTextContent(/^1,284/);
    expect(statsRow()).not.toHaveTextContent(/points/i);
    expect(streak()).toHaveTextContent("4");
    expect(statsRow().querySelector(".rating")).toHaveTextContent(/^1500$/);
    expect(deltas()).toEqual([]);
});

test("the difficulty is in the settings", async () => {
    mockFetchNext.mockResolvedValue(STATS_NEXT);
    await showPuzzle();

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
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
    const { unmount } = await showPuzzle();

    fireEvent.click(statsRow());

    expect(statsRow()).toHaveAttribute("aria-expanded", "true");
    expect(preferences.get("endless-puzzles.stats-expanded")).toBe(true);
    const row = within(statsRow());
    expect(row.getByText("Points")).toBeInTheDocument();
    expect(row.getByText("1,284")).toBeInTheDocument();
    expect(row.getByText("1500 ± 100")).toBeInTheDocument();
    expect(row.getByText("Streak")).toBeInTheDocument();
    expect(streak()).toHaveTextContent("4");
    expect(statsRow()).not.toHaveTextContent(/in a row|Daily bonus/);
    unmount();

    await showPuzzle();
    expect(statsRow()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(statsRow());
    expect(preferences.get("endless-puzzles.stats-expanded")).toBe(false);
});

test("a signed-out visitor sees no rating, only the prompt to sign in to earn points", async () => {
    preferences.set("endless-puzzles.stats-expanded", true);
    data.set("user", ANONYMOUS_USER);
    mockFetchNext.mockResolvedValue(TASTER_NEXT);
    await showPuzzle();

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
    await showPuzzle();

    emit("puzzle-correct-answer");

    await waitFor(() => expect(deltas()).toEqual(["+21", "+12"]));
    const row = within(statsRow());
    expect(row.getByText("1,305")).toBeInTheDocument();
    expect(row.getByText("1512 ± 60")).toBeInTheDocument();
    expect(streak()).toHaveTextContent("5");

    mockFetchNext.mockResolvedValue({
        ...SIGNED_IN_NEXT,
        rating: RATED_SOLVE.rating_after,
        deviation: RATED_SOLVE.deviation_after,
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
    await showPuzzle();

    emit("puzzle-correct-answer");

    await waitFor(() => expect(deltas()).toEqual(["+21", "+12"]));
    expect(streak()).toHaveTextContent("4");
    await waitFor(() => expect(streak()).toHaveTextContent("5"), { timeout: 3000 });
});

test("a rated miss shows only the rating change, and the run goes away", async () => {
    setReducedMotion(true);
    mockFetchNext.mockResolvedValue(STATS_NEXT);
    mockFinishAttempt.mockResolvedValue({
        ...RATED_MISS,
        rating_after: 1488.4,
        points: { base: 0, run_bonus: 0, daily_bonus: 0, total: 0 },
        stats: { ...STATS, run: 0 },
    });
    await showPuzzle();

    emit("puzzle-wrong-answer");

    await waitFor(() => expect(deltas()).toEqual(["\u221212"]));
    expect(within(statsRow()).getByText("1,284")).toBeInTheDocument();
    expect(streak()).toBeNull();
});

test("a link to the player's open attempt keeps it rated", async () => {
    setReducedMotion(true);
    mockFetchPuzzle.mockResolvedValue(STATS_NEXT);
    mockFinishAttempt.mockResolvedValue(RATED_SOLVE);
    await showPuzzle("/puzzles/endless/aBcD2345");

    emit("puzzle-correct-answer");

    await waitFor(() => expect(deltas()).toEqual(["+21", "+12"]));
    expect(mockFinishAttempt).toHaveBeenCalledWith(
        expect.objectContaining({ attemptId: 5, casual: false, puzzle: STATS_NEXT.puzzle }),
    );
});

test("a casual result changes nothing in the stats row", async () => {
    mockFetchPuzzle.mockResolvedValue({ ...STATS_NEXT, casual: "link" });
    mockFinishAttempt.mockResolvedValue({ outcome: "solved", casual: true });
    await showPuzzle("/puzzles/endless/aBcD2345");

    emit("puzzle-correct-answer");

    expect(await screen.findByText("Not rated: opened from a link")).toBeInTheDocument();
    expect(statsRow().querySelector(".rating")).toHaveTextContent(/^1500$/);
    expect(deltas()).toEqual([]);
    expect(within(statsRow()).getByText("1,284")).toBeInTheDocument();
});

test("a signed-out visitor's rated result shows no rating change and posts nothing", async () => {
    setReducedMotion(true);
    data.set("user", ANONYMOUS_USER);
    mockFetchNext.mockResolvedValue({ ...SIGNED_IN_NEXT, attempt_id: null, code: null });
    mockFinishAttempt.mockImplementation(realFinishAttempt);
    await showPuzzle();

    emit("puzzle-correct-answer");

    await waitFor(() => expect(getTasterDone()).toBe(1));
    expect(statsRow()).toBeNull();
    expect(screen.queryByText(/Sending your first answer/)).not.toBeInTheDocument();
    expect(screen.queryByText(/1500/)).not.toBeInTheDocument();
    expect(screen.getByText("Sign in to earn points")).toBeInTheDocument();
    expect(mockPost).not.toHaveBeenCalled();
});

describe("the solving time", () => {
    const START = new Date("2026-12-18T12:00:00Z").getTime();
    let now: jest.SpyInstance;

    beforeEach(() => {
        now = jest.spyOn(Date, "now").mockReturnValue(START);
    });

    /** Shows `next`, answers after `wait` ms, and returns the time sent with the result. */
    async function timeSent(next: NextResponse, wait: number): Promise<number | undefined> {
        mockFetchNext.mockResolvedValue(next);
        mockFinishAttempt.mockResolvedValue(RATED_MISS);
        await showPuzzle();
        now.mockReturnValue(START + wait);
        emit("puzzle-wrong-answer");
        await screen.findByRole("button", { name: "Explore answer" });
        return mockFinishAttempt.mock.calls[0][0].elapsedMs;
    }

    test.each([
        { what: "a new attempt", elapsed_ms: 3, sent: 4503 },
        { what: "a resumed attempt", elapsed_ms: 90_000, sent: 94_500 },
    ])("$what adds the time on the page to the time served", async ({ elapsed_ms, sent }) => {
        expect(await timeSent({ ...SIGNED_IN_NEXT, elapsed_ms }, 4500)).toBe(sent);
    });

    test("the clock moved back does not give a time below the one served", async () => {
        expect(await timeSent({ ...SIGNED_IN_NEXT, elapsed_ms: 70 }, -60_000)).toBe(70);
    });

    test.each<[string, NextResponse]>([
        ["an older server", SIGNED_IN_NEXT],
        ["a casual attempt", { ...SIGNED_IN_NEXT, casual: "link", elapsed_ms: 70 }],
    ])("%s sends no time", async (_what, next) => {
        expect(await timeSent(next, 4500)).toBeUndefined();
    });

    test("a hidden tab, a reset and a flip do not stop the clock, and Send again sends the same", async () => {
        data.set("user", { ...TEST_USER, is_moderator: true });
        mockFetchNext.mockResolvedValue({ ...SIGNED_IN_NEXT, elapsed_ms: 10 });
        mockFinishAttempt
            .mockRejectedValueOnce(new Error("down"))
            .mockResolvedValueOnce(RATED_MISS);
        await showPuzzle();
        const hidden = jest.spyOn(document, "hidden", "get").mockReturnValue(true);
        fireEvent(document, new Event("visibilitychange"));
        now.mockReturnValue(START + 60_000);
        hidden.mockReturnValue(false);
        fireEvent(document, new Event("visibilitychange"));
        act(() => {
            fireEvent.keyDown(document.body, { keyCode: 27 });
        });
        fireEvent.click(screen.getByRole("switch", { name: "Debug" }));
        fireEvent.click(screen.getByRole("switch", { name: "Flip horizontally" }));
        now.mockReturnValue(START + 61_000);

        fireEvent.click(screen.getByText("Hint (counts as not solved)"));
        const resend = await screen.findByRole("button", { name: "Send again" });
        const sent = { ...mockFinishAttempt.mock.calls[0][0] };
        expect(sent).toMatchObject({ elapsedMs: 61_010, hintUsed: true });

        now.mockReturnValue(START + 500_000);
        fireEvent.click(screen.getByRole("switch", { name: "Flip horizontally" }));
        lastGoban().engine.cur_move.getMoveStringToThisPoint = () => "aabb";
        fireEvent.click(resend);

        await waitFor(() => expect(mockFinishAttempt).toHaveBeenCalledTimes(2));
        expect(mockFinishAttempt.mock.calls[1][0]).toEqual(sent);
    });
});

/** A miss on a server that pays the bonuses. */
const MISS_WITH_POINTS = {
    ...RATED_MISS,
    points: {
        base: 0,
        run_bonus: 0,
        speed_bonus: 0,
        best_run_bonus: 0,
        calibration_bonus: 0,
        daily_bonus: 0,
        total: 0,
    },
    stats: { ...STATS, run: 0 },
} satisfies ResultResponse;

/** A miss on a puzzle whose rating is not settled yet, which pays the calibration bonus. */
const CALIBRATION_MISS = {
    ...MISS_WITH_POINTS,
    points: { ...MISS_WITH_POINTS.points, calibration_bonus: 20, total: 20 },
    stats: { ...MISS_WITH_POINTS.stats, points: 1304 },
} satisfies ResultResponse;

const RETRY_REPLY = {
    points: { retry_bonus: 10, total: 10 },
    stats: { ...STATS, run: 0, points: 1294 },
};

function bonuses(): string[] {
    return Array.from(document.querySelectorAll(".EndlessPuzzleBonuses li")).map(
        (item) => item.textContent ?? "",
    );
}

/** Holds back the replies of `mock`; the returned functions give each reply, in order. */
function deferReplies(mock: jest.Mock): Array<(value: unknown) => void> {
    const replies: Array<(value: unknown) => void> = [];
    mock.mockImplementation(() => new Promise((resolve) => replies.push(resolve)));
    return replies;
}

describe("a retry after a miss", () => {
    beforeEach(() => {
        setReducedMotion(true);
        mockFetchNext.mockResolvedValue(STATS_NEXT);
        mockFinishAttempt.mockResolvedValue(MISS_WITH_POINTS);
        mockPostRetry.mockResolvedValue(RETRY_REPLY);
    });

    async function miss() {
        await showPuzzle();
        emit("puzzle-wrong-answer");
        await screen.findByRole("button", { name: "Explore answer" });
    }

    /** Solves the puzzle on the board, with the line `moves`. */
    async function solve(moves = "aabbcc") {
        lastGoban().engine.cur_move.getMoveStringToThisPoint = () => moves;
        emit("puzzle-correct-answer");
        await act(async () => undefined);
    }

    test("pays once, in the points only, and the result stays a miss", async () => {
        await miss();
        await solve();

        expect(mockPostRetry).toHaveBeenCalledTimes(1);
        expect(mockPostRetry).toHaveBeenCalledWith(
            expect.objectContaining({ attemptId: 5, moves: "aabbcc" }),
        );
        expect(deltas()).toEqual(["+10", "\u221250"]);
        expect(bonuses()).toEqual(["Retry +10"]);
        expect(within(statsRow()).getByTitle("Points")).toHaveTextContent(/^1,294/);
        expect(streak()).toBeNull();
        expectPracticeSolve();

        fireEvent.click(screen.getByRole("button", { name: "Hint" }));
        await solve();
        expect(mockPostRetry).toHaveBeenCalledTimes(1);
    });

    test("adds to the calibration points of the miss", async () => {
        mockFinishAttempt.mockResolvedValue(CALIBRATION_MISS);
        mockPostRetry.mockResolvedValue({
            ...RETRY_REPLY,
            stats: { ...CALIBRATION_MISS.stats, points: 1314 },
        });
        await miss();

        expect(bonuses()).toEqual(["Calibration +20"]);
        expect(deltas()).toEqual(["+20", "\u221250"]);
        expect(within(statsRow()).getByTitle("Points")).toHaveTextContent(/^1,304/);
        expect(streak()).toBeNull();

        await solve();

        expect(mockPostRetry).toHaveBeenCalledTimes(1);
        expect(bonuses()).toEqual(["Calibration +20", "Retry +10"]);
        expect(deltas()).toEqual(["+30", "\u221250"]);
        expect(within(statsRow()).getByTitle("Points")).toHaveTextContent(/^1,314/);
        expect(statsRow().querySelector(".rating")).toHaveTextContent(/1450$/);
        expect(streak()).toBeNull();
        expectPracticeSolve();
    });

    test("is not sent after a hint, which can still earn the calibration points", async () => {
        mockFinishAttempt.mockResolvedValue(CALIBRATION_MISS);
        await showPuzzle();
        fireEvent.click(screen.getByText("Hint (counts as not solved)"));
        await screen.findByText("Give it a try");
        await solve();

        expect(mockFinishAttempt).toHaveBeenCalledWith(
            expect.objectContaining({ solved: false, hintUsed: true }),
        );
        expect(mockPostRetry).not.toHaveBeenCalled();
        expect(bonuses()).toEqual(["Calibration +20"]);
        expect(deltas()).toEqual(["+20", "\u221250"]);
        expect(within(statsRow()).getByTitle("Points")).toHaveTextContent(/^1,304/);
        expect(streak()).toBeNull();
    });

    test("waits for the result, with the line and the transform of the solve", async () => {
        data.set("user", { ...TEST_USER, is_moderator: true });
        const resolveFinish = deferFinish();
        await showPuzzle();
        emit("puzzle-wrong-answer");
        await solve();
        fireEvent.click(screen.getByRole("switch", { name: "Debug" }));
        fireEvent.click(screen.getByRole("switch", { name: "Flip horizontally" }));
        await solve("ddee");
        expect(mockPostRetry).not.toHaveBeenCalled();

        await act(async () => resolveFinish(MISS_WITH_POINTS));

        expect(mockPostRetry).toHaveBeenCalledTimes(1);
        expect(mockPostRetry).toHaveBeenCalledWith({
            attemptId: 5,
            puzzle: STATS_NEXT.puzzle,
            moves: "aabbcc",
            transform: new TransformSettings(false, false, false, false),
        });
        expect(deltas()).toEqual(["+10", "\u221250"]);
    });

    test("is sent after Send again records the miss", async () => {
        mockFinishAttempt
            .mockRejectedValueOnce(new Error("down"))
            .mockResolvedValueOnce(MISS_WITH_POINTS);
        await showPuzzle();
        emit("puzzle-wrong-answer");
        const resend = await screen.findByRole("button", { name: "Send again" });
        await solve();
        expect(mockPostRetry).not.toHaveBeenCalled();

        fireEvent.click(resend);

        await waitFor(() => expect(bonuses()).toEqual(["Retry +10"]));
        expect(mockFinishAttempt.mock.calls[1][0]).toMatchObject({ moves: "aa", solved: false });
        expect(mockPostRetry).toHaveBeenCalledTimes(1);
    });

    test("is not sent when the server already had a result it does not tell", async () => {
        mockFinishAttempt.mockRejectedValue({ error_code: "already_finished" });
        await showPuzzle();
        emit("puzzle-wrong-answer");
        await screen.findByText(/Result details are unavailable/);
        await solve();

        expect(mockPostRetry).not.toHaveBeenCalled();
    });

    test.each<[string, () => void]>([
        ["a hint", () => fireEvent.click(screen.getByRole("button", { name: "Hint" }))],
        [
            "Explore answer",
            () => {
                fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
                fireEvent.click(screen.getByRole("button", { name: "Stop exploring" }));
            },
        ],
        [
            "the move tree",
            () => {
                const tree = () => within(panel()).getByRole("switch");
                fireEvent.click(screen.getByRole("button", { name: "Moderator" }));
                fireEvent.click(tree());
                fireEvent.click(tree());
            },
        ],
    ])("is not sent once %s was shown", async (_what, help) => {
        data.set("user", { ...TEST_USER, is_moderator: true });
        serveModeration();
        await miss();
        help();
        await solve();
        expect(mockPostRetry).not.toHaveBeenCalled();
    });

    test("is dropped when a hint is shown while it waits for the result", async () => {
        const resolveFinish = deferFinish();
        await showPuzzle();
        emit("puzzle-wrong-answer");
        await solve();
        fireEvent.click(screen.getByRole("button", { name: "Hint" }));
        await act(async () => resolveFinish(MISS_WITH_POINTS));

        expect(deltas()).toEqual(["\u221250"]);
        expect(mockPostRetry).not.toHaveBeenCalled();
    });

    test.each<[string, NextResponse, ResultResponse]>([
        [
            "a casual attempt",
            { ...STATS_NEXT, casual: "played" },
            { outcome: "failed", casual: true },
        ],
        ["a signed-out visitor", { ...SIGNED_IN_NEXT, attempt_id: null }, { outcome: "failed" }],
        ["a result the server graded as solved", STATS_NEXT, RATED_SOLVE],
    ])("is not sent for %s", async (_what, next, response) => {
        mockFetchNext.mockResolvedValue(next);
        mockFinishAttempt.mockResolvedValue(response);
        await showPuzzle();
        emit("puzzle-wrong-answer");
        await solve();

        expect(screen.getByText("Correct!")).toBeInTheDocument();
        expect(mockPostRetry).not.toHaveBeenCalled();
    });

    test("is not sent when the first answer is a hint or is correct", async () => {
        const { unmount } = await showPuzzle();
        fireEvent.click(screen.getByText("Hint (counts as not solved)"));
        await screen.findByText("Give it a try");
        await solve();
        unmount();

        mockFinishAttempt.mockResolvedValue(RATED_SOLVE);
        await showPuzzle();
        await solve();
        await solve();
        expect(mockPostRetry).not.toHaveBeenCalled();
    });

    test("is not sent in review mode or for a void attempt", async () => {
        serveModeration();
        await openModPanel();
        await openByNumber(42);
        emit("puzzle-wrong-answer");
        await solve();
        fireEvent.click(enabledNextButtons()[0]);
        await expectLocation(/aBcD2345/);

        const resolveFinish = deferFinish();
        emit("puzzle-wrong-answer");
        await solve();
        await act(async () => resolveFinish({ outcome: "void" }));
        expect(mockPostRetry).not.toHaveBeenCalled();
    });

    test.each([
        { error: { error_code: "not_missed" }, sends: 1 },
        { error: { error_code: "invalid_moves" }, sends: 2 },
        { error: new Error("down"), sends: 2 },
    ])(
        "that fails with $error shows nothing, and $sends in all are sent",
        async ({ error, sends }) => {
            mockPostRetry.mockRejectedValueOnce(error);
            await miss();
            await solve();

            expect(errorAlerter).not.toHaveBeenCalled();
            expect(bonuses()).toEqual([]);
            expect(enabledNextButtons()).not.toHaveLength(0);

            await solve();
            expect(mockPostRetry).toHaveBeenCalledTimes(sends);
        },
    );

    test("that pays 0 shows no bonus", async () => {
        mockPostRetry.mockResolvedValue({
            points: { retry_bonus: 0, total: 0 },
            stats: MISS_WITH_POINTS.stats,
        });
        await miss();
        await solve();

        expect(bonuses()).toEqual([]);
        expect(deltas()).toEqual(["\u221250"]);
    });

    test("whose reply comes on the next puzzle changes only the totals there", async () => {
        const replies = deferReplies(mockPostRetry);
        await miss();
        await solve();
        mockFetchNext.mockResolvedValue({ ...OTHER_NEXT, stats: MISS_WITH_POINTS.stats });
        fireEvent.click(enabledNextButtons()[0]);
        await expectLocation(/eFgH6789/);

        await act(async () => replies[0](RETRY_REPLY));

        expect(within(statsRow()).getByTitle("Points")).toHaveTextContent(/^1,294$/);
        expect(deltas()).toEqual([]);
        expect(bonuses()).toEqual([]);
        expect(screen.queryByText("Correct!")).not.toBeInTheDocument();
    });

    test("is still sent for a puzzle left with the browser's Back before its result came", async () => {
        mockFetchPuzzle.mockResolvedValue({ ...STATS_NEXT, casual: "link" });
        await showPuzzle("/puzzles/endless/aBcD2345");
        mockFetchNext.mockResolvedValue({ ...OTHER_NEXT, stats: STATS });
        fireEvent.click(enabledNextButtons()[0]);
        await expectLocation(/eFgH6789/);
        const resolveFinish = deferFinish();
        emit("puzzle-wrong-answer");
        await solve();
        fireEvent.click(screen.getByRole("button", { name: "Browser back" }));
        await waitFor(() => expect(mockFetchPuzzle).toHaveBeenCalledTimes(2));
        await screen.findByRole("button", { name: "Hint (counts as not solved)" });

        await act(async () => resolveFinish(MISS_WITH_POINTS));

        expect(mockPostRetry).toHaveBeenCalledTimes(1);
        expect(mockPostRetry).toHaveBeenCalledWith(expect.objectContaining({ attemptId: 6 }));
        expect(within(statsRow()).getByTitle("Points")).toHaveTextContent(/^1,294$/);
        expect(deltas()).toEqual([]);
        expect(streak()).toBeNull();
    });
});

describe("points for stars", () => {
    /** The reply to stars, with the totals `points`. */
    const starsReply = (stars_bonus: number, points: number) => ({
        stars: 4,
        points: { stars_bonus, total: stars_bonus },
        stats: { ...RATED_SOLVE.stats, points },
    });

    async function solveAndRate(...values: number[]) {
        setReducedMotion(true);
        mockFetchNext.mockResolvedValue(STATS_NEXT);
        mockFinishAttempt.mockResolvedValue(RATED_SOLVE);
        await showPuzzle();
        emit("puzzle-correct-answer");
        await screen.findByText("Rate puzzle");
        for (const value of values) {
            const rating = document.querySelector(
                ".rate-puzzle:not(.rate-puzzle-compact) .StarRating",
            )!;
            fireEvent.click(rating.querySelectorAll("i")[value - 1]);
        }
        await act(async () => undefined);
    }

    test("the first stars add to the points earned, and replies that cross count once", async () => {
        const replies = deferReplies(mockPostRating);
        await solveAndRate(4, 5);
        expect(bonuses()).toEqual(["Solution +15", "Streak +6"]);

        await act(async () => replies[1](starsReply(0, 1310)));
        expect(bonuses()).toEqual(["Solution +15", "Streak +6"]);
        await act(async () => replies[0](starsReply(5, 1310)));

        expect(bonuses()).toEqual(["Solution +15", "Streak +6", "Puzzle rated +5"]);
        expect(deltas()).toEqual(["+26", "+12"]);
        expect(within(statsRow()).getByTitle("Points")).toHaveTextContent(/^1,310/);
    });

    test("a casual reply changes nothing", async () => {
        mockPostRating.mockResolvedValue({ stars: 4 });
        await solveAndRate(4);

        expect(deltas()).toEqual(["+21", "+12"]);
        expect(errorAlerter).not.toHaveBeenCalled();
    });

    test("a late reply keeps the bonuses of the next puzzle and the newer totals", async () => {
        const replies = deferReplies(mockPostRating);
        await solveAndRate(4);
        mockFetchNext.mockResolvedValue({ ...OTHER_NEXT, stats: RATED_SOLVE.stats });
        fireEvent.click(enabledNextButtons()[0]);
        await expectLocation(/eFgH6789/);
        mockFinishAttempt.mockResolvedValue({
            ...RATED_SOLVE,
            stats: { ...RATED_SOLVE.stats, run: 6, points: 1331 },
        });
        emit("puzzle-correct-answer");
        await waitFor(() => expect(deltas()).toEqual(["+21", "+12"]));

        await act(async () => replies[0](starsReply(5, 1310)));

        expect(bonuses()).toEqual(["Solution +15", "Streak +6"]);
        expect(deltas()).toEqual(["+21", "+12"]);
        expect(within(statsRow()).getByTitle("Points")).toHaveTextContent(/^1,331/);
        expect(streak()).toHaveTextContent("6");
    });
});

describe("with the goban engine", () => {
    /*
     * Black plays E5, White replies F5 at once, then Black E6 is correct. Black A9 is wrong,
     * and White B9 refutes it.
     */
    const MOVE_TREE: MoveTreeJson = {
        x: -1,
        y: -1,
        branches: [
            {
                x: 4,
                y: 4,
                branches: [
                    {
                        x: 5,
                        y: 4,
                        branches: [
                            { x: 4, y: 5, correct_answer: true },
                            { x: 0, y: 0, branches: [{ x: 1, y: 0, wrong_answer: true }] },
                        ],
                    },
                ],
            },
        ],
    };

    function realGoban(): MockRealGoban {
        return lastGoban() as unknown as MockRealGoban;
    }

    function moves(): string {
        return realGoban().engine.cur_move.getMoveStringToThisPoint();
    }

    /** Taps on the board, then waits for any automatic reply. */
    async function play(x: number, y: number) {
        act(() => realGoban().click(x, y));
        await act(() => new Promise((resolve) => setTimeout(resolve, 350)));
    }

    async function showRealPuzzle() {
        mockRealGoban = true;
        preferences.set("puzzle.randomize.color", false);
        preferences.set("puzzle.randomize.transform", false);
        const puzzle = SIGNED_IN_NEXT.puzzle;
        mockFetchNext.mockResolvedValue({
            ...SIGNED_IN_NEXT,
            puzzle: { ...puzzle, content: { ...puzzle.content, move_tree: MOVE_TREE } },
        });
        mockFinishAttempt.mockResolvedValue(RATED_MISS);
        await showPuzzle();
    }

    test("Report before an automatic reply keeps only the move already displayed", async () => {
        await showRealPuzzle();
        act(() => realGoban().click(4, 4));
        expect(realGoban().waiting_for_puzzle_reply).toBe(true);
        openPuzzleReport();
        await waitFor(() => expect(moves()).toBe("eefe"));
        await submitPuzzleReport({
            ...reportContext,
            viewed_moves: [{ x: 4, y: 4, color: "black" }],
        });
    });

    test("Report keeps the original play and a later retry separate across a board flip", async () => {
        data.set("user", { ...TEST_USER, is_moderator: true });
        await showRealPuzzle();
        act(() => realGoban().click(8, 8));
        const retry = await screen.findByRole("button", { name: "Try again" });
        openPuzzleReport();
        fireEvent.click(retry);
        await play(4, 4);
        await submitPuzzleReport({
            ...reportContext,
            viewed_moves: [{ x: 8, y: 8, color: "black" }],
        });

        openPuzzleReport();
        fireEvent.click(screen.getByRole("switch", { name: "Debug" }));
        fireEvent.click(screen.getByRole("switch", { name: "Flip horizontally" }));
        expect(moves()).toBe("eede");
        await submitPuzzleReport({
            ...reportContext,
            viewed_moves: [
                { x: 4, y: 4, color: "black" },
                { x: 5, y: 4, color: "white" },
            ],
        });
    });

    test("Report keeps off-tree Explore moves and their actual colors after edits and retry", async () => {
        await showRealPuzzle();
        act(() => realGoban().click(6, 6));
        fireEvent.click(await screen.findByRole("button", { name: "Explore answer" }));
        act(() => {
            realGoban().click(7, 7);
            realGoban().engine.editPlace(7, 6, 2);
        });
        openPuzzleReport();
        realGoban().engine.cur_move.player = 1;
        fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
        expect(moves()).toBe("");
        await submitPuzzleReport({
            ...reportContext,
            viewed_moves: [
                { x: 6, y: 6, color: "black" },
                { x: 7, y: 7, color: "white" },
                { x: 7, y: 6, color: "white" },
            ],
        });
    });

    test.each(Array.from({ length: 16 }, (_, i) => i))(
        "Report inverts host transform %i including pass",
        async (mask) => {
            const transpose = !!(mask & 1);
            const flip_x = !!(mask & 2);
            const flip_y = !!(mask & 4);
            const swap_colors = !!(mask & 8);
            const settings = new TransformSettings(swap_colors, flip_x, transpose, flip_y);
            jest.spyOn(puzzleTransform, "randomTransformFlags").mockReturnValue(settings);
            mockRealGoban = true;
            await showPuzzle();
            const { engine } = realGoban();
            const viewed_moves: EndlessPuzzleReportMove[] = [
                { x: 1, y: 0, color: "black" },
                { x: 0, y: 1, color: "white" },
                { x: 2, y: 3, color: "black" },
                { x: -1, y: -1, color: "white" },
            ];
            const host = new puzzleTransform.PuzzleTransform(settings);
            act(() => {
                for (const move of viewed_moves) {
                    const point = { x: move.x, y: move.y };
                    host.transformCoordinate(SIGNED_IN_NEXT.puzzle.content, point, 9, 9);
                    engine.place(point.x, point.y);
                }
            });
            if (transpose && flip_x && !flip_y && swap_colors) {
                expect(moves()).toBe("ibhafc..");
                expect(engine.cur_move.parent?.player).toBe(2);
            }
            openPuzzleReport();
            await submitPuzzleReport({
                ...reportContext,
                transform: { transpose, flip_x, flip_y, swap_colors },
                viewed_moves,
            });
        },
    );

    test("Report omits the line when the alleged root has a parent", async () => {
        await showRealPuzzle();
        const { engine } = realGoban();
        act(() => {
            engine.place(1, 0);
        });
        engine.move_tree = engine.cur_move;
        openPuzzleReport();
        await submitPuzzleReport(reportContext);
    });

    test("Report omits the entire line if a move has only one pass coordinate", async () => {
        await showRealPuzzle();
        const { engine } = realGoban();
        act(() => {
            engine.place(1, 0);
            engine.place(0, 1);
        });
        engine.cur_move.x = -1;
        openPuzzleReport();
        await submitPuzzleReport(reportContext);
    });

    test("Report includes 361 moves and omits the whole line at 362", async () => {
        await showRealPuzzle();
        const passes: EndlessPuzzleReportMove[] = Array.from({ length: 361 }, (_, i) => ({
            x: -1,
            y: -1,
            color: i % 2 ? "white" : "black",
        }));
        const { engine } = realGoban();
        act(() => {
            for (const pass of passes) {
                engine.place(pass.x, pass.y);
            }
        });
        openPuzzleReport();
        act(() => {
            engine.place(-1, -1);
        });
        await submitPuzzleReport({ ...reportContext, viewed_moves: passes });
        openPuzzleReport();
        await submitPuzzleReport(reportContext);
    });

    test("Try again goes back to just before the wrong move, after the refutation", async () => {
        await showRealPuzzle();
        await play(4, 4);
        expect(moves()).toBe("eefe");
        await play(0, 0);
        expect(moves()).toBe("eefeaaba");
        expect(await screen.findByText("Incorrect")).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Try again" }));

        expect(moves()).toBe("eefe");
        expect(statusText()).toBe("Keep going!");
        expect(enabledNextButtons()).toHaveLength(0);

        await play(4, 5);
        expectPracticeSolve();
        expect(deltas()).toEqual(["\u221250"]);
        expect(mockFinishAttempt).toHaveBeenCalledTimes(1);
        expect(mockPostRetry).toHaveBeenCalledTimes(1);
        expect(mockPostRetry).toHaveBeenCalledWith(
            expect.objectContaining({ attemptId: 5, moves: "eefeef" }),
        );
    });

    test("Try again after a wrong move with no reply goes back to just before it", async () => {
        await showRealPuzzle();
        await play(4, 4);
        await play(8, 8);
        expect(moves()).toBe("eefeii");
        await screen.findByText("Incorrect");

        fireEvent.click(await screen.findByRole("button", { name: /Try again/ }));

        expect(moves()).toBe("eefe");
    });

    test("the left arrow takes back the solver's move with the reply to it", async () => {
        await showRealPuzzle();
        await play(4, 4);
        expect(moves()).toBe("eefe");

        act(() => {
            fireEvent.keyDown(document.body, { keyCode: 37 });
        });

        expect(moves()).toBe("");
    });

    test("Try again while exploring leaves explore mode, then goes back to just before the wrong move", async () => {
        await showRealPuzzle();
        await play(4, 4);
        await play(0, 0);
        await screen.findByText("\u221250");
        fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
        await play(2, 0);
        expect(moves()).toBe("eefeaabaca");

        fireEvent.click(screen.getByRole("button", { name: /Try again/ }));

        expect(aiMessages()).toContain("ai-analyze-unsubscribe");
        expect(screen.queryByRole("button", { name: "Stop exploring" })).not.toBeInTheDocument();
        expect(moves()).toBe("eefe");
        expect(realGoban().mode).toBe("puzzle");
    });

    test("a move added in explore mode is not a reply after leaving it", async () => {
        await showRealPuzzle();
        await play(6, 6);
        await screen.findByText("\u221250");
        expect(moves()).toBe("gg");

        fireEvent.click(screen.getByRole("button", { name: "Explore answer" }));
        await play(7, 7);
        expect(moves()).toBe("gghh");
        fireEvent.click(screen.getByRole("button", { name: "Stop exploring" }));
        expect(moves()).toBe("gg");
        expect(screen.getByText("Incorrect")).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
        expect(moves()).toBe("");

        await play(6, 6);

        expect(moves()).toBe("gg");
        expect(screen.getByText("Incorrect")).toBeInTheDocument();
    });
});

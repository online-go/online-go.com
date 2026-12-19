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
import { GobanBounds, GobanConfig, GobanRendererConfig, MoveTreeJson, TestGoban } from "goban";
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
    AttemptFinish,
    EndlessModerationDetail,
    EndlessPuzzle,
    EndlessPuzzleContent,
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
import type { EndlessPuzzleReportContext } from "@/components/Report";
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

    get shownArea(): GobanBounds {
        return this.bounds;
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

const PUZZLE = {
    id: 9,
    revision: 1,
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
} satisfies EndlessPuzzle;

const STATS = { points: 1284, run: 4 };

/** A rated attempt of a signed-in player. */
const SIGNED_IN_NEXT = {
    attempt_id: 5,
    code: "aBcD2345",
    casual: null,
    rating: 1500.4,
    deviation: 99.75,
    stats: STATS,
    puzzle: PUZZLE,
} satisfies NextResponse;

/** A rated attempt at another puzzle. */
const OTHER_NEXT = {
    ...SIGNED_IN_NEXT,
    attempt_id: 6,
    code: "eFgH6789",
    puzzle: { ...PUZZLE, id: 10 },
} satisfies NextResponse;

/** A taster puzzle as a signed-out visitor gets it: no attempt, no code, no id and no totals. */
const TASTER_NEXT = {
    ...SIGNED_IN_NEXT,
    attempt_id: null,
    code: null,
    stats: undefined,
    puzzle: { ...PUZZLE, id: undefined },
} satisfies NextResponse;

/** The rated attempt, with `content` added to its puzzle. */
const nextWith = (content: Partial<EndlessPuzzleContent>): NextResponse => ({
    ...SIGNED_IN_NEXT,
    puzzle: { ...PUZZLE, content: { ...PUZZLE.content, ...content } },
});

const NO_POINTS = {
    base: 0,
    run_bonus: 0,
    speed_bonus: 0,
    best_run_bonus: 0,
    calibration_bonus: 0,
    daily_bonus: 0,
    total: 0,
};

/** A rated miss that costs 50 rating points. */
const RATED_MISS = {
    outcome: "failed",
    rating_before: SIGNED_IN_NEXT.rating,
    rating_after: 1450.4,
    deviation_after: 89.25,
    points: NO_POINTS,
    stats: { ...STATS, run: 0 },
} satisfies ResultResponse;

/** A miss on a puzzle whose rating is not settled yet, which pays the calibration bonus. */
const CALIBRATION_MISS = {
    ...RATED_MISS,
    points: { ...NO_POINTS, calibration_bonus: 20, total: 20 },
    stats: { points: 1304, run: 0 },
} satisfies ResultResponse;

/** A rated solve that earns 21 points and 12 rating points. */
const RATED_SOLVE = {
    outcome: "solved",
    rating_before: SIGNED_IN_NEXT.rating,
    rating_after: 1511.6,
    deviation_after: 59.625,
    points: { ...NO_POINTS, base: 15, run_bonus: 6, total: 21 },
    stats: { points: 1305, run: 5 },
} satisfies ResultResponse;

const RETRY_REPLY = {
    points: { retry_bonus: 10, total: 10 },
    stats: { points: 1294, run: 0 },
};

const ANONYMOUS_USER = { ...TEST_USER, anonymous: true, supporter: false, supporter_level: 0 };
const MODERATOR = { ...TEST_USER, is_moderator: true };

const LINK = "/puzzles/endless/aBcD2345";
const BOUNDS = { left: 0, top: 0, right: 4, bottom: 3 };
const WHOLE_BOARD = { left: 0, top: 0, right: 8, bottom: 8 };
const HINT = "Hint (counts as not solved)";
const KEEP_PLAYING = "You can keep playing, or step through the moves to see the solution.";
const SIGN_IN = "Sign in or create an account to get more puzzles at your strength.";

const realFinishAttempt =
    jest.requireActual<typeof import("@/lib/endless_puzzles")>(
        "@/lib/endless_puzzles",
    ).finishAttempt;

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

/** Opens the puzzle from a link, which makes it casual unless `fields` says otherwise. */
async function openLink(fields: Partial<NextResponse> = {}, path = LINK) {
    mockFetchPuzzle.mockResolvedValue({ ...SIGNED_IN_NEXT, casual: "link", ...fields });
    return showPuzzle(path);
}

/** Waits for the address the router shows. The router commits a navigation in its own render. */
async function expectLocation(text: string | RegExp) {
    await waitFor(() => expect(screen.getByTestId("location")).toHaveTextContent(text));
}

/** Lets the replies that are in reach the page. */
const settle = () => act(async () => undefined);

/** Checks what was sent for an answer. */
const expectSent = (answer: Partial<AttemptFinish>) =>
    expect(mockFinishAttempt).toHaveBeenCalledWith(expect.objectContaining(answer));

/** Holds back the replies of `mock`; the returned function gives the reply to one of its calls. */
function defer(mock: jest.Mock) {
    const replies: Array<(value: unknown) => void> = [];
    mock.mockImplementation(() => new Promise((resolve) => replies.push(resolve)));
    return (value: unknown, call = 0) => act(async () => replies[call](value));
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const queryButton = (name: string) => screen.queryByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const toggle = (name: string) => fireEvent.click(screen.getByRole("switch", { name }));

function enabledNextButtons(): HTMLElement[] {
    return screen
        .queryAllByRole("button", { name: "Next" })
        .filter((next) => !next.hasAttribute("disabled"));
}

/** Goes to OTHER_NEXT with the Next button. */
async function goToOther() {
    mockFetchNext.mockResolvedValue(OTHER_NEXT);
    fireEvent.click(enabledNextButtons()[0]);
    await expectLocation("PUSH /puzzles/endless/eFgH6789");
}

function flipHorizontally() {
    if (!screen.queryByRole("switch", { name: "Flip horizontally" })) {
        toggle("Debug");
    }
    toggle("Flip horizontally");
}

function lastGoban(): MockGoban {
    return mockGobans[mockGobans.length - 1];
}

function lastConfig(): GobanRendererConfig {
    return mockConfigs[mockConfigs.length - 1] as GobanRendererConfig;
}

/** The div the last board was drawn in. */
const boardDiv = () => lastConfig().board_div as HTMLElement;

/** Sends a goban event from the board shown. */
function emit(event: string, ...args: unknown[]) {
    act(() => lastGoban().emit(event, ...args));
}

/** Goes back from the position that the banner is about. */
const stepBack = () => emit("cur_move", { move_number: -1 });

/** Plays a wrong answer, and waits for the reply to it. */
async function miss() {
    emit("puzzle-wrong-answer");
    await settle();
}

/** Plays a correct answer, with the line `moves`, and waits for the reply to it. */
async function solve(moves = "aabbcc") {
    lastGoban().engine.cur_move.getMoveStringToThisPoint = () => moves;
    emit("puzzle-correct-answer");
    await settle();
}

/** The whole text of the line that says how the attempt stands. */
function statusText(): string | null {
    return document.querySelector(".EndlessPuzzleResult [role=status]")!.textContent;
}

function expectPracticeSolve() {
    expect(screen.getByRole("link", { name: "Correct!" })).toBeInTheDocument();
    expect(statusText()).toBe("You solved it in practice.");
}

/** The row of points and rating at the bottom of the panel. */
function statsRow(): HTMLElement {
    return document.querySelector(".EndlessPuzzleStats") as HTMLElement;
}

const texts = (selector: string) =>
    Array.from(document.querySelectorAll(selector)).map((element) => element.textContent);

/** The changes shown in the points and the rating. */
const deltas = () => texts(".EndlessPuzzleStats .delta");

/** The numbers of the stats row and the bonuses. `streak` is undefined when there is no run. */
const shownStats = () => ({
    points: within(statsRow()).getByTitle("Points").firstChild?.textContent,
    streak: statsRow().querySelector(".streak")?.textContent,
    deltas: deltas(),
    bonuses: texts(".EndlessPuzzleBonuses li"),
});

/** The commands sent to the AI server. */
function aiMessages(): string[] {
    return [...mockAiSend.mock.calls, ...mockAiSendPromise.mock.calls]
        .map((call) => call[0] as string)
        .filter((command) => command.startsWith("ai-analyze"));
}

/** The channels of the AI analysis that `command` was sent for. */
const channelIds = (command: string) =>
    mockAiSend.mock.calls
        .filter(([sent]) => sent === command)
        .map(([, { channel_id }]) => channel_id as string);

/** Sends the AI's analysis of the board on screen, with its blue move at `x`, `y`. */
function analysis(x: number, y: number, intermediate = false) {
    const channels = ai_socket as unknown as { emit(channel: string, data: unknown): void };
    const branches = [{ moves: [{ x, y }], visits: 10, score: 0, win_rate: 0.5 }];
    act(() =>
        channels.emit(channelIds("ai-analyze-subscribe")[0], {
            board_string: lastGoban().engine.cur_move.state.board.flat().join(""),
            intermediate,
            final: !intermediate,
            analysis: { score: 0, win_rate: 0.5, branches },
        }),
    );
}

const panel = () => document.querySelector(".EndlessModPanel") as HTMLElement;

function moderationDetail(id: number, state = "active"): EndlessModerationDetail {
    return {
        id,
        state: state as EndlessModerationDetail["state"],
        rating: 1876.75,
        deviation: 80.375,
        attempts: 10,
        rated_attempts: 8,
        solves: 4,
        stars_average: null,
        stars_count: 0,
        open_reports: 0,
        created: "2026-12-01T00:00:00Z",
        content: PUZZLE.content,
    };
}

/** Serves the moderation detail of any id, and `nextId` as the puzzle after the current one. */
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
    data.set("user", MODERATOR);
    await showPuzzle();
    click("Moderator");
    await screen.findByText("Puzzle #9");
}

async function openByNumber(id: number) {
    fireEvent.change(screen.getByLabelText("Puzzle number"), { target: { value: String(id) } });
    click("Open");
    await screen.findByText(`Puzzle #${id}`);
}

/** jsdom has no matchMedia; this one matches only `query`. */
function setMatchMedia(query: string | undefined) {
    Object.defineProperty(window, "matchMedia", {
        configurable: true,
        writable: true,
        value:
            query &&
            ((asked: string) => ({
                matches: asked === query,
                addEventListener: jest.fn(),
                removeEventListener: jest.fn(),
            })),
    });
}

beforeEach(() => {
    mockGobans.length = 0;
    mockConfigs.length = 0;
    mockRealGoban = false;
    // Requests the tests do not serve, such as the user config refresh, never answer.
    mockGet.mockReset().mockReturnValue(new Promise(() => undefined));
    mockPost.mockReset();
    data.set("user", TEST_USER);
    data.remove("endless-puzzles.taster-done");
    mockFetchNext.mockReset().mockResolvedValue(SIGNED_IN_NEXT);
    mockFetchPuzzle.mockReset();
    mockFinishAttempt.mockReset().mockResolvedValue(RATED_MISS);
    mockPostRating.mockReset().mockResolvedValue({});
    mockPostRetry.mockReset().mockResolvedValue(RETRY_REPLY);
    (toast as jest.Mock).mockReset();
    mockAiSend.mockReset();
    // The AI server never answers unless a test says otherwise.
    mockAiSendPromise.mockReset().mockReturnValue(new Promise(() => undefined));
    (errorAlerter as jest.Mock).mockReset();
    preferences.set("puzzle.zoom", true);
    preferences.set("puzzle.randomize.color", true);
    preferences.set("puzzle.randomize.transform", true);
    preferences.set("endless-puzzles.highlight-style", "outline");
    preferences.set("endless-puzzles.highlight-always", true);
    preferences.set("endless-puzzles.stats-expanded", false);
    preferences.set("endless-puzzles.difficulty", "normal");
    // Below one half, so no transform applies unless a test says otherwise.
    jest.spyOn(Math, "random").mockReturnValue(0.1);
    // The stats row shows new numbers at once.
    setMatchMedia("(prefers-reduced-motion: reduce)");
});

afterEach(() => {
    const dialog = document.querySelector(".Report-container");
    if (dialog) {
        fireEvent.click(dialog);
    }
    jest.restoreAllMocks();
    setMatchMedia(undefined);
});

describe("loading", () => {
    test("the loading indicator clears when the first puzzle arrives", async () => {
        renderPage();

        const loading = screen.getByRole("status", { name: "Loading puzzle" });
        expect(loading.querySelector(".loading-spinner")).toBeInTheDocument();
        await screen.findByText("Capture the stones");
        expect(loading).not.toBeInTheDocument();
    });

    test.each([
        [
            "an empty pool",
            () => Promise.resolve({ puzzle: null }),
            "No puzzles available right now",
            0,
        ],
        [
            "a failed load",
            () => Promise.reject(new Error("down")),
            "The puzzle could not be loaded.",
            1,
        ],
    ])("%s says so, and the page can ask again", async (_what, reply, text, errors) => {
        mockFetchNext.mockImplementationOnce(reply).mockImplementationOnce(reply);
        renderPage();
        expect(await screen.findByText(text)).toBeInTheDocument();
        expect(errorAlerter).toHaveBeenCalledTimes(errors);

        click("Try again");
        await settle();
        fireEvent.change(screen.getByRole("combobox"), { target: { value: "harder" } });
        await screen.findByText("Capture the stones");
        expect(mockFetchNext.mock.calls).toEqual([["normal"], ["normal"], ["harder"]]);
    });

    test("the address of a puzzle that does not exist says so and offers Next", async () => {
        mockFetchPuzzle.mockRejectedValue({ error_code: "not_found", error: "Puzzle not found" });
        renderPage("/puzzles/endless/12345");

        expect(await screen.findByText("This puzzle does not exist.")).toBeInTheDocument();
        expect(mockFetchPuzzle).toHaveBeenCalledWith("12345");
        expect(errorAlerter).not.toHaveBeenCalled();

        click("Next");
        await screen.findByText("Capture the stones");
        await expectLocation("REPLACE /puzzles/endless/aBcD2345");
    });
});

describe("the first answer", () => {
    test("a miss is sent once, and the retry waits for its result with the line of the solve", async () => {
        data.set("user", MODERATOR);
        const replyToFinish = defer(mockFinishAttempt);
        await showPuzzle();
        await miss();
        await solve();

        expect(statusText()).toBe("You solved it in practice.Sending your first answer...");
        expect(deltas()).toEqual([]);

        flipHorizontally();
        await solve("ddee");
        expect(mockPostRetry).not.toHaveBeenCalled();

        await replyToFinish(RATED_MISS);

        expectPracticeSolve();
        expect(mockFinishAttempt).toHaveBeenCalledTimes(1);
        expectSent({ attemptId: 5, moves: "aa", solved: false, hintUsed: false });
        expect(mockPostRetry).toHaveBeenCalledTimes(1);
        expect(mockPostRetry).toHaveBeenCalledWith({
            attemptId: 5,
            puzzle: PUZZLE,
            moves: "aabbcc",
            transform: new TransformSettings(false, false, false, false),
        });
        expect(deltas()).toEqual(["+10", "\u221250"]);
    });

    test("a hint is a miss that a later solve does not change, and that earns no retry points", async () => {
        mockFinishAttempt.mockResolvedValue(CALIBRATION_MISS);
        await showPuzzle();

        click(HINT);
        await settle();
        expect(statusText()).toBe("Give it a try");
        await solve();

        expectPracticeSolve();
        expect(mockFinishAttempt).toHaveBeenCalledTimes(1);
        expectSent({ attemptId: 5, solved: false, hintUsed: true });
        expect(mockPostRetry).not.toHaveBeenCalled();
        expect(shownStats()).toEqual({
            points: "1,304",
            streak: undefined,
            deltas: ["+20", "\u221250"],
            bonuses: ["Calibration +20"],
        });
    });

    test("after a wrong answer the board is locked until Try again or Explore answer", async () => {
        await showPuzzle();
        const goban = lastGoban();
        const board = boardDiv();
        expect(board).not.toHaveClass("locked");

        await miss();
        expect(board).toHaveClass("locked");
        expect(goban.disableStonePlacement).toHaveBeenCalled();
        expect(button("Try again")).toBeInTheDocument();
        expect(enabledNextButtons()).toHaveLength(0);
        expect(screen.queryByText("Rate puzzle")).not.toBeInTheDocument();
        expect(statusText()).toBe("");

        click("Explore answer");
        expect(board).not.toHaveClass("locked");
        expect(goban.updateTitleAndStonePlacement).toHaveBeenCalled();
        stepBack();
        expect(screen.queryByText("Incorrect")).not.toBeInTheDocument();
        expect(statusText()).toBe("");

        click("Stop exploring");
        expect(board).toHaveClass("locked");

        click("Try again");
        expect(boardDiv()).not.toHaveClass("locked");
        expect(statusText()).toBe("Keep going!");
        expect(document.querySelector(".EndlessPuzzleResult i")).not.toBeInTheDocument();

        await solve();
        expectPracticeSolve();
        stepBack();
        expect(statusText()).toBe("You solved it in practice.");
    });

    test("a hint after a wrong answer lets the player go on to the next puzzle", async () => {
        await showPuzzle();
        await miss();
        click("Hint");
        expect(enabledNextButtons()).not.toHaveLength(0);
    });

    test("a correct answer offers Explore answer and Next once the result is in", async () => {
        const replyToFinish = defer(mockFinishAttempt);
        await showPuzzle();
        expect(queryButton("Explore answer")).not.toBeInTheDocument();

        await solve();
        expect(screen.getByText("Sending your first answer...")).toBeInTheDocument();
        expect(queryButton("Explore answer")).not.toBeInTheDocument();
        fireEvent.click(screen.getByText("Correct!"));
        expect(mockFetchNext).toHaveBeenCalledTimes(1);

        await replyToFinish(RATED_SOLVE);
        expect(statusText()).toBe(KEEP_PLAYING);
        expect(button("Explore answer")).toBeInTheDocument();
        expect(boardDiv()).not.toHaveClass("locked");
        expect(lastGoban().disableStonePlacement).not.toHaveBeenCalled();

        // The outcome line shows when the board has left the position the banner is about.
        stepBack();
        expect(screen.getByText("Solved on the first try")).toBeInTheDocument();

        await solve();
        expect(mockPostRetry).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText("Correct!"));
        expect(mockFetchNext).toHaveBeenCalledTimes(2);
    });

    test("a transformed board shows the colour to play on a touch device, and reports the transform", async () => {
        setMatchMedia("(any-hover: none) and (any-pointer: coarse)");
        (Math.random as jest.Mock).mockReturnValue(0.9);
        await showPuzzle();
        expect(screen.getByText("White to play")).toBeInTheDocument();

        await solve();
        expectSent({
            solved: true,
            transform: new TransformSettings(true, true, true, true),
        });
    });

    test("a void result says so and loads the next puzzle in place of it in the history", async () => {
        mockFinishAttempt.mockResolvedValue({ outcome: "void" });
        await showPuzzle();
        mockFetchNext.mockResolvedValue(OTHER_NEXT);

        await solve();

        await expectLocation("REPLACE /puzzles/endless/eFgH6789");
        expect(mockFetchNext).toHaveBeenCalledTimes(2);
        expect(toast).toHaveBeenCalledTimes(1);
        expect(document.querySelector(".EndlessPuzzleResult")).not.toBeInTheDocument();
        expect(deltas()).toEqual([]);
    });

    test("if loading fails after a void result, Next is offered again, and no retry is sent", async () => {
        mockFetchNext
            .mockResolvedValueOnce(SIGNED_IN_NEXT)
            .mockRejectedValueOnce(new Error("down"));
        const replyToFinish = defer(mockFinishAttempt);
        await showPuzzle();
        await miss();
        await solve();
        await replyToFinish({ outcome: "void" });

        expect(statusText()).toBe("This puzzle does not count.");
        expect(enabledNextButtons()).not.toHaveLength(0);
        expect(screen.queryByText("Rate puzzle")).not.toBeInTheDocument();
        expect(deltas()).toEqual([]);
        expect(errorAlerter).toHaveBeenCalledTimes(1);
        expect(mockPostRetry).not.toHaveBeenCalled();
    });

    test("Send again resends the original miss after a practice solve, then sends the retry", async () => {
        mockFinishAttempt.mockRejectedValueOnce(new Error("down"));
        await showPuzzle();
        await miss();

        expect(statusText()).toMatch(/Could not confirm your result/);
        click("Try again");
        expect(statusText()).not.toMatch(/Keep going!/);
        await solve();
        expect(button("Send again")).toHaveAccessibleDescription(
            /practice.*Your first answer was incorrect.*Send your first answer again/,
        );
        expect(deltas()).toEqual([]);
        expect(button("Report")).toBeInTheDocument();
        expect(screen.queryByText("Rate puzzle")).not.toBeInTheDocument();
        expect(queryButton("Explore answer")).not.toBeInTheDocument();
        expect(enabledNextButtons()).toHaveLength(0);
        expect(mockPostRetry).not.toHaveBeenCalled();

        click("Send again");
        await settle();

        expectPracticeSolve();
        expect(mockFinishAttempt).toHaveBeenCalledTimes(2);
        expect(mockFinishAttempt.mock.calls[1][0]).toEqual(mockFinishAttempt.mock.calls[0][0]);
        expect(mockFinishAttempt.mock.calls[1][0]).toMatchObject({ moves: "aa", solved: false });
        expect(mockPostRetry).toHaveBeenCalledTimes(1);
        expect(deltas()).toEqual(["+10", "\u221250"]);
        expect(queryButton("Send again")).not.toBeInTheDocument();
        expect(button("Explore answer")).toBeInTheDocument();
    });

    test("when Send again finds the result already recorded, the player goes on", async () => {
        mockFinishAttempt
            .mockRejectedValueOnce(new Error("down"))
            .mockRejectedValueOnce({ error_code: "already_finished" });
        await showPuzzle();
        await miss();
        click("Try again");
        await solve();

        click("Send again");
        await settle();

        expect(statusText()).toBe(
            "You solved it in practice.Attempt already finished. Result details are unavailable.",
        );
        expect(deltas()).toEqual([]);
        expect(button("Explore answer")).toBeInTheDocument();
        expect(enabledNextButtons()).not.toHaveLength(0);
        expect(queryButton("Send again")).not.toBeInTheDocument();
        expect(errorAlerter).toHaveBeenCalledTimes(1);
        await solve();
        expect(mockPostRetry).not.toHaveBeenCalled();
    });
});

describe("the solving time", () => {
    const START = new Date("2026-12-18T12:00:00Z").getTime();
    let now: jest.SpyInstance;

    beforeEach(() => {
        now = jest.spyOn(Date, "now").mockReturnValue(START);
    });

    test.each([
        { what: "a new attempt", elapsed_ms: undefined, wait: 4500, sent: 4500 },
        { what: "a resumed attempt", elapsed_ms: 90_000, wait: 4500, sent: 94_500 },
        { what: "a clock moved back", elapsed_ms: 70, wait: -60_000, sent: 0 },
    ])("of $what is the time served and the time on the page", async (attempt) => {
        mockFetchNext.mockResolvedValue({ ...SIGNED_IN_NEXT, elapsed_ms: attempt.elapsed_ms });
        await showPuzzle();
        now.mockReturnValue(START + attempt.wait);
        await miss();

        expect(mockFinishAttempt.mock.calls[0][0].elapsedMs).toBe(attempt.sent);
    });

    test("goes on in a hidden tab and over a reset and a flip, and Send again sends the same", async () => {
        data.set("user", MODERATOR);
        mockFetchNext.mockResolvedValue({ ...SIGNED_IN_NEXT, elapsed_ms: 10 });
        mockFinishAttempt.mockRejectedValueOnce(new Error("down"));
        await showPuzzle();
        const hidden = jest.spyOn(document, "hidden", "get").mockReturnValue(true);
        fireEvent(document, new Event("visibilitychange"));
        now.mockReturnValue(START + 60_000);
        hidden.mockReturnValue(false);
        fireEvent(document, new Event("visibilitychange"));
        fireEvent.keyDown(document.body, { keyCode: 27 });
        flipHorizontally();
        now.mockReturnValue(START + 61_000);

        click(HINT);
        await settle();
        expect(button("Send again")).toHaveAccessibleDescription(
            /You used a hint on your first try.*Send your first answer again/,
        );
        const sent = { ...mockFinishAttempt.mock.calls[0][0] };
        expect(sent).toMatchObject({ elapsedMs: 61_010, hintUsed: true });

        now.mockReturnValue(START + 500_000);
        flipHorizontally();
        lastGoban().engine.cur_move.getMoveStringToThisPoint = () => "aabb";
        click("Send again");

        expect(mockFinishAttempt).toHaveBeenCalledTimes(2);
        expect(mockFinishAttempt.mock.calls[1][0]).toEqual(sent);
        await settle();
    });
});

describe("a retry after a miss", () => {
    test("pays once, adds to the calibration points, and the result stays a miss", async () => {
        mockFinishAttempt.mockResolvedValue(CALIBRATION_MISS);
        mockPostRetry.mockResolvedValue({ ...RETRY_REPLY, stats: { points: 1314, run: 0 } });
        await showPuzzle();
        await miss();
        expect(shownStats()).toMatchObject({ points: "1,304", bonuses: ["Calibration +20"] });

        await solve();
        expect(mockPostRetry).toHaveBeenCalledWith(
            expect.objectContaining({ attemptId: 5, moves: "aabbcc" }),
        );
        expect(shownStats()).toEqual({
            points: "1,314",
            streak: undefined,
            deltas: ["+30", "\u221250"],
            bonuses: ["Calibration +20", "Retry +10"],
        });
        expect(statsRow().querySelector(".rating")).toHaveTextContent(/1450$/);
        expectPracticeSolve();

        await solve();
        click("Hint");
        await solve();
        expect(mockPostRetry).toHaveBeenCalledTimes(1);
    });

    test.each<[string, () => void]>([
        ["a hint", () => click("Hint")],
        [
            "Explore answer",
            () => {
                click("Explore answer");
                click("Stop exploring");
            },
        ],
        [
            "the move tree",
            () => {
                click("Moderator");
                fireEvent.click(within(panel()).getByRole("switch"));
                fireEvent.click(within(panel()).getByRole("switch"));
            },
        ],
    ])("is not sent once %s was shown", async (_what, help) => {
        data.set("user", MODERATOR);
        serveModeration();
        await showPuzzle();
        await miss();
        help();
        await solve();
        expect(mockPostRetry).not.toHaveBeenCalled();
    });

    test("is dropped when a hint is shown while it waits for the result", async () => {
        const replyToFinish = defer(mockFinishAttempt);
        await showPuzzle();
        await miss();
        await solve();
        click("Hint");
        await replyToFinish(RATED_MISS);

        expect(deltas()).toEqual(["\u221250"]);
        expect(mockPostRetry).not.toHaveBeenCalled();
    });

    test.each<[string, NextResponse, ResultResponse]>([
        ["a signed-out visitor", TASTER_NEXT, { outcome: "failed" }],
        ["a result the server graded as solved", SIGNED_IN_NEXT, RATED_SOLVE],
    ])("is not sent for %s", async (_what, served, response) => {
        mockFetchNext.mockResolvedValue(served);
        mockFinishAttempt.mockResolvedValue(response);
        await showPuzzle();
        await miss();
        await solve();

        expect(screen.getByText("Correct!")).toBeInTheDocument();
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
            await showPuzzle();
            await miss();
            await solve();

            expect(errorAlerter).not.toHaveBeenCalled();
            expect(shownStats().bonuses).toEqual([]);
            expect(enabledNextButtons()).not.toHaveLength(0);

            await solve();
            expect(mockPostRetry).toHaveBeenCalledTimes(sends);
        },
    );

    test("on a puzzle left before its result came is sent, and changes only the totals shown", async () => {
        await openLink();
        await goToOther();
        const replyToFinish = defer(mockFinishAttempt);
        const replyToRetry = defer(mockPostRetry);
        await miss();
        await solve();
        click("Browser back");
        await waitFor(() => expect(mockFetchPuzzle).toHaveBeenCalledTimes(2));
        await screen.findByRole("button", { name: HINT });

        await replyToFinish(RATED_MISS);
        expect(mockPostRetry).toHaveBeenCalledTimes(1);
        expect(mockPostRetry).toHaveBeenCalledWith(expect.objectContaining({ attemptId: 6 }));
        expect(shownStats()).toMatchObject({ points: "1,284", streak: undefined });
        await replyToRetry(RETRY_REPLY);

        expect(shownStats()).toEqual({
            points: "1,294",
            streak: undefined,
            deltas: [],
            bonuses: [],
        });
        expect(button(HINT)).toBeInTheDocument();
        await miss();
        expect(mockFinishAttempt).toHaveBeenCalledTimes(2);
        expect(mockFinishAttempt).toHaveBeenLastCalledWith(
            expect.objectContaining({ attemptId: 5 }),
        );
    });
});

describe("stars", () => {
    const rating = () =>
        document.querySelector(".rate-puzzle:not(.rate-puzzle-compact) .StarRating")!;
    const give = (stars: number) => fireEvent.click(rating().querySelectorAll("i")[stars - 1]);
    const starsReply = (stars_bonus: number) => ({
        points: { stars_bonus, total: stars_bonus },
        stats: { points: 1310, run: 5 },
    });

    test("rate the puzzle, and add to its points, also when the replies cross or come late", async () => {
        mockFinishAttempt.mockResolvedValue(RATED_SOLVE);
        const replyToStars = defer(mockPostRating);
        await showPuzzle();
        await solve();
        expect(screen.getByText("Rate puzzle")).toBeInTheDocument();
        expect(rating()).toHaveClass("unrated");
        expect(rating().querySelectorAll(".fa-star")).toHaveLength(3);

        give(4);
        expect(mockPostRating).toHaveBeenCalledWith(5, 4);
        expect(rating()).toHaveClass("rated");
        expect(rating().querySelectorAll(".fa-star")).toHaveLength(4);

        give(5);
        give(3);
        await replyToStars(starsReply(0), 1);
        expect(shownStats().bonuses).toEqual(["Solution +15", "Streak +6"]);
        await replyToStars(starsReply(5), 0);
        expect(shownStats()).toMatchObject({
            points: "1,310",
            deltas: ["+26", "+12"],
            bonuses: ["Solution +15", "Streak +6", "Puzzle rated +5"],
        });

        // The last reply comes on the next puzzle, with totals older than the ones shown.
        await goToOther();
        mockFinishAttempt.mockResolvedValue({ ...RATED_SOLVE, stats: { points: 1331, run: 6 } });
        await solve();
        await replyToStars(starsReply(5), 2);
        expect(shownStats()).toEqual({
            points: "1,331",
            streak: "6×1",
            deltas: ["+21", "+12"],
            bonuses: ["Solution +15", "Streak +6"],
        });
    });
});

describe("a puzzle that is not rated", () => {
    const SOLVED_AT = "2026-03-04T05:06:00+00:00";

    test("solved before: says when, can be explored at once, and can be solved again", async () => {
        mockFinishAttempt.mockResolvedValue({ outcome: "solved", casual: true });
        await openLink({ casual: "played", solved_at: SOLVED_AT });

        expect(
            screen.getByText(`You solved this puzzle on ${moment(SOLVED_AT).format("LL")}.`),
        ).toBeInTheDocument();
        expect(document.querySelector(".actions .btn.primary")).toHaveTextContent("Next");
        expect(enabledNextButtons()).not.toHaveLength(0);
        expect(boardDiv()).not.toHaveClass("locked");

        click("Explore answer");
        expect(lastGoban().setMode).toHaveBeenLastCalledWith("analyze", true);
        click("Stop exploring");
        expect(mockFinishAttempt).not.toHaveBeenCalled();

        await solve();
        expect(statusText()).toBe(`${KEEP_PLAYING}Not rated: played before`);
        expectSent({ solved: true });
        expect(screen.queryByText(/You solved this puzzle on/)).not.toBeInTheDocument();
    });

    test("played before: offers no Explore answer until it is answered, and sends no retry", async () => {
        mockFinishAttempt.mockResolvedValue({ outcome: "failed", casual: true });
        await openLink({ casual: "played" });
        expect(screen.queryByText(/You solved this puzzle on/)).not.toBeInTheDocument();
        expect(queryButton("Explore answer")).not.toBeInTheDocument();
        expect(document.querySelector(".actions .btn.primary")).toBeNull();

        await miss();
        expect(statusText()).toBe("Not rated: played before");
        click("Try again");
        expect(statusText()).toBe("Keep going!Not rated: played before");
        await solve();
        expect(statusText()).toBe("You solved it in practice.Not rated: played before");
        expectSent({ attemptId: 5, casual: true });
        expect(mockPostRetry).not.toHaveBeenCalled();
    });

    test("from a link: keeps its address, loads once, and leaves the stats row as it is", async () => {
        data.set("user", MODERATOR);
        mockFinishAttempt.mockResolvedValue({ outcome: "solved", casual: true });
        await openLink({ puzzle: { ...PUZZLE, retired: true } } as Partial<NextResponse>);
        await settle();

        expect(
            screen.getByText("This puzzle is retired and is no longer served."),
        ).toBeInTheDocument();
        expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
        expect(mockFetchPuzzle).toHaveBeenCalledWith("aBcD2345");
        expect(mockFetchNext).not.toHaveBeenCalled();
        expect(mockGobans).toHaveLength(1);
        await expectLocation("POP /puzzles/endless/aBcD2345");
        // It can be left before it is answered.
        expect(enabledNextButtons()).not.toHaveLength(0);

        await solve();
        expect(screen.getByText("Not rated: opened from a link")).toBeInTheDocument();
        expect(statsRow().querySelector(".rating")).toHaveTextContent(/^1500$/);
        expect(shownStats()).toMatchObject({ points: "1,284", deltas: [] });

        await goToOther();
        expect(mockFetchNext).toHaveBeenCalledTimes(1);
        expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
    });
});

describe("a signed-out visitor", () => {
    beforeEach(() => {
        data.set("user", ANONYMOUS_USER);
        mockFetchNext.mockResolvedValue(TASTER_NEXT);
        mockFinishAttempt.mockImplementation(realFinishAttempt);
    });

    test("plays the taster at the address of the page, and can neither rate, report nor explore", async () => {
        preferences.set("endless-puzzles.stats-expanded", true);
        await showPuzzle();
        await solve();

        expect(statusText()).toBe(KEEP_PLAYING);
        expect(getTasterDone()).toBe(1);
        expect(screen.getByText("Sign in to earn points")).toBeInTheDocument();
        expect(statsRow()).toBeNull();
        expect(screen.queryByText(/1500|Puzzle Rating|Rate puzzle/)).not.toBeInTheDocument();
        expect(queryButton("Report")).not.toBeInTheDocument();
        expect(queryButton("Explore answer")).not.toBeInTheDocument();

        fireEvent.click(enabledNextButtons()[0]);
        await waitFor(() => expect(mockGobans).toHaveLength(2));
        await expectLocation(/^POP \/puzzles\/endless$/);
        expect(mockFetchNext).toHaveBeenCalledTimes(2);
        expect(mockPost).not.toHaveBeenCalled();
    });

    test("opens a link that does not count toward the taster, then goes to the address of the page", async () => {
        await openLink({ ...TASTER_NEXT, code: "aBcD2345", casual: "link" });
        await solve();
        expect(screen.getByText("Not rated: opened from a link")).toBeInTheDocument();
        expect(getTasterDone()).toBe(0);
        expect(mockPost).not.toHaveBeenCalled();

        fireEvent.click(enabledNextButtons()[0]);
        await expectLocation(/^PUSH \/puzzles\/endless$/);
        await settle();
        expect(mockFetchNext).toHaveBeenCalledTimes(1);
        expect(mockGobans).toHaveLength(2);
    });

    test.each([
        ["", /^POP \/puzzles\/endless$/],
        [" after a link", /^REPLACE \/puzzles\/endless$/],
    ])("is asked to sign in or register at the end of the taster%s", async (link, address) => {
        mockFetchNext.mockResolvedValue({ puzzle: null, sign_in_required: true });
        if (link) {
            await openLink({ ...TASTER_NEXT, code: "aBcD2345", casual: "link" });
            fireEvent.click(enabledNextButtons()[0]);
        } else {
            renderPage();
        }

        expect(await screen.findByText(SIGN_IN)).toBeInTheDocument();
        for (const [name, page] of [
            ["Sign In", "sign-in"],
            ["Register", "register"],
        ]) {
            const href = `/${page}#/puzzles/endless`;
            expect(screen.getByRole("link", { name })).toHaveAttribute("href", href);
        }
        await expectLocation(address);
        await settle();
        expect(mockFetchNext).toHaveBeenCalledTimes(1);
        expect(errorAlerter).not.toHaveBeenCalled();
    });
});

describe("the address", () => {
    /** Solves the first puzzle, and goes to the other one. */
    async function showOther() {
        data.set("user", MODERATOR);
        await showPuzzle();
        await expectLocation("REPLACE /puzzles/endless/aBcD2345");
        await solve();
        await goToOther();
        expect(mockFetchPuzzle).not.toHaveBeenCalled();
    }

    test("Forward before the puzzle of Back loads keeps the puzzle shown; else Back opens it", async () => {
        await showOther();
        await solve();
        const replyToBack = defer(mockFetchPuzzle);
        const played = { ...SIGNED_IN_NEXT, casual: "played" };

        click("Browser back");
        await waitFor(() => expect(mockFetchPuzzle).toHaveBeenCalledWith("aBcD2345"));
        click("Browser forward");
        await expectLocation("POP /puzzles/endless/eFgH6789");
        await replyToBack(played, 0);
        await expectLocation("POP /puzzles/endless/eFgH6789");
        expect(mockGobans).toHaveLength(2);
        expect(enabledNextButtons()).not.toHaveLength(0);

        click("Browser back");
        await expectLocation("POP /puzzles/endless/aBcD2345");
        await replyToBack(played, 1);
        expect(mockGobans).toHaveLength(3);
        await expectLocation("POP /puzzles/endless/aBcD2345");
    });

    test("goes back to the puzzle shown when the puzzle of Back does not load", async () => {
        await showOther();
        mockFetchPuzzle.mockRejectedValue(new Error("down"));

        click("Browser back");

        await expectLocation("REPLACE /puzzles/endless/eFgH6789");
        expect(errorAlerter).toHaveBeenCalledTimes(1);
        expect(mockGobans).toHaveLength(2);
    });
});

describe("the AI analysis", () => {
    async function exploreMiss(next: NextResponse = SIGNED_IN_NEXT) {
        mockFetchNext.mockResolvedValue(next);
        await showPuzzle();
        await miss();
        click("Explore answer");
    }

    test("is for supporters: another player is told so, and nothing goes to the AI", async () => {
        data.set("user", { ...TEST_USER, supporter: false, supporter_level: 0 });
        await exploreMiss();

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

    test("subscribes, then sends the board on screen, until the player leaves; it posts no result", async () => {
        await exploreMiss();

        expect(lastGoban().setMode).toHaveBeenCalledWith("analyze", true);
        expect(aiMessages()).toEqual(["ai-analyze-subscribe", "ai-analyze-position"]);
        const [channel_id] = channelIds("ai-analyze-subscribe");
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
        // The action bar's Next and the Next in the feedback box.
        expect(enabledNextButtons()).toHaveLength(2);

        emit("cur_move", { move_number: 2 });
        stepBack();
        click("Stop exploring");

        expect(channelIds("ai-analyze-unsubscribe")).toEqual([channel_id]);
        expect(lastGoban().setMode).toHaveBeenLastCalledWith("puzzle");
        expect(screen.getByText("Incorrect")).toBeInTheDocument();
        expect(mockFinishAttempt).toHaveBeenCalledTimes(1);
        expect(mockPost).not.toHaveBeenCalled();
        expect(mockPostRating).not.toHaveBeenCalled();
    });

    test("goes on when Next fails, and stops when the next puzzle loads", async () => {
        await exploreMiss();
        mockFetchNext.mockRejectedValue(new Error("down"));
        fireEvent.click(enabledNextButtons()[0]);
        await settle();

        expect(errorAlerter).toHaveBeenCalledTimes(1);
        expect(button("Stop exploring")).toBeInTheDocument();
        expect(aiMessages()).not.toContain("ai-analyze-unsubscribe");

        await goToOther();
        expect(channelIds("ai-analyze-unsubscribe")).toEqual(channelIds("ai-analyze-subscribe"));
        expect(queryButton("Stop exploring")).not.toBeInTheDocument();
    });

    describe("on a zoomed board", () => {
        beforeEach(async () => {
            await exploreMiss(nextWith({ bounds: BOUNDS }));
        });

        test("zooms out once, when the final blue move is outside the area shown", () => {
            const { setBounds } = lastGoban();
            analysis(4, 3);
            analysis(8, 8, true);
            expect(setBounds).not.toHaveBeenCalled();

            analysis(5, 3);
            expect(setBounds).toHaveBeenCalledWith(WHOLE_BOARD);
            analysis(2, 2);
            expect(setBounds).toHaveBeenCalledTimes(1);
        });

        test.each<[string, { blue: number; clicks: string[]; bounds?: GobanBounds }]>([
            [
                "leaving keeps the board zoomed in when the AI did not zoom out",
                { blue: 3, clicks: ["Stop exploring"], bounds: BOUNDS },
            ],
            [
                "leaving after the AI zoomed out keeps all of the board shown",
                { blue: 8, clicks: ["Stop exploring"], bounds: undefined },
            ],
            [
                "trying again while exploring zooms back in",
                { blue: 8, clicks: ["Try again"], bounds: BOUNDS },
            ],
            [
                "trying again after leaving zooms back in",
                { blue: 8, clicks: ["Stop exploring", "Try again"], bounds: BOUNDS },
            ],
        ])("%s", (_what, { blue, clicks, bounds }) => {
            analysis(blue, 3);
            clicks.forEach(click);
            expect(mockConfigs.length).toBeGreaterThan(clicks.length);
            expect(lastConfig().bounds).toEqual(bounds);
        });
    });
});

describe("changing the layout keeps the position on the board", () => {
    /** Shows the puzzle, cropped to BOUNDS, with the moves C3 (black) then B2 (white) played. */
    beforeEach(async () => {
        data.set("user", MODERATOR);
        mockFetchNext.mockResolvedValue(nextWith({ bounds: BOUNDS }));
        await showPuzzle();
        lastGoban().engine.cur_move.getMoveStringToThisPoint = () => "ccbb";
    });

    const placed = () => lastGoban().engine.place.mock.calls.map(([x, y]) => [x, y]);

    test("zooming changes the area shown on the same board", () => {
        toggle("Zoom");
        expect(lastGoban().setBounds).toHaveBeenLastCalledWith(WHOLE_BOARD);
        toggle("Zoom");
        expect(lastGoban().setBounds).toHaveBeenLastCalledWith(BOUNDS);
        expect(mockGobans).toHaveLength(1);
    });

    test("a flipped board plays the moves again, flipped, except one that waits for a reply", () => {
        flipHorizontally();
        expect(mockGobans).toHaveLength(2);
        expect(placed()).toEqual([
            [6, 2],
            [7, 1],
        ]);

        lastGoban().engine.cur_move.getMoveStringToThisPoint = () => "gchb";
        lastGoban().waiting_for_puzzle_reply = true;
        flipHorizontally();
        expect(placed()).toEqual([[2, 2]]);
    });

    test("exploring continues on the flipped board", async () => {
        await miss();
        click("Explore answer");
        const { engine } = lastGoban();
        engine.cur_move = { ...engine.cur_move, getMoveStringToThisPoint: () => "ccbbdd" };
        mockAiSend.mockClear();

        flipHorizontally();
        expect(mockGobans).toHaveLength(2);
        const answer = [
            [6, 2],
            [7, 1],
        ];
        // The position to go back to is played first, then the one explored.
        expect(placed()).toEqual([...answer, ...answer, [5, 3]]);
        expect(screen.getByText("Incorrect")).toBeInTheDocument();
        expect(lastGoban().setMode).toHaveBeenCalledWith("analyze", true);
        expect(button("Stop exploring")).toBeInTheDocument();
        expect(aiMessages()).toContain("ai-analyze-subscribe");
    });
});

describe("the marked stones", () => {
    const mark = (stones: string, kind: string, style: string) => ({
        stones,
        kind,
        expand: "chain",
        style,
    });

    /** The group highlights the page last gave the board. */
    const shownHighlights = () => lastGoban().setGroupHighlights.mock.lastCall![0];

    test("are the whole target and rival chains, and a new style updates the same board", async () => {
        preferences.set("endless-puzzles.highlight-style", "fill");
        mockFetchNext.mockResolvedValue(nextWith({ goal: "race", rival: "cc" }));
        renderPage();
        await screen.findByText("Win the capturing race");
        expect(screen.queryByText(/to play/)).not.toBeInTheDocument();
        expect(lastConfig().group_highlights).toEqual([
            mark("dd", "target", "fill"),
            mark("cc", "rival", "fill"),
        ]);
        expect(lastGoban().setCustomMark).not.toHaveBeenCalled();

        click("Outline");
        expect(shownHighlights()).toEqual([
            mark("dd", "target", "outline"),
            mark("cc", "rival", "outline"),
        ]);
        expect(preferences.get("endless-puzzles.highlight-style")).toBe("outline");
        expect(mockGobans).toHaveLength(1);
    });

    test("with Always show marked stones off, show when the goal has the mouse, the focus or a tap", async () => {
        preferences.set("endless-puzzles.highlight-always", false);
        await showPuzzle();
        const goal = screen.getByText("Capture the stones");
        const marked = [mark("dd", "target", "outline")];
        /** jsdom has no PointerEvent; its fallback, a plain Event, has no pointerType. */
        const pointer = (type: string, pointerType: string) =>
            fireEvent(
                goal,
                Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType }),
            );

        expect(lastConfig().group_highlights).toEqual([]);
        expect(shownHighlights()).toEqual([]);
        expect(goal).toHaveAttribute("tabindex", "0");
        expect(goal).toHaveAttribute("title", "Hover to show the marked stones");

        pointer("pointerover", "mouse");
        expect(shownHighlights()).toEqual(marked);
        pointer("pointerout", "mouse");
        expect(shownHighlights()).toEqual([]);

        act(() => goal.focus());
        expect(shownHighlights()).toEqual(marked);
        act(() => goal.blur());
        expect(shownHighlights()).toEqual([]);

        pointer("pointerdown", "touch");
        expect(shownHighlights()).toEqual(marked);
        pointer("pointerdown", "touch");
        expect(shownHighlights()).toEqual([]);

        fireEvent.click(screen.getByLabelText("Always show marked stones"));
        expect(shownHighlights()).toEqual(marked);
        expect(preferences.get("endless-puzzles.highlight-always")).toBe(true);
        expect(goal).not.toHaveAttribute("tabindex");
    });
});

test("the difficulty is in the settings", async () => {
    await showPuzzle();

    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    const settings = within(document.querySelector(".PuzzleSettings") as HTMLElement);
    const choice = (name: string) => settings.getByRole("button", { name });
    expect(settings.getByText("Difficulty")).toBeInTheDocument();
    expect(choice("Normal")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(choice("Harder"));

    expect(preferences.get("endless-puzzles.difficulty")).toBe("harder");
    expect(choice("Harder")).toHaveAttribute("aria-pressed", "true");
});

describe("the stats row", () => {
    test("shows the new totals with the changes, also for a link to the player's open attempt", async () => {
        mockFinishAttempt.mockResolvedValue(RATED_SOLVE);
        await openLink({ casual: null });
        expect(shownStats()).toEqual({ points: "1,284", streak: "4", deltas: [], bonuses: [] });
        expect(statsRow()).not.toHaveTextContent(/points/i);
        expect(statsRow().querySelector(".rating")).toHaveTextContent(/^1500$/);

        await solve();
        expectSent({ attemptId: 5, casual: false, puzzle: PUZZLE });
        expect(shownStats()).toMatchObject({
            points: "1,305",
            streak: "5×1.2",
            deltas: ["+21", "+12"],
        });

        await goToOther();
        expect(shownStats()).toMatchObject({ points: "1,305", deltas: [], bonuses: [] });
    });

    test("expands to a line for each number, and stays so for the next visit", async () => {
        const { unmount } = await showPuzzle();
        expect(statsRow()).toHaveAttribute("aria-expanded", "false");

        fireEvent.click(statsRow());
        expect(statsRow()).toHaveAttribute("aria-expanded", "true");
        expect(preferences.get("endless-puzzles.stats-expanded")).toBe(true);
        const row = within(statsRow());
        for (const text of ["Points", "1,284", "1500 ± 100", "Streak", "4"]) {
            expect(row.getByText(text)).toBeInTheDocument();
        }
        expect(statsRow()).not.toHaveTextContent(/in a row|Daily bonus/);
        unmount();

        await showPuzzle();
        expect(statsRow()).toHaveAttribute("aria-expanded", "true");
        fireEvent.click(statsRow());
        expect(preferences.get("endless-puzzles.stats-expanded")).toBe(false);
    });
});

describe("the moderator panel", () => {
    test("is for moderators with the endless puzzles power", async () => {
        const { unmount } = await showPuzzle();
        expect(queryButton("Moderator")).not.toBeInTheDocument();
        unmount();

        const moderator_powers = MODERATOR_POWERS.HANDLE_ENDLESS_PUZZLES;
        data.set("user", { ...TEST_USER, moderator_powers });
        await showPuzzle();
        expect(button("Moderator")).toBeInTheDocument();
    });

    test("opens a puzzle as stored, for review: nothing is posted and no rating changes", async () => {
        (Math.random as jest.Mock).mockReturnValue(0.9);
        serveModeration();
        await openModPanel();
        expect(lastConfig().group_highlights).toMatchObject([{ stones: "ff" }]);

        await openByNumber(42);
        await expectLocation("PUSH /puzzles/endless/42");
        expect(mockGet).toHaveBeenCalledWith("endless_puzzles/moderate/puzzles/42");
        expect(mockFetchPuzzle).not.toHaveBeenCalled();
        expect(lastConfig().group_highlights).toMatchObject([{ stones: "dd" }]);
        const stats = Array.from(panel().querySelectorAll("dd")).map((dd) => dd.textContent);
        expect(stats).toEqual(["1877 ± 80", "10", "8", "4", "40%", "-", "0", "2026-12-01"]);

        await miss();
        await solve();
        expect(screen.getByText("Correct!")).toBeInTheDocument();
        expect(document.querySelector(".EndlessPuzzleResult")).not.toBeInTheDocument();
        expect(statsRow().querySelector(".rating")).toHaveTextContent(/^1500$/);
        expect(queryButton("Report")).not.toBeInTheDocument();
        for (const request of [mockFinishAttempt, mockPostRetry, mockPost]) {
            expect(request).not.toHaveBeenCalled();
        }

        await goToOther();
        expect(button("Report")).toBeInTheDocument();
    });

    test("Next opens the first puzzle above the current id, until there is none", async () => {
        serveModeration(15);
        await openModPanel();
        const next = () => fireEvent.click(within(panel()).getByRole("button", { name: "Next" }));

        next();
        await screen.findByText("Puzzle #15");
        expect(mockGet).toHaveBeenCalledWith("endless_puzzles/moderate/puzzles", {
            min_id: 10,
            ordering: "id",
            page_size: 1,
        });

        serveModeration(null);
        next();
        expect(await screen.findByText("No more puzzles")).toBeInTheDocument();
    });

    test("Back goes through the ids seen before, also from a numeric address", async () => {
        data.set("user", MODERATOR);
        serveModeration();
        await openLink({}, "/puzzles/endless/9");
        await expectLocation("POP /puzzles/endless/9");
        click("Moderator");
        await screen.findByText("Puzzle #9");
        const back = () => within(panel()).getByRole("button", { name: "Back" });
        expect(back()).toBeDisabled();

        await openByNumber(30);
        await openByNumber(31);
        for (const id of [30, 9]) {
            fireEvent.click(back());
            await screen.findByText(`Puzzle #${id}`);
            await expectLocation(`PUSH /puzzles/endless/${id}`);
        }

        expect(back()).toBeDisabled();
        expect(mockFetchPuzzle).toHaveBeenCalledTimes(1);
        expect(mockFetchPuzzle).toHaveBeenCalledWith("9");
    });

    test.each(["trivial", "wrong"])("Retire: %s posts the reason and stays", async (reason) => {
        serveModeration();
        mockPost.mockResolvedValue(moderationDetail(9, "retired"));
        await openModPanel();
        const retire = button(`Retire: ${reason}`);
        await waitFor(() => expect(retire).toBeEnabled());

        fireEvent.click(retire);

        await screen.findByText("Retired");
        expect(mockPost).toHaveBeenCalledWith("endless_puzzles/moderate/puzzles/9/action", {
            action: "retire",
            reason,
        });
        expect(screen.getByText("Puzzle #9")).toBeInTheDocument();
        expect(retire).toBeDisabled();
    });

    test("showing the move tree during a rated attempt counts as a hint", async () => {
        serveModeration();
        await openModPanel();

        fireEvent.click(within(panel()).getByRole("switch"));
        await settle();

        expect(statusText()).toBe("Give it a try");
        expectSent({ attemptId: 5, solved: false, hintUsed: true });
    });
});

const REPORT_CONTEXT = {
    attempt_id: 5,
    revision: 1,
    transform: { transpose: false, flip_x: false, flip_y: false, swap_colors: false },
    viewed_moves: [],
};

/** Sends the report in the open dialog, and checks what it posts. */
async function submitPuzzleReport(context: Partial<EndlessPuzzleReportContext>) {
    const note = "Please check this position.";
    mockPost.mockResolvedValueOnce({});
    fireEvent.change(screen.getByRole("textbox"), { target: { value: note } });
    const submit = button("Report Puzzle");
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);
    await waitFor(() => expect(submit).not.toBeInTheDocument());
    const [url, payload] = mockPost.mock.lastCall!;
    expect(url).toBe("moderation/incident");
    expect(JSON.parse(JSON.stringify(payload))).toStrictEqual({
        reported_endless_puzzle_code: SIGNED_IN_NEXT.code,
        report_type: "endless_puzzle",
        note,
        endless_puzzle_context: { ...REPORT_CONTEXT, ...context },
    });
}

test("Report sends the code of a puzzle opened by id, with the attempt and revision it was opened on", async () => {
    mockRealGoban = true;
    data.set("user", MODERATOR);
    await openLink(
        { attempt_id: 27, puzzle: { ...PUZZLE, revision: 4 } } as Partial<NextResponse>,
        "/puzzles/endless/9",
    );
    click("Report");
    await goToOther();
    await submitPuzzleReport({ attempt_id: 27, revision: 4 });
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
        mockFetchNext.mockResolvedValue(nextWith({ move_tree: MOVE_TREE, bounds: BOUNDS }));
        await showPuzzle();
    }

    test("Report before an automatic reply keeps only the move already displayed", async () => {
        await showRealPuzzle();
        act(() => realGoban().click(4, 4));
        expect(realGoban().waiting_for_puzzle_reply).toBe(true);
        click("Report");
        await waitFor(() => expect(moves()).toBe("eefe"));
        await submitPuzzleReport({ viewed_moves: [{ x: 4, y: 4, color: "black" }] });
    });

    test("Report keeps the original play and a later retry separate across a board flip", async () => {
        data.set("user", MODERATOR);
        await showRealPuzzle();
        act(() => realGoban().click(8, 8));
        const retry = await screen.findByRole("button", { name: "Try again" });
        click("Report");
        fireEvent.click(retry);
        await play(4, 4);
        await submitPuzzleReport({ viewed_moves: [{ x: 8, y: 8, color: "black" }] });

        click("Report");
        flipHorizontally();
        expect(moves()).toBe("eede");
        await submitPuzzleReport({
            viewed_moves: [
                { x: 4, y: 4, color: "black" },
                { x: 5, y: 4, color: "white" },
            ],
        });
    });

    test("Report keeps off-tree Explore moves and their actual colors after edits and retry", async () => {
        await showRealPuzzle();
        act(() => realGoban().click(6, 6));
        await settle();
        click("Explore answer");
        act(() => {
            realGoban().click(7, 7);
            realGoban().engine.editPlace(7, 6, 2);
        });
        click("Report");
        realGoban().engine.cur_move.player = 1;
        fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
        expect(moves()).toBe("");
        await submitPuzzleReport({
            viewed_moves: [
                { x: 6, y: 6, color: "black" },
                { x: 7, y: 7, color: "white" },
                { x: 7, y: 6, color: "white" },
            ],
        });
    });

    test("Try again goes back to just before the wrong move, after the refutation", async () => {
        await showRealPuzzle();
        await play(4, 4);
        expect(moves()).toBe("eefe");
        // The left arrow takes back the solver's move with the reply to it.
        fireEvent.keyDown(document.body, { keyCode: 37 });
        expect(moves()).toBe("");

        await play(4, 4);
        await play(0, 0);
        expect(moves()).toBe("eefeaaba");
        expect(screen.getByText("Incorrect")).toBeInTheDocument();

        click("Try again");
        expect(moves()).toBe("eefe");
        expect(statusText()).toBe("Keep going!");
        expect(enabledNextButtons()).toHaveLength(0);

        await play(4, 5);
        expectPracticeSolve();
        expect(mockFinishAttempt).toHaveBeenCalledTimes(1);
        expect(mockPostRetry).toHaveBeenCalledTimes(1);
        expect(mockPostRetry).toHaveBeenCalledWith(
            expect.objectContaining({ attemptId: 5, moves: "eefeef" }),
        );
    });

    test("Try again while exploring leaves explore mode, then goes back to just before the wrong move", async () => {
        await showRealPuzzle();
        await play(4, 4);
        await play(8, 8);
        click("Explore answer");
        await play(2, 0);
        expect(moves()).toBe("eefeiica");
        analysis(8, 8);
        expect(realGoban().shownArea).toEqual(WHOLE_BOARD);

        click("Try again");

        expect(aiMessages()).toContain("ai-analyze-unsubscribe");
        expect(queryButton("Stop exploring")).not.toBeInTheDocument();
        expect(moves()).toBe("eefe");
        expect(realGoban().mode).toBe("puzzle");
        expect(realGoban().shownArea).toEqual(BOUNDS);
    });

    test("a move added in explore mode is not a reply after leaving it", async () => {
        await showRealPuzzle();
        await play(6, 6);
        expect(moves()).toBe("gg");

        click("Explore answer");
        await play(7, 7);
        expect(moves()).toBe("gghh");
        analysis(8, 8);
        click("Stop exploring");
        expect(moves()).toBe("gg");
        expect(realGoban().shownArea).toEqual(WHOLE_BOARD);
        // A click on the banner tries again too.
        click("Incorrect");
        expect(moves()).toBe("");
        expect(realGoban().shownArea).toEqual(BOUNDS);

        await play(6, 6);

        expect(moves()).toBe("gg");
        expect(screen.getByText("Incorrect")).toBeInTheDocument();
    });
});

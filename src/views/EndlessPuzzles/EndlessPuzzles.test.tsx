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
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

import { fetchNext, finishAttempt, NextResponse } from "@/lib/endless_puzzles";
import { errorAlerter } from "@/lib/misc";
import * as preferences from "@/lib/preferences";
import { toast } from "@/lib/toast";
import { TransformSettings } from "@/views/Puzzle/PuzzleTransform";
import { EndlessPuzzles } from "./EndlessPuzzles";

jest.mock("@/lib/endless_puzzles", () => ({
    ...jest.requireActual("@/lib/endless_puzzles"),
    fetchNext: jest.fn(),
    finishAttempt: jest.fn(),
    postVote: jest.fn(),
}));

jest.mock("@/lib/misc", () => ({
    ...jest.requireActual("@/lib/misc"),
    errorAlerter: jest.fn(),
}));

jest.mock("@/lib/toast", () => ({ toast: jest.fn() }));
jest.mock("@/lib/sfx", () => ({ sfx: { play: jest.fn() } }));
jest.mock("@/components/Report", () => ({ openReport: jest.fn() }));

type Listener = (...args: unknown[]) => void;

/** A stand-in for goban: it records listeners so a test can send goban's events. */
class MockGoban {
    listeners: { [event: string]: Listener[] } = {};
    engine = {
        cur_move: {
            move_number: 0,
            branches: [],
            correct_answer: false,
            getMoveStringToThisPoint: () => "aa",
            findBranchesWithCorrectAnswer: () => [],
        },
        decodeMoves: (moves: string) => {
            const out = [];
            for (let i = 0; i + 1 < moves.length; i += 2) {
                out.push({ x: moves.charCodeAt(i) - 97, y: moves.charCodeAt(i + 1) - 97 });
            }
            return out;
        },
    };
    on(event: string, listener: Listener) {
        (this.listeners[event] ??= []).push(listener);
    }
    emit(event: string, ...args: unknown[]) {
        (this.listeners[event] ?? []).forEach((listener) => listener(...args));
    }
    setMode() {}
    setCustomMark = jest.fn();
    deleteCustomMark() {}
}

const mockGobans: MockGoban[] = [];

jest.mock("@/lib/GobanController", () => ({
    GobanController: class {
        goban = new MockGoban();
        constructor() {
            mockGobans.push(this.goban);
        }
        destroy() {}
    },
}));

interface MockTabProps {
    title?: string;
    onClick?: () => void;
    children?: React.ReactNode;
}

jest.mock("@/components/GobanView", () => {
    const GobanView = ({ children }: { children: React.ReactNode }) => <div>{children}</div>;
    GobanView.Tab = ({ title, onClick, children }: MockTabProps) =>
        onClick ? <button onClick={onClick}>{title}</button> : <div>{children}</div>;
    return { GobanView };
});

const mockFetchNext = fetchNext as unknown as jest.Mock;
const mockFinishAttempt = finishAttempt as unknown as jest.Mock;

const SIGNED_IN_NEXT = {
    attempt_id: 5,
    rating: 1500,
    deviation: 100,
    puzzle: {
        id: 9,
        revision: 1,
        rating: 1600,
        deviation: 90,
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

function renderPage() {
    return render(
        <MemoryRouter>
            <EndlessPuzzles />
        </MemoryRouter>,
    );
}

function lastGoban(): MockGoban {
    return mockGobans[mockGobans.length - 1];
}

beforeEach(() => {
    mockGobans.length = 0;
    mockFetchNext.mockReset();
    mockFinishAttempt.mockReset();
    (toast as jest.Mock).mockReset();
    (errorAlerter as jest.Mock).mockReset();
    preferences.set("puzzle.randomize.color", true);
    preferences.set("puzzle.randomize.transform", true);
    // Below one half, so no transform applies unless a test says otherwise.
    jest.spyOn(Math, "random").mockReturnValue(0.1);
});

afterEach(() => {
    jest.restoreAllMocks();
});

test("an empty pool shows a message and no error", async () => {
    mockFetchNext.mockResolvedValue({ puzzle: null });

    renderPage();

    expect(await screen.findByText("No puzzles available right now")).toBeInTheDocument();
    expect(errorAlerter).not.toHaveBeenCalled();
});

test("only the first answer is recorded", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "failed", rank: 19 });
    renderPage();
    await screen.findByText("Black to play: kill the marked stones");

    act(() => {
        lastGoban().emit("puzzle-wrong-answer");
        lastGoban().emit("puzzle-correct-answer");
    });

    expect(await screen.findByText("Not solved")).toBeInTheDocument();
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

test("a void result says so and loads the next puzzle", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "void" });
    renderPage();
    await screen.findByText("Black to play: kill the marked stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await waitFor(() => expect(mockFetchNext).toHaveBeenCalledTimes(2));
    expect(toast).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Solved")).not.toBeInTheDocument();
});

test("on a transformed board the goal names the colour on screen", async () => {
    (Math.random as jest.Mock).mockReturnValue(0.9);
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockResolvedValue({ outcome: "solved" });
    renderPage();
    await screen.findByText("White to play: kill the marked stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    await screen.findByText("Solved");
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
    await screen.findByText("Black to play: kill the marked stones");

    act(() => {
        lastGoban().emit("puzzle-correct-answer");
    });

    expect(await screen.findByText("Next")).toBeInTheDocument();
    expect(errorAlerter).toHaveBeenCalledTimes(1);
});

test("when the result is not recorded, Report is offered but not voting", async () => {
    mockFetchNext.mockResolvedValue(SIGNED_IN_NEXT);
    mockFinishAttempt.mockRejectedValue(new Error("down"));
    renderPage();
    await screen.findByText("Black to play: kill the marked stones");

    act(() => {
        lastGoban().emit("puzzle-wrong-answer");
    });

    expect(await screen.findByText("Report")).toBeInTheDocument();
    expect(screen.queryByTitle("Good puzzle")).not.toBeInTheDocument();
    expect(screen.queryByTitle("Bad puzzle")).not.toBeInTheDocument();
});

test("the target and rival stones are marked again on every move shown", async () => {
    const puzzle = SIGNED_IN_NEXT.puzzle;
    mockFetchNext.mockResolvedValue({
        ...SIGNED_IN_NEXT,
        puzzle: { ...puzzle, content: { ...puzzle.content, goal: "race", rival: "cc" } },
    });
    renderPage();
    await screen.findByText("Black to play: win the capturing race");

    act(() => {
        lastGoban().emit("cur_move", { move_number: 1 });
    });

    expect(lastGoban().setCustomMark).toHaveBeenCalledWith(3, 3, "triangle", true);
    expect(lastGoban().setCustomMark).toHaveBeenCalledWith(2, 2, "square", true);
});

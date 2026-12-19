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

import type { GobanRenderer } from "goban";
import * as data from "@/lib/data";
import { ai_socket } from "@/lib/sockets";
import { ExploreAnalysis, ExploreState } from "./ExploreAnalysis";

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
    clearAnalysis: jest.fn(),
}));

type Listener = () => void;

const mockSendPromise = ai_socket.sendPromise as unknown as jest.Mock;
const channels = ai_socket as unknown as { emit(channel: string, data: unknown): void };

/** A position on a 2x2 board, with one stone at the `stone`th point. */
function position(stone: number) {
    const board = [0, 1].map((y) => [0, 1].map((x) => (y * 2 + x === stone ? 1 : 0)));
    return {
        move_number: 1,
        parent: null,
        state: { board, player: 2, black_prisoners: 0, white_prisoners: 0 },
        clearAIMarks() {},
        toJGOFMove: () => ({ x: 0, y: 0 }),
    };
}

const A = position(0);
const B = position(1);
const boardString = (pos: typeof A) => pos.state.board.flat().join("");

class MockGoban {
    listeners: Listener[] = [];
    engine = {
        cur_move: A,
        move_tree: { traverse() {} },
        rules: "japanese",
        komi: 0,
        width: 2,
        height: 2,
    };
    on(_event: string, listener: Listener) {
        this.listeners.push(listener);
    }
    off(_event: string, listener: Listener) {
        this.listeners = this.listeners.filter((l) => l !== listener);
    }
    setHeatmap() {}
    setColoredCircles() {}
    setBounds() {}
    redraw() {}
}

/** The searches asked for: the position of each, and a function that settles it. */
let searches: Array<{
    board_string: string;
    resolve: (value: unknown) => void;
    reject: (error: unknown) => void;
}>;
let goban: MockGoban;
let states: ExploreState[];
let analysis: ExploreAnalysis;

beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    searches = [];
    mockSendPromise
        .mockReset()
        .mockImplementation(
            (_command: string, { board_string }: { board_string: string }) =>
                new Promise((resolve, reject) => searches.push({ board_string, resolve, reject })),
        );
    goban = new MockGoban();
    states = [];
    analysis = new ExploreAnalysis(goban as unknown as GobanRenderer, "key", undefined, (state) =>
        states.push(state),
    );
});

afterEach(() => {
    analysis.stop();
    jest.useRealTimers();
    jest.restoreAllMocks();
});

/** Shows `pos` on the board and waits for the request it may send. */
async function goTo(pos: typeof A) {
    goban.engine.cur_move = pos;
    goban.listeners.forEach((listener) => listener());
    await jest.advanceTimersByTimeAsync(100);
}

/** Sends the analysis of `pos` on the channel. */
function sendAnalysis(pos: typeof A, intermediate: boolean) {
    const channel_id = mockSendPromise.mock.calls[0][1].channel_id as string;
    channels.emit(channel_id, {
        board_string: boardString(pos),
        intermediate,
        final: !intermediate,
        analysis: { score: 0, win_rate: 0.5, branches: [] },
    });
}

const requested = () => searches.map((s) => s.board_string);

test("a position whose search was canceled is searched again when the board shows it again", async () => {
    expect(requested()).toEqual([boardString(A)]);
    await goTo(B);
    searches[0].reject(new Error("No data"));
    await jest.advanceTimersByTimeAsync(0);

    await goTo(A);

    expect(requested()).toEqual([boardString(A), boardString(B), boardString(A)]);
    expect(states[states.length - 1]).toEqual({ status: "analyzing" });
});

test("a search canceled while the board is back at its position is asked again", async () => {
    await goTo(B);
    await goTo(A);
    expect(requested()).toEqual([boardString(A), boardString(B)]);

    searches[0].reject(new Error("No data"));
    await jest.advanceTimersByTimeAsync(0);

    expect(requested()).toEqual([boardString(A), boardString(B), boardString(A)]);
});

test("a position with only an intermediate result is searched again on a later visit", async () => {
    sendAnalysis(A, true);
    await goTo(B);
    searches[0].reject(new Error("No data"));
    await jest.advanceTimersByTimeAsync(0);

    await goTo(A);

    expect(requested()).toEqual([boardString(A), boardString(B), boardString(A)]);
});

test("a failed search is asked again on a later visit", async () => {
    searches[0].reject(new Error("busy"));
    await jest.advanceTimersByTimeAsync(0);
    expect(states[states.length - 1]).toEqual({ status: "failed" });
    await goTo(B);

    await goTo(A);

    expect(requested()).toEqual([boardString(A), boardString(B), boardString(A)]);
    expect(states[states.length - 1]).toEqual({ status: "analyzing" });
});

test("a position with a final result, or a search in progress, is not searched again", async () => {
    sendAnalysis(A, false);
    searches[0].resolve({});
    await goTo(B);
    await goTo(A);
    await goTo(B);

    expect(requested()).toEqual([boardString(A), boardString(B)]);
});

test("a refused search fails and is not asked again while the board stays at its position", async () => {
    searches[0].resolve(null);
    await jest.advanceTimersByTimeAsync(1000);

    expect(requested()).toEqual([boardString(A)]);
    expect(states[states.length - 1]).toEqual({ status: "failed" });
});

test("a search refused after the board came back to its position is asked once more", async () => {
    await goTo(B);
    await goTo(A);
    searches[0].resolve(null);
    await jest.advanceTimersByTimeAsync(0);
    expect(requested()).toEqual([boardString(A), boardString(B), boardString(A)]);

    searches[2].resolve(null);
    await jest.advanceTimersByTimeAsync(1000);

    expect(requested()).toEqual([boardString(A), boardString(B), boardString(A)]);
    expect(states[states.length - 1]).toEqual({ status: "failed" });
});

test("a refused search is asked again after the user signs in", async () => {
    searches[0].resolve(null);
    await jest.advanceTimersByTimeAsync(0);
    expect(requested()).toEqual([boardString(A)]);

    data.set("config.user_jwt", "signed-in");
    await jest.advanceTimersByTimeAsync(0);

    expect(requested()).toEqual([boardString(A), boardString(A)]);
    expect(states[states.length - 1]).toEqual({ status: "analyzing" });
});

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

import { EventEmitter } from "eventemitter3";
import type { GobanRenderer } from "goban";
import * as data from "@/lib/data";
import { ai_socket } from "@/lib/sockets";
import { ExploreAnalysis } from "./ExploreAnalysis";

jest.mock("@/lib/sockets", () => {
    const { EventEmitter: MockEventEmitter } = jest.requireActual("eventemitter3");
    const ai_socket = Object.assign(new MockEventEmitter(), {
        connected: true,
        send: jest.fn(),
        sendPromise: jest.fn(),
    });
    return { ...jest.requireActual("@/lib/sockets"), ai_socket };
});

const socket = ai_socket as unknown as EventEmitter & { send: jest.Mock; sendPromise: jest.Mock };

/** A position whose board string is `id`. */
const position = (id: number) => ({
    move_number: 1,
    state: { board: [[id]], player: 2 },
    clearAIMarks() {},
});

const mockGoban = () =>
    Object.assign(new EventEmitter(), {
        engine: { cur_move: position(1), move_tree: { traverse() {} }, width: 1, height: 1 },
        setHeatmap() {},
        setColoredCircles() {},
        redraw() {},
    });

/** The positions asked for, and the functions that settle each request. */
let requested: string[];
let replies: Array<{ resolve: (value: unknown) => void; reject: (error: Error) => void }>;
let goban: ReturnType<typeof mockGoban>;
let onState: jest.Mock;
let analysis: ExploreAnalysis;
let channel_id: string;

beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, "error").mockImplementation(() => undefined);
    requested = [];
    replies = [];
    socket.send.mockReset();
    socket.sendPromise.mockReset().mockImplementation((_command, { board_string }) => {
        requested.push(board_string);
        return new Promise((resolve, reject) => replies.push({ resolve, reject }));
    });
    goban = mockGoban();
    onState = jest.fn();
    analysis = new ExploreAnalysis(goban as unknown as GobanRenderer, "key", undefined, onState);
    channel_id = socket.send.mock.calls[0][1].channel_id;
});

afterEach(() => {
    analysis.stop();
    jest.useRealTimers();
    jest.restoreAllMocks();
});

const settle = () => jest.advanceTimersByTimeAsync(1000);
const status = () => onState.mock.lastCall[0].status;

async function goTo(id: number) {
    goban.engine.cur_move = position(id);
    goban.emit("cur_move");
    await settle();
}

function sendResult(id: number, intermediate: boolean) {
    const result = { score: 0, win_rate: 0.5, branches: [] };
    socket.emit(channel_id, { board_string: `${id}`, intermediate, analysis: result });
}

test("a final result is kept and not asked for again", async () => {
    sendResult(1, false);
    replies[0].resolve({});
    await goTo(2);
    await goTo(1);
    expect(requested).toEqual(["1", "2"]);
    expect(status()).toBe("ready");
});

test("a position with only an intermediate result is asked for again on a later visit", async () => {
    sendResult(1, true);
    await goTo(2);
    await goTo(1);
    expect(requested).toEqual(["1", "2", "1"]);
});

test("a late reply to an older request does not disturb the current one", async () => {
    await goTo(2);
    await goTo(1);
    replies[0].reject(new Error("No data"));
    await settle();
    expect(status()).toBe("analyzing");

    await goTo(1);
    expect(requested).toEqual(["1", "2", "1"]);

    sendResult(2, false);
    await goTo(2);
    expect(requested).toEqual(["1", "2", "1"]);
    expect(status()).toBe("ready");
});

test.each([
    ["refused", () => replies[0].resolve(null)],
    ["failed", () => replies[0].reject(new Error("busy"))],
])("a %s position is asked for again only on a later visit", async (_name, end) => {
    end();
    await settle();
    expect(requested).toEqual(["1"]);
    expect(status()).toBe("failed");

    await goTo(2);
    await goTo(1);
    expect(requested).toEqual(["1", "2", "1"]);
    expect(status()).toBe("analyzing");
});

test("a new token subscribes and asks for a refused position again", async () => {
    replies[0].resolve(null);
    await settle();
    socket.send.mockClear();
    data.set("config.user_jwt", "new");
    await settle();
    expect(socket.send).toHaveBeenCalledWith("ai-analyze-subscribe", { channel_id });
    expect(requested).toEqual(["1", "1"]);
    expect(status()).toBe("analyzing");
});

test("a reconnect asks again for a position whose request was lost or refused", async () => {
    socket.emit("disconnect");
    socket.emit("connect");
    await settle();
    expect(requested).toEqual(["1", "1"]);

    replies[1].resolve(null);
    await settle();
    socket.emit("disconnect");
    socket.emit("connect");
    await settle();
    expect(requested).toEqual(["1", "1", "1"]);
    expect(status()).toBe("analyzing");
});

test("stop unsubscribes and reports nothing more", async () => {
    analysis.stop();
    onState.mockClear();
    expect(socket.send).toHaveBeenLastCalledWith("ai-analyze-unsubscribe", { channel_id });
    expect([...socket.eventNames(), ...goban.eventNames()]).toEqual([]);

    replies[0].resolve(null);
    await settle();
    expect(onState).not.toHaveBeenCalled();
});

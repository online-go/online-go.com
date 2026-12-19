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

import { GobanBounds, GobanRenderer, JGOFMove, MoveTree } from "goban";
import * as data from "@/lib/data";
import { ai_socket } from "@/lib/sockets";
import { uuid } from "@/lib/misc";
import {
    clearAnalysis,
    drawAnalysis,
    PositionAnalysisData,
    stringifyBoardState,
} from "@/components/AIReview/positionAnalysis";

/**
 * - `analyzing`: no analysis of the position on the board has arrived yet.
 * - `ready`: the analysis of the position is drawn.
 * - `disconnected`: the AI server is not connected.
 * - `failed`: the AI server did not analyze the position.
 */
export type ExploreStatus = "analyzing" | "ready" | "disconnected" | "failed";

export interface ExploreState {
    status: ExploreStatus;
}

type ChannelListener = (data: PositionAnalysisData | null) => void;

/** The AI socket's channel events, which its event types do not name. */
const channels = ai_socket as unknown as {
    on(channel_id: string, listener: ChannelListener): void;
    off(channel_id: string, listener: ChannelListener): void;
};

/** Waits this long after a move before asking for its analysis, so stepping through moves asks once. */
const REQUEST_DELAY_MS = 50;

/** The bounds that show all of a `width` x `height` board. */
export function wholeBoard({ width, height }: { width: number; height: number }): GobanBounds {
    return { top: 0, left: 0, bottom: height - 1, right: width - 1 };
}

function outside(bounds: GobanBounds, { x, y }: JGOFMove): boolean {
    return x < bounds.left || x > bounds.right || y < bounds.top || y > bounds.bottom;
}

/**
 * The AI analysis of the position on an endless puzzle board, for the player to explore
 * the answer. It analyzes every position the board shows with `ai-analyze-position` and
 * draws the result, until `stop`.
 */
export class ExploreAnalysis {
    private readonly channel_id: string;
    private readonly cache = new Map<string, PositionAnalysisData>();
    /** The newest request, until it settles. Replies to older ones do not change the state. */
    private live: { board_string: string } | null = null;
    /** The AI server did not analyze the position on the board. */
    private failed = false;
    private request_timer: ReturnType<typeof setTimeout> | null = null;
    private frame: number | null = null;
    private stopped = false;
    /** The board shows all of the board, not the zoomed area. */
    private zoomed_out = false;

    /**
     * @param bounds The area shown when the board is zoomed, or undefined. When the AI's
     *   final choice (the blue move) for a position is outside this area, the board shows
     *   all of the board, and stays so for later positions.
     * @param onState Called each time the state changes.
     * @param onZoomOut Called when the board zooms out to all of the board.
     */
    constructor(
        private readonly goban: GobanRenderer,
        channelKey: string,
        private bounds: GobanBounds | undefined,
        private readonly onState: (state: ExploreState) => void,
        private readonly onZoomOut: () => void = () => {},
    ) {
        this.channel_id = `ai-position-analysis-stream-endless-${channelKey}-${uuid()}`;
        channels.on(this.channel_id, this.onData);
        ai_socket.on("connect", this.onAuthenticate);
        ai_socket.on("disconnect", this.onDisconnect);
        goban.on("cur_move", this.onMove);
        data.watch("config.user_jwt", this.onAuthenticate, false, true);

        this.subscribe();
        this.show();
    }

    /**
     * Changes the area shown when the board is zoomed, after the board was set to show
     * it, or to show all of the board when `bounds` is undefined.
     */
    setZoomArea(bounds: GobanBounds | undefined): void {
        this.bounds = bounds;
        this.zoomed_out = false;
        this.show();
    }

    /** Stops the analysis and removes it from the board. */
    stop(): void {
        if (this.stopped) {
            return;
        }
        this.stopped = true;
        this.live = null;
        if (this.request_timer !== null) {
            clearTimeout(this.request_timer);
        }
        if (this.frame !== null) {
            cancelAnimationFrame(this.frame);
        }
        channels.off(this.channel_id, this.onData);
        ai_socket.off("connect", this.onAuthenticate);
        ai_socket.off("disconnect", this.onDisconnect);
        this.goban.off("cur_move", this.onMove);
        data.unwatch("config.user_jwt", this.onAuthenticate);
        if (ai_socket.connected) {
            ai_socket.send("ai-analyze-unsubscribe", { channel_id: this.channel_id });
        }

        this.goban.engine.move_tree.traverse((node: MoveTree) => node.clearAIMarks());
        this.goban.setHeatmap(undefined, true);
        this.goban.setColoredCircles(undefined, true);
        this.goban.redraw(true);
    }

    private subscribe(): void {
        if (ai_socket.connected) {
            ai_socket.send("ai-analyze-subscribe", { channel_id: this.channel_id });
            this.request();
        }
    }

    /**
     * The AI socket sends the user's token when it connects and when the token changes. The
     * server refuses subscriptions and searches until it has verified the token, so wait a
     * frame before sending them.
     */
    private onAuthenticate = (): void => {
        requestAnimationFrame(() => {
            if (!this.stopped) {
                this.failed = false;
                this.subscribe();
                this.show();
            }
        });
    };

    private onDisconnect = (): void => {
        // The socket never settles a request whose connection closed.
        this.live = null;
        this.show();
    };

    private onMove = (): void => {
        this.failed = false;
        // Goban redraws the marks of the move after this event, so draw on the next frame.
        if (this.frame === null) {
            this.frame = requestAnimationFrame(() => {
                this.frame = null;
                this.show();
            });
        }
        if (this.request_timer !== null) {
            clearTimeout(this.request_timer);
        }
        this.request_timer = setTimeout(() => {
            this.request_timer = null;
            this.request();
        }, REQUEST_DELAY_MS);
    };

    private onData = (data: PositionAnalysisData | null): void => {
        if (!data?.analysis) {
            return;
        }
        this.cache.set(data.board_string, data);
        if (this.isShown(data.board_string)) {
            this.show();
        }
    };

    private isShown(board_string: string): boolean {
        return board_string === stringifyBoardState(this.goban.engine.cur_move);
    }

    /**
     * Asks for the analysis of the position on the board, unless its final analysis is known
     * or the live request is for it.
     */
    private request(): void {
        if (!ai_socket.connected) {
            return;
        }
        const engine = this.goban.engine;
        let move = engine.cur_move;
        const board_string = stringifyBoardState(move);
        const known = this.cache.get(board_string);
        if ((known && !known.intermediate) || this.live?.board_string === board_string) {
            return;
        }
        const request = { board_string };
        this.live = request;

        /* Like the AI demo review: the position up to 2 moves back, and the moves from
         * there, so the AI does not suggest a move that repeats the board. */
        const moves: JGOFMove[] = [];
        if (move.move_number > 2) {
            for (let i = 0; i < 2 && move.parent; i++) {
                moves.unshift(move.toJGOFMove());
                move = move.parent;
            }
        }

        ai_socket
            .sendPromise("ai-analyze-position", {
                uuid: uuid(),
                channel_id: this.channel_id,
                rules: engine.rules,
                black_prisoners: move.state.black_prisoners || 0,
                white_prisoners: move.state.white_prisoners || 0,
                komi: engine.komi || 0,
                board: move.state.board,
                board_string,
                player: move.state.player,
                moves,
            })
            .catch((error: unknown) => console.error("ai-analyze-position error", error))
            .finally(() => {
                if (this.live !== request) {
                    return;
                }
                this.live = null;
                // The results come on the channel, before this reply. A refusal has no results.
                if (this.isShown(board_string) && !this.cache.has(board_string)) {
                    this.failed = true;
                    this.show();
                }
            });
    }

    /** Draws what is known about the position on the board and reports the state. */
    private show(): void {
        const goban = this.goban;
        const cur_move = goban.engine.cur_move;
        const data = this.cache.get(stringifyBoardState(cur_move));

        cur_move.clearAIMarks();
        clearAnalysis(goban);
        if (!data) {
            goban.redraw(true);
            this.onState({
                status: !ai_socket.connected
                    ? "disconnected"
                    : this.failed
                      ? "failed"
                      : "analyzing",
            });
            return;
        }

        if (this.bounds && !this.zoomed_out && !data.intermediate) {
            const blue = data.analysis.branches[0]?.moves[0];
            if (blue && blue.x >= 0 && outside(this.bounds, blue)) {
                this.zoomed_out = true;
                goban.setBounds(wholeBoard(goban.engine));
                this.onZoomOut();
            }
        }
        drawAnalysis(goban, data, cur_move.state.player);
        this.onState({ status: "ready" });
    }
}

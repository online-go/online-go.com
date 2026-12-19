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
    /** Positions with a search in progress on this connection. */
    private readonly searching = new Set<string>();
    /** Positions the board showed again while their search was in progress. */
    private readonly asked_again = new Set<string>();
    private readonly failed = new Set<string>();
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
        ai_socket.on("connect", this.onConnect);
        ai_socket.on("disconnect", this.onDisconnect);
        goban.on("cur_move", this.onMove);
        data.watch("config.user_jwt", this.onSignIn, false, true);

        if (ai_socket.connected) {
            this.subscribe();
        }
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
        if (this.request_timer !== null) {
            clearTimeout(this.request_timer);
        }
        if (this.frame !== null) {
            cancelAnimationFrame(this.frame);
        }
        channels.off(this.channel_id, this.onData);
        ai_socket.off("connect", this.onConnect);
        ai_socket.off("disconnect", this.onDisconnect);
        this.goban.off("cur_move", this.onMove);
        data.unwatch("config.user_jwt", this.onSignIn);
        if (ai_socket.connected) {
            ai_socket.send("ai-analyze-unsubscribe", { channel_id: this.channel_id });
        }

        this.goban.engine.move_tree.traverse((node: MoveTree) => node.clearAIMarks());
        this.goban.setHeatmap(undefined, true);
        this.goban.setColoredCircles(undefined, true);
        this.goban.redraw(true);
    }

    private subscribe(): void {
        ai_socket.send("ai-analyze-subscribe", { channel_id: this.channel_id });
        this.request();
    }

    private onConnect = (): void => {
        this.searching.clear();
        this.asked_again.clear();
        this.failed.clear();
        // The socket authenticates on connect; subscribe after that.
        requestAnimationFrame(() => {
            if (!this.stopped) {
                this.subscribe();
                this.show();
            }
        });
    };

    /**
     * The AI socket authenticates again when the user's token changes. A search refused
     * before that, such as one sent as a guest while the page signed in, can now succeed.
     */
    private onSignIn = (): void => {
        if (this.stopped) {
            return;
        }
        this.failed.clear();
        this.request();
        this.show();
    };

    private onDisconnect = (): void => {
        this.show();
    };

    private onMove = (): void => {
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
        if (this.stopped || !data?.analysis) {
            return;
        }
        this.cache.set(data.board_string, data);
        if (data.board_string === stringifyBoardState(this.goban.engine.cur_move)) {
            this.show();
        }
    };

    /**
     * Asks for the analysis of the position on the board, unless its final analysis is known
     * or a search of it is in progress.
     */
    private request(): void {
        if (this.stopped || !ai_socket.connected) {
            return;
        }
        const engine = this.goban.engine;
        let move = engine.cur_move;
        const board_string = stringifyBoardState(move);
        const known = this.cache.get(board_string);
        if (known && !known.intermediate) {
            return;
        }
        if (this.searching.has(board_string)) {
            this.asked_again.add(board_string);
            return;
        }
        this.searching.add(board_string);
        if (this.failed.delete(board_string)) {
            this.show();
        }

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
            .then((response: PositionAnalysisData | null | undefined) => {
                this.searching.delete(board_string);
                if (response?.analysis) {
                    this.onData({ ...response, board_string });
                } else {
                    // The server refused the position, for example for a guest.
                    this.fail(board_string);
                }
                this.askAgainIfShown(board_string);
            })
            .catch((error: unknown) => {
                // The server cancels a search when this connection asks for another position.
                this.searching.delete(board_string);
                console.error("ai-analyze-position error", error);
                this.fail(board_string);
                this.askAgainIfShown(board_string);
            });
    }

    /**
     * Asks again for a position the board showed again while its search was in progress,
     * if the board still shows it. Each visit gives at most one more request.
     */
    private askAgainIfShown(board_string: string): void {
        if (
            this.asked_again.delete(board_string) &&
            !this.stopped &&
            board_string === stringifyBoardState(this.goban.engine.cur_move)
        ) {
            this.request();
        }
    }

    private fail(board_string: string): void {
        if (this.stopped || this.cache.has(board_string)) {
            return;
        }
        this.failed.add(board_string);
        this.show();
    }

    /** Draws what is known about the position on the board and reports the state. */
    private show(): void {
        if (this.stopped) {
            return;
        }
        const goban = this.goban;
        const cur_move = goban.engine.cur_move;
        const board_string = stringifyBoardState(cur_move);
        const data = this.cache.get(board_string);

        cur_move.clearAIMarks();
        clearAnalysis(goban);
        if (!data) {
            goban.redraw(true);
            this.onState({
                status: !ai_socket.connected
                    ? "disconnected"
                    : this.failed.has(board_string)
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

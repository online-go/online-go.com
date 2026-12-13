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
import { Link } from "react-router-dom";
import { ChatLine } from "@/components/Chat";
import { GameChatLine } from "@/components/Chat/GameChatLine";
import { ChatDateLine } from "@/components/Chat/ChatDateLine";
import { GameChatMoveNumber } from "@/components/Chat/GameChatMoveNumber";
import { LineText } from "@/components/misc-ui";
import { TabCompleteInput } from "@/components/TabCompleteInput";
import { sanitizeMessage } from "@/lib/misc";
import { ChatUserList } from "@/components/ChatUserList";
import { Player } from "@/components/Player";
import {
    chat_manager,
    ChatChannelProxy,
    ChatMessage,
    type ChatSystemLink,
    type ChatViewingPosition,
} from "@/lib/chat_manager";
import * as data from "@/lib/data";
import { useUser } from "@/lib/hooks";
import { usePreference } from "@/lib/preferences";
import { profanity_filter } from "@/lib/profanity_filter";
import type { GobanController } from "@/lib/GobanController";
import { interpolate, moment, pgettext } from "@/lib/translate";
import { protocol, type Goban } from "goban";
import type {
    KibitzRoomSummary,
    KibitzStreamItem,
    KibitzStreamItemSource,
    KibitzVariationSummary,
    KibitzWatchedGame,
} from "@/models/kibitz";
import { formatVariationBranchLabel, formatVariationLengthLabel } from "./kibitzVariationQuickList";
import { KibitzVariationSwatch } from "./KibitzVariationSwatch";
import { kibitzTelemetry } from "./kibitzTelemetry";
import { getVisibleKibitzStreamItems } from "./kibitzVisibleStreamItems";
import { boardKey, gobanBoardKey, isReviewBoard } from "./kibitzBoardRef";
import {
    formatWatchedGameLabel,
    watchedGameChatLabel,
    watchedGameChatLink,
} from "./kibitzWatchedGameChat";
import { boardChatLabel } from "./kibitzReviewBoard";
import "./KibitzChatPanel.css";
import "@/components/Chat/ChatLog.css";

type ChatTab = "room" | "game";

type PaneEntry =
    | {
          kind: "chat";
          key: string;
          createdAt: number;
          line: ChatMessage;
          source: KibitzStreamItemSource;
          // For game-chat entries this is the goban channel ("main" or
          // "spectator"); rendered as an extra class on the wrapper so the
          // CSS can color spectator chat differently from player chat,
          // matching GameChat.css's .chat-line.spectator rule.
          gobanChannel?: string;
          gobanLine?: protocol.GameChatLine;
          gameId?: number;
          position?: { game_id: number; move_number: number };
          viewingPosition?: ChatViewingPosition;
          routineSystem?: boolean;
          systemLinkLabel?: (link: ChatSystemLink) => string | undefined;
      }
    | {
          kind: "variation";
          key: string;
          createdAt: number;
          item: KibitzStreamItem;
      };

export interface KibitzChatPanelProps {
    room: KibitzRoomSummary;
    items: KibitzStreamItem[];
    getHistoryGame?: (gameId: number) => KibitzWatchedGame | undefined;
    variations: KibitzVariationSummary[];
    onOpenVariation: (variationId: string, focusVariation?: boolean) => void;
    onOpenChatMove?: (gameId: number, moveNumber: number) => void;
    onOpenChatVariation?: (variation: KibitzVariationSummary) => void;
    viewingBoard?: { goban: Goban; gameId: number; variationName?: string; isVariation: boolean };
    /** Live game controller whose chat_log feeds the Game tab. */
    gameController: GobanController | null;
    coordinateGoban?: Goban | null;
    /** Move-tree line colour of each variation that is on the board, by id. */
    variationColorIndexes: Record<string, number>;
    /** Whether the people column is switched on, from the action bar. */
    showPeople: boolean;
    /** Portrait only: which chat to show. The panel renders no tab strip when
     *  this is set, because the tab bar switches between the two instead. */
    mode?: ChatTab;
    /** False while the pane holding this panel is hidden. A hidden pane
     *  measures as zero, so the log cannot be scrolled to the latest line
     *  until it is shown again. */
    visible?: boolean;
    /** Reports the unread state of both chats so the tab bar can show a dot
     *  on the chat that is not on screen. */
    onUnreadChange?: (unread: { room: boolean; game: boolean }) => void;
    /** Opens the create-room flow. Shown with the invitation in an empty
     *  preset room; left out for readers who cannot create a room. */
    onCreateRoom?: () => void;
}

/** Below this the log has no room to share, so the people list is not shown
 *  as a column even when it is switched on. A Kibitz sidebar is about 400px
 *  wide on a 1366px screen and 409px on a 1600px one, so the threshold has to
 *  sit below that: the People action is the only route to the room's people
 *  list, and above 22rem the 10rem list still leaves the log about 240px. */
const PEOPLE_COLUMN_MIN_REM = 22;

const DEFAULT_TAB: ChatTab = "room";

function readTab(): ChatTab {
    return data.get("kibitz.chat_tab", DEFAULT_TAB);
}

// Goban chat lines come off goban.chat_log (fed by game-server / Scylla).
// Kibitz users are functionally spectators of the watched game, so we
// surface both player ("main") and spectator chat. Malkovich is a
// player-only side channel and is hidden while the game is live; once the
// game ends, Kibitz may surface it in the transcript. Shadowban is per-user.
export function createChatLineFromGobanLine(
    roomChannel: string,
    line: protocol.GameChatLine,
    includeMalkovich: boolean,
): PaneEntry | null {
    if (
        line.channel !== "main" &&
        line.channel !== "spectator" &&
        !(includeMalkovich && line.channel === "malkovich")
    ) {
        return null;
    }
    const body = line.body;
    const text =
        typeof body === "string"
            ? body
            : body.type === "analysis"
              ? (body.name ?? "Analysis")
              : "Review";
    return {
        kind: "chat",
        key: `goban-${line.channel}-${line.chat_id}`,
        createdAt: line.date * 1000,
        source: "game-chat",
        gobanChannel: line.channel,
        gobanLine: line,
        line: {
            channel: roomChannel,
            username: line.username ?? "",
            id: line.player_id,
            ranking: 0,
            professional: false,
            ui_class: "",
            country: undefined,
            system: false,
            message: {
                i: line.chat_id,
                t: line.date,
                m: text,
            },
        },
    };
}

function buildGobanGameEntries(
    roomChannel: string,
    chatLog: protocol.GameChatLine[] | undefined,
    includeMalkovich: boolean,
): PaneEntry[] {
    if (!chatLog) {
        return [];
    }

    const entries: PaneEntry[] = [];

    for (const line of chatLog) {
        const entry = createChatLineFromGobanLine(roomChannel, line, includeMalkovich);
        if (entry) {
            entries.push(entry);
        }
    }

    return entries.sort(sortEntries);
}

function appendGobanGameEntry(
    current: PaneEntry[],
    roomChannel: string,
    line: protocol.GameChatLine,
    includeMalkovich: boolean,
): PaneEntry[] {
    const entry = createChatLineFromGobanLine(roomChannel, line, includeMalkovich);
    if (!entry) {
        return current;
    }

    if (current.some((candidate) => candidate.key === entry.key)) {
        return current;
    }

    return [...current, entry].sort(sortEntries);
}

function createChatLineFromItem(
    room: KibitzRoomSummary,
    item: KibitzStreamItem,
    source: KibitzStreamItemSource,
    getHistoryGame?: KibitzChatPanelProps["getHistoryGame"],
    hideRanks = false,
): PaneEntry | null {
    if (!item.author && item.type !== "system" && item.type !== "proposal_result") {
        return null;
    }

    const match = getHistoryGame && watchedGameChatLink(item);
    const label =
        match && watchedGameChatLabel(item, match.link, getHistoryGame?.(match.gameId), hideRanks);
    const links = item.links?.length ? item.links : match && label ? [match.link] : undefined;
    const gameId =
        item.type === "chat" &&
        typeof item.game_id === "number" &&
        Number.isSafeInteger(item.game_id) &&
        item.game_id > 0
            ? item.game_id
            : undefined;

    return {
        kind: "chat",
        key: item.id,
        systemLinkLabel:
            match && label ? (link) => (link === match.link ? label : undefined) : undefined,
        createdAt: item.created_at,
        source,
        routineSystem: item.type === "system" && source !== "game-chat",
        viewingPosition: item.type === "chat" ? item.viewing_position : undefined,
        gameId,
        position:
            gameId !== undefined &&
            typeof item.move_number === "number" &&
            Number.isSafeInteger(item.move_number) &&
            item.move_number >= 0
                ? { game_id: gameId, move_number: item.move_number }
                : undefined,
        line: {
            channel: room.channel,
            username: item.author?.username ?? "system",
            id: item.author?.id ?? -1,
            ranking: item.author?.ranking ?? 0,
            professional: item.author?.professional ?? false,
            ui_class: item.author?.ui_class ?? "",
            country: item.author?.country,
            system: item.type !== "chat",
            message: {
                i: item.id,
                t: Math.floor(item.created_at / 1000),
                // A system line with links keeps its typed body so ChatLine can
                // render them; everything else stays plain text.
                m:
                    item.type === "system" && links?.length
                        ? { type: "system", text: item.text, links }
                        : item.text,
            },
        },
    };
}

function sortEntries(left: PaneEntry, right: PaneEntry): number {
    if (left.createdAt === right.createdAt) {
        return left.key.localeCompare(right.key);
    }

    return left.createdAt - right.createdAt;
}

function isAtBottom(container: HTMLDivElement | null): boolean {
    if (!container) {
        return true;
    }

    return container.scrollHeight - container.scrollTop - 10 < container.clientHeight;
}

/** A preset room that nobody but the reader is watching. */
export function isEmptyPresetRoom(room: KibitzRoomSummary): boolean {
    return room.kind === "preset" && room.viewer_count <= 1;
}

export function KibitzChatPanel({
    room,
    items,
    getHistoryGame,
    variations,
    onOpenVariation,
    onOpenChatMove,
    onOpenChatVariation,
    viewingBoard,
    gameController,
    coordinateGoban,
    variationColorIndexes,
    showPeople,
    mode,
    visible,
    onUnreadChange,
    onCreateRoom,
}: KibitzChatPanelProps): React.ReactElement {
    const user = useUser();
    const [hideRanks] = usePreference("hide-ranks");
    const chatDisabled = user.anonymous || !user.email_validated;
    // The watched-game's GobanController is passed in by KibitzInner. The
    // game tab reads chat off goban.chat_log (which is fed by game-server
    // via Scylla — the real game chat path). chat_manager.join("game-X")
    // would join an unrelated comm-server Redis channel and stay empty.
    const watchedController = gameController;
    const gameChatReady = Boolean(
        watchedController &&
        !watchedController.destroyed &&
        !watchedController.goban.destroyed &&
        boardKey(room.current_game) != null &&
        gobanBoardKey(watchedController.goban) === boardKey(room.current_game),
    );
    const roomScrollRef = React.useRef<HTMLDivElement | null>(null);
    const gameScrollRef = React.useRef<HTMLDivElement | null>(null);
    const [roomProxy, setRoomProxy] = React.useState<ChatChannelProxy | null>(null);
    const [, refresh] = React.useState(0);
    const [gobanGameEntries, setGobanGameEntries] = React.useState<PaneEntry[]>([]);
    const gobanGameEntryKeysRef = React.useRef<Set<string>>(new Set());
    const [internalTab, setTab] = React.useState<ChatTab>(readTab);
    const tab: ChatTab = mode ?? internalTab;
    const bodyRef = React.useRef<HTMLDivElement | null>(null);
    const [hasRoomForPeople, setHasRoomForPeople] = React.useState(false);
    const [roomFollowLatest, setRoomFollowLatest] = React.useState(true);
    const [gameFollowLatest, setGameFollowLatest] = React.useState(true);
    const [roomUnread, setRoomUnread] = React.useState(false);
    const [gameUnread, setGameUnread] = React.useState(false);
    const roomChannel = room.channel;
    const includeMalkovich = room.current_game?.live === false;
    const roomPreviousEntryCountRef = React.useRef(0);
    const gamePreviousEntryCountRef = React.useRef(0);
    // Read by the resize observer, which must not re-subscribe on every
    // change of the two flags.
    const followLatestRef = React.useRef({ room: roomFollowLatest, game: gameFollowLatest });
    followLatestRef.current = { room: roomFollowLatest, game: gameFollowLatest };
    // Where each log was last pinned to its latest line. Scroll events arrive a
    // frame late, so one caused by a pin can land after more history has
    // rendered and look like the reader scrolled up. Only a scroll above the
    // pinned position stops the log following.
    const pinnedTopRef = React.useRef({ room: 0, game: 0 });
    const pinToLatest = React.useCallback(
        (container: HTMLDivElement | null, source: "room" | "game") => {
            if (!container) {
                return;
            }
            container.scrollTop = container.scrollHeight;
            pinnedTopRef.current[source] = container.scrollTop;
        },
        [],
    );
    const paneVisible = visible ?? true;
    const roomVisible = paneVisible && tab === "room";
    const gameVisible = paneVisible && tab === "game";
    const roomEntries = React.useMemo<PaneEntry[]>(() => {
        const entries: PaneEntry[] = [];

        for (const item of getVisibleKibitzStreamItems(room, items)) {
            const source = item.source ?? "room-stream";
            if (source === "game-chat") {
                continue;
            }

            if (item.type === "variation_posted") {
                entries.push({
                    kind: "variation",
                    key: item.id,
                    createdAt: item.created_at,
                    item,
                });
                continue;
            }

            const chatEntry = createChatLineFromItem(room, item, source, getHistoryGame, hideRanks);
            if (chatEntry) {
                entries.push(chatEntry);
            }
        }

        return entries.sort(sortEntries);
    }, [getHistoryGame, hideRanks, items, room]);
    const gameEntries = React.useMemo<PaneEntry[]>(() => {
        const entries: PaneEntry[] = [];

        // Mock/demo game-chat items still come through the room stream.
        for (const item of items) {
            if ((item.source ?? "room-stream") !== "game-chat") {
                continue;
            }

            const chatEntry = createChatLineFromItem(room, item, "game-chat");
            if (chatEntry) {
                entries.push(chatEntry);
            }
        }

        entries.push(...gobanGameEntries);

        return entries.sort(sortEntries);
    }, [gobanGameEntries, items, room]);

    React.useLayoutEffect(() => {
        setRoomFollowLatest(true);
        setGameFollowLatest(true);
        setRoomUnread(false);
        setGameUnread(false);
        roomPreviousEntryCountRef.current = 0;
        gamePreviousEntryCountRef.current = 0;
    }, [roomChannel]);

    React.useEffect(() => {
        const body = bodyRef.current;
        if (!body || typeof ResizeObserver === "undefined") {
            return;
        }
        const root_font_size =
            parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
        const measure = () => {
            setHasRoomForPeople(body.clientWidth >= PEOPLE_COLUMN_MIN_REM * root_font_size);
            // A shorter log leaves the last line off screen, and the browser
            // reports that as a scroll, which would stop the log following.
            // Pin it again for whichever log is still following.
            const follow = followLatestRef.current;
            if (follow.room) {
                pinToLatest(roomScrollRef.current, "room");
            }
            if (follow.game) {
                pinToLatest(gameScrollRef.current, "game");
            }
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(body);
        return () => observer.disconnect();
    }, []);

    React.useEffect(() => {
        const nextRoomProxy = chat_manager.join(room.channel);
        setRoomProxy(nextRoomProxy);

        const sync = () => {
            nextRoomProxy.channel.markAsRead();
            refresh((value) => value + 1);
        };
        let frame: number | null = null;
        const scheduleSync = () => {
            if (frame === null) {
                frame = requestAnimationFrame(() => {
                    frame = null;
                    sync();
                });
            }
        };

        nextRoomProxy.on("chat", scheduleSync);
        nextRoomProxy.on("chat-removed", scheduleSync);
        nextRoomProxy.on("join", scheduleSync);
        nextRoomProxy.on("part", scheduleSync);
        nextRoomProxy.on("user-metadata-update", scheduleSync);
        sync();

        return () => {
            if (frame !== null) {
                cancelAnimationFrame(frame);
            }
            nextRoomProxy.off("chat", scheduleSync);
            nextRoomProxy.off("chat-removed", scheduleSync);
            nextRoomProxy.off("join", scheduleSync);
            nextRoomProxy.off("part", scheduleSync);
            nextRoomProxy.off("user-metadata-update", scheduleSync);
            nextRoomProxy.part();
        };
    }, [room.channel]);

    // Subscribe to the watched game's chat. The chat lives on the goban
    // instance (fed by game-server / Scylla), so we append one entry for
    // normal chat events and only rebuild from chat_log for resets/removals.
    React.useEffect(() => {
        const goban = watchedController?.goban;
        if (!goban) {
            gobanGameEntryKeysRef.current = new Set();
            setGobanGameEntries([]);
            return;
        }

        const initialEntries = buildGobanGameEntries(roomChannel, goban.chat_log, includeMalkovich);
        gobanGameEntryKeysRef.current = new Set(initialEntries.map((entry) => entry.key));
        setGobanGameEntries(initialEntries);

        const rebuild = () => {
            const rebuilt = buildGobanGameEntries(roomChannel, goban.chat_log, includeMalkovich);
            gobanGameEntryKeysRef.current = new Set(rebuilt.map((entry) => entry.key));
            setGobanGameEntries(rebuilt);
        };

        const onChat = (line?: protocol.GameChatLine) => {
            if (line) {
                const entry = createChatLineFromGobanLine(roomChannel, line, includeMalkovich);
                if (!entry) {
                    return;
                }

                if (gobanGameEntryKeysRef.current.has(entry.key)) {
                    return;
                }

                gobanGameEntryKeysRef.current.add(entry.key);
                setGobanGameEntries((current) =>
                    appendGobanGameEntry(current, roomChannel, line, includeMalkovich),
                );
                return;
            }

            const latest = goban.chat_log?.[goban.chat_log.length - 1];
            if (latest) {
                const entry = createChatLineFromGobanLine(roomChannel, latest, includeMalkovich);
                if (!entry) {
                    rebuild();
                    return;
                }

                if (gobanGameEntryKeysRef.current.has(entry.key)) {
                    return;
                }

                gobanGameEntryKeysRef.current.add(entry.key);
                setGobanGameEntries((current) =>
                    appendGobanGameEntry(current, roomChannel, latest, includeMalkovich),
                );
                return;
            }

            rebuild();
        };

        const onChatRemove = () => {
            // Rare path: if goban removes chat, rebuild from source of truth.
            rebuild();
        };

        const onChatReset = () => {
            rebuild();
        };

        goban.on("chat", onChat);
        goban.on("chat-remove", onChatRemove);
        goban.on("chat-reset", onChatReset);
        return () => {
            goban.off("chat", onChat);
            goban.off("chat-remove", onChatRemove);
            goban.off("chat-reset", onChatReset);
            gobanGameEntryKeysRef.current = new Set();
        };
    }, [roomChannel, watchedController, includeMalkovich]);

    React.useEffect(() => {
        const previous = roomPreviousEntryCountRef.current;
        const current = roomEntries.length;
        const visible = roomVisible;

        if (current > previous && (!visible || !roomFollowLatest)) {
            setRoomUnread(true);
        }

        roomPreviousEntryCountRef.current = current;
    }, [roomChannel, roomFollowLatest, roomVisible, roomEntries.length]);

    React.useEffect(() => {
        const previous = gamePreviousEntryCountRef.current;
        const current = gameEntries.length;
        const visible = gameVisible;

        if (current > previous && (!visible || !gameFollowLatest)) {
            setGameUnread(true);
        }

        gamePreviousEntryCountRef.current = current;
    }, [roomChannel, gameEntries.length, gameFollowLatest, gameVisible]);

    React.useEffect(() => {
        if (roomVisible && roomFollowLatest) {
            setRoomUnread(false);
        }
    }, [roomFollowLatest, roomVisible]);

    React.useEffect(() => {
        if (gameVisible && gameFollowLatest) {
            setGameUnread(false);
        }
    }, [gameFollowLatest, gameVisible]);

    React.useEffect(() => {
        if (!mode) {
            data.set("kibitz.chat_tab", internalTab);
        }
    }, [internalTab, mode]);

    React.useEffect(() => {
        onUnreadChange?.({ room: roomUnread, game: gameUnread });
    }, [roomUnread, gameUnread, onUnreadChange]);

    const onLogScroll = React.useCallback(
        (source: "room" | "game") => {
            const container = source === "room" ? roomScrollRef.current : gameScrollRef.current;
            const setFollow = source === "room" ? setRoomFollowLatest : setGameFollowLatest;
            const setUnread = source === "room" ? setRoomUnread : setGameUnread;
            if (isAtBottom(container)) {
                setFollow(true);
                setUnread(false);
                return;
            }
            const scrolledUp = !container || container.scrollTop < pinnedTopRef.current[source] - 1;
            if (followLatestRef.current[source] && !scrolledUp) {
                pinToLatest(container, source);
                return;
            }
            setFollow(false);
        },
        [pinToLatest],
    );
    const onRoomScroll = React.useCallback(() => onLogScroll("room"), [onLogScroll]);
    const onGameScroll = React.useCallback(() => onLogScroll("game"), [onLogScroll]);

    React.useLayoutEffect(() => {
        const container = roomScrollRef.current;
        if (!container || !roomVisible || !roomFollowLatest) {
            return;
        }

        pinToLatest(container, "room");
        requestAnimationFrame(() => pinToLatest(roomScrollRef.current, "room"));
    }, [
        getHistoryGame,
        hideRanks,
        roomChannel,
        room.current_game?.game_id,
        roomEntries.length,
        roomFollowLatest,
        roomVisible,
    ]);

    React.useLayoutEffect(() => {
        const container = gameScrollRef.current;
        if (!container || !gameVisible || !gameFollowLatest) {
            return;
        }

        pinToLatest(container, "game");
        requestAnimationFrame(() => pinToLatest(gameScrollRef.current, "game"));
    }, [roomChannel, gameEntries.length, gameFollowLatest, gameVisible]);

    const onRoomKeyPress = React.useCallback(
        (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.key !== "Enter") {
                return;
            }

            const input = event.target as HTMLTextAreaElement;
            const value = input.value.trim();
            if (!value) {
                return false;
            }

            if (!roomProxy) {
                return false;
            }

            const gameId = room.current_game?.game_id;
            const goban = watchedController?.goban;
            const moveNumber = goban?.engine.last_official_move?.move_number;
            const position =
                gameId != null &&
                goban?.game_id === gameId &&
                !watchedController?.destroyed &&
                typeof moveNumber === "number" &&
                Number.isSafeInteger(moveNumber) &&
                moveNumber >= 0
                    ? { game_id: gameId, move_number: moveNumber }
                    : undefined;
            const viewed = viewingBoard?.goban.engine.cur_move;
            const isVariation = viewingBoard?.isVariation || viewed?.trunk === false;
            const viewingPosition =
                viewingBoard &&
                viewed &&
                (isVariation || (position && viewed.move_number !== moveNumber))
                    ? {
                          game_id: viewingBoard.gameId,
                          move_number: viewed.move_number,
                          ...(isVariation
                              ? {
                                    variation: {
                                        ...viewingBoard.goban.engine.getMoveDiff(),
                                        name: viewingBoard.variationName,
                                    },
                                }
                              : {}),
                      }
                    : undefined;
            if (viewingPosition) {
                roomProxy.channel.send(value, position, viewingPosition);
            } else {
                roomProxy.channel.send(value, position);
            }
            kibitzTelemetry.record("send_message");
            input.value = "";
            return false;
        },
        [roomProxy, room.current_game?.game_id, watchedController, viewingBoard],
    );

    // Both line components draw a date separator whenever the previous line
    // fell on another day, and unconditionally when there is no previous
    // line. Seeding the "previous line" with now keeps the log from opening
    // with today's date while an older first message still gets one.
    const nowSeconds = Math.floor(Date.now() / 1000);
    let roomLastLine: ChatMessage | undefined = {
        message: { t: nowSeconds },
    } as ChatMessage;
    const onGameKeyPress = React.useCallback(
        (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) {
                return;
            }
            event.preventDefault();
            if (
                tab !== "game" ||
                chatDisabled ||
                !gameChatReady ||
                !watchedController ||
                watchedController.destroyed ||
                watchedController.goban.destroyed ||
                gobanBoardKey(watchedController.goban) !== boardKey(room.current_game)
            ) {
                return false;
            }
            const input = event.target as HTMLTextAreaElement;
            const message = sanitizeMessage(input.value);
            if (!message) {
                return false;
            }
            watchedController.goban.sendChat(message, "main");
            input.value = "";
            input.style.height = "auto";
            return false;
        },
        [tab, chatDisabled, gameChatReady, watchedController, room.current_game],
    );

    let gameLastLine: protocol.GameChatLine | undefined = {
        date: nowSeconds,
    } as protocol.GameChatLine;

    const renderEntries = (entries: PaneEntry[], source: "room" | "game") => {
        let previousPosition: { game_id: number; move_number: number } | undefined;
        let previousCommentGameId: number | undefined;
        if (entries.length === 0) {
            return (
                <div className="stream-empty">
                    {source === "room"
                        ? pgettext(
                              "Placeholder when a kibitz room has no room stream items yet",
                              "Messages, proposals, and variation posts for this room will appear here.",
                          )
                        : pgettext(
                              "Placeholder when a kibitz room has no watched game chat yet",
                              "Messages from the watched game will appear here.",
                          )}
                </div>
            );
        }

        return (
            <div
                ref={source === "room" ? roomScrollRef : gameScrollRef}
                className="chat-lines"
                onScroll={source === "room" ? onRoomScroll : onGameScroll}
            >
                {entries.map((entry) => {
                    if (entry.kind === "variation") {
                        previousPosition = undefined;
                        const variation = variations.find(
                            (candidate) => candidate.id === entry.item.variation_id,
                        );
                        const timeLabel = moment(entry.createdAt).format("HH:mm");
                        const metaParts: string[] = [];
                        if (variation) {
                            metaParts.push(formatVariationBranchLabel(variation));
                            const lengthLabel = formatVariationLengthLabel(variation);
                            if (lengthLabel) {
                                metaParts.push(lengthLabel);
                            }
                        }
                        const name = variation?.title ?? metaParts.join(" ");
                        const label = interpolate(
                            pgettext("Posted analysis variation label", "Variation: {{name}}"),
                            { name },
                        );

                        return (
                            <div
                                key={entry.key}
                                className="variation-post-entry"
                                data-variation-id={entry.item.variation_id}
                            >
                                <time
                                    className="variation-post-time"
                                    dateTime={new Date(entry.createdAt).toISOString()}
                                >
                                    {timeLabel}
                                </time>
                                <div className="variation-post-line">
                                    {entry.item.author && (
                                        <>
                                            <span className="variation-post-author">
                                                <Player
                                                    user={entry.item.author}
                                                    flare
                                                    disableCacheUpdate
                                                />
                                            </span>
                                            {": "}
                                        </>
                                    )}
                                    <button
                                        type="button"
                                        className="variation-post variation"
                                        data-variation-post="true"
                                        data-variation-id={entry.item.variation_id}
                                        onClick={() =>
                                            entry.item.variation_id &&
                                            onOpenVariation(entry.item.variation_id, true)
                                        }
                                    >
                                        <KibitzVariationSwatch
                                            colorIndex={
                                                entry.item.variation_id
                                                    ? (variationColorIndexes[
                                                          entry.item.variation_id
                                                      ] ?? null)
                                                    : null
                                            }
                                        />
                                        {label}
                                    </button>
                                </div>
                            </div>
                        );
                    }

                    const gameId = entry.gameId;
                    const isCurrentGame = gameId === room.current_game?.game_id;
                    const showGameDivider =
                        source === "room" &&
                        gameId !== undefined &&
                        gameId !== previousCommentGameId &&
                        (!isCurrentGame || previousCommentGameId !== undefined);
                    const historyGame =
                        showGameDivider && !isCurrentGame ? getHistoryGame?.(gameId) : undefined;
                    const historyTitle = historyGame?.title?.trim() ?? "";
                    const historyLabel =
                        (historyGame &&
                            formatWatchedGameLabel(historyTitle, historyGame, hideRanks)) ||
                        historyTitle;
                    if (source === "room" && !entry.line.system) {
                        previousCommentGameId = gameId;
                    }

                    const position = source === "room" ? entry.position : undefined;
                    const showPosition =
                        position &&
                        (position.game_id !== previousPosition?.game_id ||
                            position.move_number !== previousPosition?.move_number);
                    previousPosition = position;
                    const creator = {
                        id: entry.line.id,
                        username: entry.line.username,
                        ranking: entry.line.ranking,
                        professional: entry.line.professional,
                        ui_class: entry.line.ui_class,
                    };
                    // A move of an earlier game opens that game in the
                    // centre at the move, as a chat variation with no moves.
                    const isEarlierGame = (gameId: number) =>
                        Boolean(onOpenChatVariation) &&
                        Number.isSafeInteger(gameId) &&
                        gameId > 0 &&
                        gameId !== room.current_game?.game_id;
                    const openEarlierGameMove = (gameId: number, moveNumber: number) =>
                        onOpenChatVariation?.({
                            id: `chat-move:${entry.key}`,
                            room_id: room.id,
                            game_id: gameId,
                            creator,
                            created_at: entry.createdAt,
                            viewer_count: 0,
                            current_viewers: [],
                            analysis_from: moveNumber,
                            analysis_moves: "",
                        });
                    const positionIsCurrent =
                        position &&
                        onOpenChatMove &&
                        position.game_id === room.current_game?.game_id &&
                        position.game_id === watchedController?.goban.game_id &&
                        !watchedController.destroyed;
                    const canOpenPosition =
                        position && (positionIsCurrent || isEarlierGame(position.game_id));
                    const viewed = entry.viewingPosition;
                    const variation = viewed?.variation;
                    const canOpenViewed =
                        viewed &&
                        Number.isSafeInteger(viewed.game_id) &&
                        viewed.game_id > 0 &&
                        (variation
                            ? onOpenChatVariation &&
                              Number.isSafeInteger(variation.from) &&
                              variation.from >= 0 &&
                              typeof variation.moves === "string"
                            : (onOpenChatMove && viewed.game_id === room.current_game?.game_id) ||
                              isEarlierGame(viewed.game_id));
                    const previousRoomLine = roomLastLine;
                    const previousGameLine = gameLastLine;
                    if (source === "room") {
                        roomLastLine = entry.line;
                    } else if (entry.gobanLine) {
                        gameLastLine = entry.gobanLine;
                    }
                    const dateLine = (
                        <ChatDateLine
                            timestamp={entry.gobanLine?.date ?? entry.line.message.t}
                            previousTimestamp={
                                entry.gobanLine
                                    ? previousGameLine?.date
                                    : previousRoomLine?.message.t
                            }
                            hasPreviousLine={Boolean(
                                entry.gobanLine ? previousGameLine : previousRoomLine,
                            )}
                        />
                    );

                    // The date and the move number head a run of lines, so
                    // they stand outside the row the line shares with its
                    // time. Inside it they would push the time down to the
                    // separator instead of the name beside it.
                    return (
                        <React.Fragment key={entry.key}>
                            {showGameDivider && dateLine}
                            {showGameDivider && (
                                <LineText className="kibitz-chat-game-divider">
                                    {isCurrentGame ? (
                                        pgettext("Kibitz chat game divider", "Current game")
                                    ) : (
                                        <Link to={`/game/${gameId}`}>
                                            {historyLabel
                                                ? profanity_filter(historyLabel)
                                                : interpolate(
                                                      pgettext(
                                                          "Kibitz chat game divider",
                                                          "Game #{{id}}",
                                                      ),
                                                      { id: gameId },
                                                  )}
                                        </Link>
                                    )}
                                </LineText>
                            )}
                            {entry.gobanLine && (
                                <GameChatMoveNumber
                                    line={entry.gobanLine}
                                    lastLine={previousGameLine}
                                />
                            )}
                            {showPosition && (
                                <LineText className="move-number kibitz-chat-move-number">
                                    {canOpenPosition ? (
                                        <button
                                            type="button"
                                            className="chat-move-link"
                                            onClick={() =>
                                                positionIsCurrent
                                                    ? onOpenChatMove(
                                                          position.game_id,
                                                          position.move_number,
                                                      )
                                                    : openEarlierGameMove(
                                                          position.game_id,
                                                          position.move_number,
                                                      )
                                            }
                                        >
                                            {pgettext(
                                                "Label for a jump-to-move control in game chat",
                                                "Move",
                                            )}{" "}
                                            {position.move_number}
                                        </button>
                                    ) : (
                                        <span>
                                            {pgettext(
                                                "Label for a jump-to-move control in game chat",
                                                "Move",
                                            )}{" "}
                                            {position.move_number}
                                        </span>
                                    )}
                                </LineText>
                            )}
                            {!showGameDivider && dateLine}
                            <div
                                className={
                                    "kibitz-chat-entry " +
                                    entry.source +
                                    (entry.routineSystem ? " routine-system" : "") +
                                    (entry.gobanChannel ? " " + entry.gobanChannel : "")
                                }
                            >
                                <time
                                    className="kibitz-chat-entry-time"
                                    dateTime={new Date(entry.createdAt).toISOString()}
                                >
                                    {moment(entry.createdAt).format("HH:mm")}{" "}
                                </time>

                                {entry.gobanLine ? (
                                    <GameChatLine
                                        line={entry.gobanLine}
                                        lastLine={previousGameLine}
                                        gameId={watchedController?.goban.game_id}
                                        separators={false}
                                    />
                                ) : (
                                    <ChatLine
                                        line={entry.line}
                                        lastLine={previousRoomLine}
                                        systemLinkLabel={entry.systemLinkLabel}
                                        showDate={false}
                                        showRank
                                        goban={
                                            position &&
                                            position.game_id === room.current_game?.game_id &&
                                            position.game_id === watchedController?.goban.game_id
                                                ? coordinateGoban === undefined
                                                    ? watchedController.goban
                                                    : coordinateGoban
                                                : null
                                        }
                                    />
                                )}
                                {viewed &&
                                    Number.isSafeInteger(viewed.move_number) &&
                                    viewed.move_number >= 0 && (
                                        <div className="kibitz-viewing-position">
                                            <button
                                                type="button"
                                                disabled={!canOpenViewed}
                                                onClick={() => {
                                                    if (variation) {
                                                        onOpenChatVariation?.({
                                                            id: `chat-position:${entry.key}`,
                                                            room_id: room.id,
                                                            game_id: viewed.game_id,
                                                            creator,
                                                            created_at: entry.createdAt,
                                                            viewer_count: 0,
                                                            current_viewers: [],
                                                            title: variation.name,
                                                            analysis_from: variation.from,
                                                            analysis_moves: variation.moves,
                                                        });
                                                    } else if (isEarlierGame(viewed.game_id)) {
                                                        openEarlierGameMove(
                                                            viewed.game_id,
                                                            viewed.move_number,
                                                        );
                                                    } else {
                                                        onOpenChatMove?.(
                                                            viewed.game_id,
                                                            viewed.move_number,
                                                        );
                                                    }
                                                }}
                                            >
                                                {interpolate(
                                                    variation
                                                        ? variation.name
                                                            ? pgettext(
                                                                  "Kibitz chat viewing context",
                                                                  "(looking at move {{move}} of {{variation}})",
                                                              )
                                                            : pgettext(
                                                                  "Kibitz chat viewing context",
                                                                  "(looking at move {{move}} of a variation)",
                                                              )
                                                        : pgettext(
                                                              "Kibitz chat viewing context",
                                                              "(looking at move {{move}})",
                                                          ),
                                                    {
                                                        move: viewed.move_number,
                                                        variation: variation?.name ?? "",
                                                    },
                                                )}
                                            </button>
                                        </div>
                                    )}
                            </div>
                        </React.Fragment>
                    );
                })}
            </div>
        );
    };

    const roomPlaceholder = pgettext(
        "Placeholder text for the kibitz room chat input",
        "Message kibitz",
    );

    const roomDisabledPlaceholder = pgettext(
        "Placeholder shown in the Kibitz room chat input when the user cannot chat",
        "Sign in with a validated email to chat",
    );

    return (
        <div className="KibitzChatPanel">
            {!mode && (
                <div className="KibitzChatPanel-tabs" role="tablist">
                    <button
                        type="button"
                        role="tab"
                        aria-selected={tab === "game"}
                        className={"KibitzChatPanel-tab" + (tab === "game" ? " active" : "")}
                        onClick={() => setTab("game")}
                    >
                        <i className="fa fa-comment" />{" "}
                        {boardChatLabel(isReviewBoard(room.current_game))}
                        {gameUnread && tab !== "game" ? (
                            <span className="KibitzChatPanel-unread" />
                        ) : null}
                    </button>
                    <button
                        type="button"
                        role="tab"
                        aria-selected={tab === "room"}
                        className={"KibitzChatPanel-tab" + (tab === "room" ? " active" : "")}
                        onClick={() => setTab("room")}
                    >
                        <i className="fa fa-comments" />{" "}
                        {pgettext("Kibitz chat tab for the kibitz room's chat", "Kibitz chat")}
                        {roomUnread && tab !== "room" ? (
                            <span className="KibitzChatPanel-unread" />
                        ) : null}
                    </button>
                </div>
            )}
            <div className="KibitzChatPanel-body" ref={bodyRef}>
                <div className="KibitzChatPanel-log">
                    {tab === "game"
                        ? renderEntries(gameEntries, "game")
                        : renderEntries(roomEntries, "room")}
                </div>
                {showPeople && hasRoomForPeople ? <ChatUserList channel={room.channel} /> : null}
            </div>
            {mode !== "game" && tab === "room" && isEmptyPresetRoom(room) ? (
                <div className="KibitzChatPanel-emptyRoom">
                    <span>
                        {pgettext(
                            "Shown in the chat of a preset Kibitz room that nobody else is watching",
                            "Tip: you can start your own room for any game and invite others.",
                        )}
                    </span>
                    {onCreateRoom ? (
                        <button type="button" className="primary sm" onClick={onCreateRoom}>
                            {pgettext(
                                "Button in an empty preset Kibitz room that creates a room",
                                "Create a room",
                            )}
                        </button>
                    ) : null}
                </div>
            ) : null}
            {mode !== "game" && (
                <div
                    className="KibitzChatPanel-composer chat-input-container input-group"
                    hidden={tab !== "room"}
                >
                    <TabCompleteInput
                        key={room.id}
                        id={"kibitz-chat-input-" + room.id}
                        className="chat-input"
                        placeholder={chatDisabled ? roomDisabledPlaceholder : roomPlaceholder}
                        disabled={chatDisabled}
                        onKeyPress={onRoomKeyPress}
                    />
                </div>
            )}
            {mode !== "room" && (
                <div
                    className="KibitzChatPanel-composer chat-input-container input-group"
                    hidden={tab !== "game"}
                >
                    <TabCompleteInput
                        key={`${room.id}-${boardKey(room.current_game) ?? "none"}`}
                        id={"kibitz-game-chat-input-" + room.id}
                        className="chat-input main"
                        aria-label={pgettext(
                            "Accessible name of the watched game chat input",
                            "Game chat message",
                        )}
                        placeholder={
                            chatDisabled
                                ? roomDisabledPlaceholder
                                : !gameChatReady
                                  ? pgettext(
                                        "Kibitz game chat placeholder while the watched game loads",
                                        "Waiting for the watched game…",
                                    )
                                  : pgettext(
                                        "Placeholder for the watched game chat input",
                                        "Message game chat",
                                    )
                        }
                        disabled={chatDisabled || !gameChatReady}
                        onKeyPress={onGameKeyPress}
                    />
                </div>
            )}
        </div>
    );
}

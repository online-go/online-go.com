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
import { useLocation, useParams } from "react-router-dom";
import { GobanController, getMoveTreeTrunkTail } from "@/lib/GobanController";
import { toast } from "@/lib/toast";
import { alert } from "@/lib/swal_config";
import { get } from "@/lib/requests";
import { interpolate, pgettext } from "@/lib/translate";
import { type GobanConfig, type GobanRendererConfig, protocol } from "goban";
import type {
    KibitzProposal,
    KibitzRoom,
    KibitzRoomSummary,
    KibitzSecondaryPaneState,
    KibitzStreamItem,
    KibitzVariationSummary,
    KibitzWatchedGame,
} from "@/models/kibitz";
import { KibitzRoomList } from "./KibitzRoomList";
import type { KibitzCurrentGameBaseSnapshot } from "./kibitzCurrentGameBaseSnapshotTypes";
import { KibitzPresetChangePendingBanner } from "./KibitzPresetChangePendingBanner";
import type { KibitzController } from "./KibitzController";
import { KibitzView } from "./KibitzView";
import {
    observeKibitzVariationPlacement,
    observeKibitzMainBoardPlacement,
} from "./kibitzVariationPlacement";
import { useKibitzGobans } from "./useKibitzGobans";
import { leftAsideAllowed, useGameLayout } from "@/components/GobanView/layout";
import { kibitzTelemetry } from "./kibitzTelemetry";
import {
    EMPTY_VISIBLE_VARIATIONS,
    MAX_VISIBLE_VARIATIONS,
    withVisibleVariationIds,
} from "./kibitzVisibleVariations";
import { KibitzGamePickerOverlay } from "./KibitzGamePickerOverlay";
import { useKibitzCurrentGameConnectionKeeper } from "./useKibitzCurrentGameConnectionKeeper";
import {
    getKibitzAccessPolicyForUser,
    isKibitzAccessBlockedForUser,
    isLoggedInKibitzUser,
} from "./kibitzAnalysisPolicy";
import { getVisiblePostedVariations } from "./kibitzVariationQuickList";
import {
    getKibitzBlockedRoomFollowupMessage,
    getKibitzBlockedRoomMessage,
} from "./kibitzAnalysisPolicyText";
import { useCurrentKibitzUser } from "./useCurrentKibitzUser";
import { isKibitzEntryState, useKibitzRoomNavigation } from "./useKibitzRoomNavigation";
import {
    captureCurrentGameBaseSnapshotFromController,
    chooseFresherCurrentGameBaseSnapshot,
    restoreMainBoardToOfficialTail,
} from "./kibitzCurrentGameBaseSnapshot";
import { recentWatchedGameChatIds } from "./kibitzWatchedGameChat";
import { openKibitzChatMove } from "./kibitzChatMove";
import { returnToReviewPresenter } from "./kibitzReviewBoard";
import { useKibitzReviewPresenter } from "./useKibitzReviewPresenter";
import { boardIdsFromKey, boardKey, gobanBoardKey, type KibitzBoardKey } from "./kibitzBoardRef";
import "./KibitzInner.css";

type KibitzGamePickerMode = "create-room" | "change-board" | null;
interface PendingPostedVariation {
    pendingId: string;
    board: KibitzBoardKey;
    creatorId: number;
    from?: number;
    moves?: string;
    title?: string;
}

export function isMainBoardSafeForReconnect(params: {
    mainBoardController: GobanController | null;
    currentGame: KibitzWatchedGame | null | undefined;
    currentGameBaseSnapshotTailMoveNumber: number;
    mainBoardOfficialTailMoveNumber: number;
    mainBoardCurrentMoveNumber: number;
    mainBoardLastOfficialMoveNumber: number;
}): boolean {
    const requiredMoveNumber = Math.max(
        params.currentGame?.move_number ?? 0,
        params.currentGameBaseSnapshotTailMoveNumber,
    );

    if (params.currentGame?.live && requiredMoveNumber === 0) {
        return false;
    }

    return Boolean(
        !params.mainBoardController ||
        !params.currentGame?.live ||
        (params.mainBoardOfficialTailMoveNumber >= requiredMoveNumber &&
            params.mainBoardCurrentMoveNumber >= requiredMoveNumber &&
            params.mainBoardLastOfficialMoveNumber >= requiredMoveNumber),
    );
}

interface KibitzInnerProps {
    controller: KibitzController;
}

const VARIATION_LIMIT_TOAST_MS = 1800;
const VARIATION_LIMIT_FLASH_MS = 900;
const CURRENT_GAME_BASE_SNAPSHOT_TOAST_MS = 1800;

interface KibitzSnapshotGameDetails {
    id: number;
    width: number;
    height: number;
    name: string;
    gamedata: {
        moves: unknown[];
    };
}

function moveTreeIdAsNumber(moveTreeId: number | string | null): number | undefined {
    return typeof moveTreeId === "number" ? moveTreeId : undefined;
}

interface StartVariationAfterDiscardConfirmArgs {
    confirmDiscardDraft: () => Promise<boolean>;
    getSnapshot: () => KibitzCurrentGameBaseSnapshot | null;
    currentRoomIdRef: { current: string | null };
    currentRoomBoardRef: { current: KibitzBoardKey | null };
    showNotReady: () => void;
    startVariation: (snapshot: KibitzCurrentGameBaseSnapshot) => boolean;
}

/**
 * Starts a variation after the discard confirm.
 *
 * The confirm yields. `getSnapshot` is the helper captured on click, so a
 * room switch in that gap can still return the previous board. The room and
 * board refs are read after the confirm. A snapshot for another room or
 * board is refused, and the caller shows the base-not-ready notice.
 */
export function startVariationAfterDiscardConfirm(
    args: StartVariationAfterDiscardConfirmArgs,
): Promise<void> {
    return args.confirmDiscardDraft().then((confirmed) => {
        if (!confirmed) {
            return;
        }

        const snapshot = args.getSnapshot();
        const roomId = args.currentRoomIdRef.current;
        const board = args.currentRoomBoardRef.current;
        if (
            !snapshot ||
            roomId == null ||
            board == null ||
            snapshot.roomId !== roomId ||
            snapshot.board !== board
        ) {
            args.showNotReady();
            return;
        }

        if (!args.startVariation(snapshot)) {
            args.showNotReady();
        }
    });
}

function isLiveRootSnapshotAllowed(params: {
    game: KibitzWatchedGame | null | undefined;
    snapshotTailMoveNumber: number;
    source: "visible-main-board" | "game-details";
    fetchedMoveCount?: number | null;
}): boolean {
    const { game, snapshotTailMoveNumber, source, fetchedMoveCount } = params;

    if (!game?.live) {
        return true;
    }

    if (snapshotTailMoveNumber > 0) {
        return true;
    }

    if (source === "game-details" && fetchedMoveCount === 0) {
        return true;
    }

    return false;
}

export function isCurrentGameBaseSnapshotUsable(
    snapshot: KibitzCurrentGameBaseSnapshot | null | undefined,
    game: KibitzWatchedGame | null | undefined,
    roomId: string | null | undefined,
): snapshot is KibitzCurrentGameBaseSnapshot {
    if (!snapshot || !game) {
        return false;
    }

    if (!roomId || snapshot.roomId !== roomId) {
        return false;
    }

    if (snapshot.board !== boardKey(game)) {
        return false;
    }

    const expectedMoveNumber = game.move_number ?? 0;

    if (
        game.live &&
        expectedMoveNumber === 0 &&
        !isLiveRootSnapshotAllowed({
            game,
            snapshotTailMoveNumber: snapshot.trunkTailMoveNumber,
            source: snapshot.source === "main-board" ? "visible-main-board" : "game-details",
            fetchedMoveCount: snapshot.fetchedMoveCount ?? null,
        })
    ) {
        return false;
    }

    return snapshot.trunkTailMoveNumber >= expectedMoveNumber;
}

export async function fetchCurrentGameBaseSnapshot(
    game: KibitzWatchedGame,
    roomId: string | null,
): Promise<KibitzCurrentGameBaseSnapshot | null> {
    const details = (await get(`games/${game.game_id}`)) as KibitzSnapshotGameDetails;
    if (!details?.gamedata?.moves) {
        return null;
    }

    const boardDiv = document.createElement("div");
    boardDiv.setAttribute("aria-hidden", "true");
    boardDiv.style.position = "absolute";
    boardDiv.style.width = "1px";
    boardDiv.style.height = "1px";
    boardDiv.style.overflow = "hidden";
    boardDiv.style.pointerEvents = "none";
    boardDiv.style.opacity = "0";
    boardDiv.style.left = "-10000px";
    boardDiv.style.top = "0";
    let snapshotController: GobanController | null = null;
    const config: GobanRendererConfig & { moves?: GobanConfig["moves"] } = {
        board_div: boardDiv,
        interactive: false,
        connect_to_chat: false,
        width: details.width,
        height: details.height,
        moves: details.gamedata.moves as GobanConfig["moves"],
    };

    try {
        // captureCurrentGameBaseSnapshotFromController rejects controllers whose
        // board element is not in the document, so the div must be attached for
        // the short lifetime of this controller.
        document.body.appendChild(boardDiv);
        snapshotController = new GobanController(config as GobanRendererConfig);
        const fetchedMoveCount = details.gamedata.moves.length;
        const expectedMoveNumber = Math.max(game.move_number ?? 0, details.gamedata.moves.length);
        const snapshot = captureCurrentGameBaseSnapshotFromController(
            snapshotController,
            game,
            roomId,
            "game-details",
            expectedMoveNumber,
        );

        if (!snapshot) {
            return null;
        }

        snapshot.fetchedMoveCount = fetchedMoveCount;

        return snapshot;
    } finally {
        try {
            snapshotController?.destroy();
        } catch {
            /* A controller that never finished loading has nothing to tear down. */
        }
        boardDiv.remove();
    }
}

function mapGameChatLineToVariation(
    roomId: string,
    line: protocol.GameChatLine,
    fallbackGameId: number | undefined,
): KibitzVariationSummary | null {
    if (typeof line.body !== "object" || line.body === null || line.body.type !== "analysis") {
        return null;
    }

    const analysisBody = line.body as {
        type: "analysis";
        name?: string;
        from?: number;
        moves?: string;
        marks?: Record<string, string>;
        pen_marks?: KibitzVariationSummary["analysis_pen_marks"];
        line_tree?: KibitzVariationSummary["analysis_line_tree"];
        game_id?: number;
    };

    const gameId =
        typeof analysisBody.game_id === "number" && Number.isFinite(analysisBody.game_id)
            ? analysisBody.game_id
            : typeof fallbackGameId === "number" && Number.isFinite(fallbackGameId)
              ? fallbackGameId
              : null;
    if (!gameId || gameId <= 0) {
        return null;
    }

    return {
        id: `game-chat:${roomId}:${gameId}:${line.channel ?? "game"}:${line.chat_id}`,
        room_id: roomId,
        source: "game-chat",
        game_id: gameId,
        creator: {
            id: line.player_id,
            username: line.username ?? "",
            ranking: 0,
            professional: false,
            ui_class: "",
        },
        created_at: line.date * 1000,
        viewer_count: 0,
        current_viewers: [],
        title: analysisBody.name,
        analysis_from: analysisBody.from,
        analysis_moves: analysisBody.moves,
        analysis_marks: analysisBody.marks,
        analysis_pen_marks: analysisBody.pen_marks,
        analysis_line_tree: analysisBody.line_tree,
    };
}

export function KibitzInner({ controller }: KibitzInnerProps): React.ReactElement {
    const location = useLocation();
    const { roomId } = useParams<"roomId">();
    const [rooms, setRooms] = React.useState<KibitzRoomSummary[]>(controller.rooms);
    const [activeRoom, setActiveRoom] = React.useState<KibitzRoom | null>(controller.active_room);
    const [stream, setStream] = React.useState<KibitzStreamItem[]>(controller.stream);
    const [proposals, setProposals] = React.useState<KibitzProposal[]>(controller.proposals);
    const [variations, setVariations] = React.useState(controller.variations);
    const [secondaryPane, setSecondaryPane] = React.useState<KibitzSecondaryPaneState>(
        controller.secondary_pane,
    );
    const [permissions, setPermissions] = React.useState(controller.permissions);
    const [accessBlocked, setAccessBlocked] = React.useState(controller.access_blocked);
    const currentUser = useCurrentKibitzUser();
    const canManageRoom = permissions.can_edit_room || Boolean(currentUser?.is_moderator);
    const isLoggedInUser = isLoggedInKibitzUser(currentUser);
    const canOpenCreateRoomFlow = isLoggedInUser;
    const createRoomSignInHref = `/sign-in#${location.pathname}${location.search}`;
    const currentRoomIdRef = React.useRef<string | null>(null);
    const currentRoomBoardRef = React.useRef<KibitzBoardKey | null>(null);
    const [currentGameBaseSnapshot, setCurrentGameBaseSnapshot] =
        React.useState<KibitzCurrentGameBaseSnapshot | null>(null);
    const [currentGameBaseSnapshotLoadingGameId, setCurrentGameBaseSnapshotLoadingGameId] =
        React.useState<number | null>(null);
    const currentGameBaseSnapshotRef = React.useRef<KibitzCurrentGameBaseSnapshot | null>(null);
    const [gameVariations, setGameVariations] = React.useState<KibitzVariationSummary[]>([]);
    const layout = useGameLayout();
    React.useEffect(() => {
        kibitzTelemetry.setLayout(layout.mode);
    }, [layout.mode]);
    const isPortrait = !leftAsideAllowed(layout.mode);
    const [visibleVariations, setVisibleVariations] = React.useState(EMPTY_VISIBLE_VARIATIONS);
    const visibleVariationIds = visibleVariations.ids;
    const variationColorIndexes = visibleVariations.colors;
    const [variationFocusRequestId, setVariationFocusRequestId] = React.useState(0);
    const [cachedGamesVersion, setCachedGamesVersion] = React.useState(0);
    const [blockedVariationFlashId, setBlockedVariationFlashId] = React.useState<string | null>(
        null,
    );
    const [pendingPostedVariation, setPendingPostedVariation] =
        React.useState<PendingPostedVariation | null>(null);
    const blockedVariationFlashTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const handleCachedGamesChanged = React.useCallback(() => {
        setCachedGamesVersion((previous) => previous + 1);
    }, []);
    const [pickerMode, setPickerMode] = React.useState<KibitzGamePickerMode>(null);

    React.useEffect(() => {
        controller.on("rooms-changed", setRooms);
        controller.on("room-changed", setActiveRoom);
        controller.on("stream-changed", setStream);
        controller.on("proposals-changed", setProposals);
        controller.on("variations-changed", setVariations);
        controller.on("cached-games-changed", handleCachedGamesChanged);
        controller.on("secondary-pane-changed", setSecondaryPane);
        controller.on("permissions-changed", setPermissions);
        controller.on("access-changed", setAccessBlocked);

        setRooms(controller.rooms);
        setActiveRoom(controller.active_room);
        setStream(controller.stream);
        setProposals(controller.proposals);
        setVariations(controller.variations);
        setSecondaryPane(controller.secondary_pane);
        setPermissions(controller.permissions);
        setAccessBlocked(controller.access_blocked);

        return () => {
            controller.off("rooms-changed", setRooms);
            controller.off("room-changed", setActiveRoom);
            controller.off("stream-changed", setStream);
            controller.off("proposals-changed", setProposals);
            controller.off("variations-changed", setVariations);
            controller.off("cached-games-changed", handleCachedGamesChanged);
            controller.off("secondary-pane-changed", setSecondaryPane);
            controller.off("permissions-changed", setPermissions);
            controller.off("access-changed", setAccessBlocked);
        };
    }, [controller, handleCachedGamesChanged]);

    const blockedRoomIds = React.useMemo(() => {
        if (!currentUser) {
            return new Set<string>();
        }

        const blockedIds = new Set<string>();
        for (const room of rooms) {
            if (isKibitzAccessBlockedForUser(currentUser, room.current_game)) {
                blockedIds.add(room.id);
            }
        }
        return blockedIds;
    }, [currentUser, rooms]);
    const defaultRoom = rooms.find((room) => !blockedRoomIds.has(room.id)) ?? null;
    const defaultRoomId = defaultRoom?.id ?? null;
    const navigateToRoom = useKibitzRoomNavigation(defaultRoomId, pickerMode === "create-room");
    // While the URL points at a room other than the hydrated one (a switch
    // in progress), show the directory's entry for the target room rather
    // than the room being left.
    const roomFromDirectory = roomId
        ? (rooms.find((room) => room.id === roomId) ?? null)
        : defaultRoom;
    const selectedRoom: KibitzRoomSummary | null =
        activeRoom && activeRoom.id === roomId ? activeRoom : roomFromDirectory;
    const selectedRoomPolicy = React.useMemo(
        () => getKibitzAccessPolicyForUser(currentUser, selectedRoom?.current_game),
        [currentUser, selectedRoom?.current_game],
    );
    const isSelectedRoomBlocked = !selectedRoomPolicy.allowed;
    const isBlockedRoom = Boolean(
        (accessBlocked && accessBlocked.room_id === roomId) || isSelectedRoomBlocked,
    );
    const resolvedRoom = isBlockedRoom ? null : selectedRoom;

    const historyRoomId = resolvedRoom?.id === activeRoom?.id ? activeRoom?.id : undefined;
    const roomBoard = resolvedRoom?.current_game;
    const watchedGame =
        roomBoard?.game_id &&
        !roomBoard.review_id &&
        roomBoard.black.username &&
        roomBoard.white.username
            ? roomBoard
            : undefined;
    const historyGameLookups = React.useMemo(() => new Set<number>(), [controller, historyRoomId]);
    React.useEffect(() => {
        if (!historyRoomId) {
            return;
        }
        const missing = [...recentWatchedGameChatIds(stream, historyRoomId)].filter(
            (id) =>
                id !== watchedGame?.game_id &&
                !historyGameLookups.has(id) &&
                !controller.getCachedGame(id),
        );
        if (missing.length) {
            missing.forEach((id) => historyGameLookups.add(id));
            void controller.ensureGamesCached(missing);
        }
    }, [controller, historyGameLookups, historyRoomId, stream, watchedGame?.game_id]);
    const getHistoryGame = React.useMemo(
        () => (id: number) =>
            watchedGame?.game_id === id ? watchedGame : controller.getCachedGame(id),
        [cachedGamesVersion, controller, watchedGame],
    );

    const resolvedRoomTitle = resolvedRoom?.title;
    React.useEffect(() => {
        window.document.title = resolvedRoomTitle
            ? interpolate(pgettext("Browser tab title for a Kibitz room", "Kibitz: %s"), [
                  resolvedRoomTitle,
              ])
            : pgettext("Browser tab title for the Kibitz page", "Kibitz");
    }, [resolvedRoomTitle]);

    React.useEffect(() => {
        if (!roomId) {
            return;
        }

        if (isSelectedRoomBlocked) {
            controller.setAccessBlocked({
                room_id: roomId,
                room_title: selectedRoom?.title ?? roomId,
            });
            return;
        }

        if (activeRoom?.id === roomId || accessBlocked?.room_id === roomId) {
            if (accessBlocked?.room_id === roomId) {
                controller.setAccessBlocked(null);
            }
            return;
        }

        void controller.selectRoom(roomId);
    }, [
        accessBlocked?.room_id,
        activeRoom?.id,
        controller,
        isSelectedRoomBlocked,
        roomId,
        selectedRoom?.title,
    ]);

    const displayedVariations = React.useMemo(() => {
        const merged = [...variations, ...gameVariations];
        merged.sort((left, right) => {
            if (left.created_at === right.created_at) {
                return left.id.localeCompare(right.id);
            }
            return left.created_at - right.created_at;
        });

        const seen = new Set<string>();
        const next: KibitzVariationSummary[] = [];
        for (const variation of merged) {
            if (seen.has(variation.id)) {
                continue;
            }
            seen.add(variation.id);
            next.push(variation);
        }
        return next;
    }, [gameVariations, variations]);

    const currentBoard = boardKey(resolvedRoom?.current_game);
    // The game details fallback below fetches games/<id>, so only a game has one.
    const currentGameId = resolvedRoom?.current_game?.review_id
        ? null
        : (resolvedRoom?.current_game?.game_id ?? null);
    const currentGameMoveNumber = resolvedRoom?.current_game?.move_number ?? 0;
    const currentGameSnapshotTarget = React.useMemo(() => {
        const game = resolvedRoom?.current_game;

        if (!resolvedRoom?.id || !game || currentGameId == null) {
            return null;
        }

        return {
            roomId: resolvedRoom.id,
            game,
            gameId: currentGameId,
            moveNumber: currentGameMoveNumber,
        };
    }, [
        currentGameId,
        currentGameMoveNumber,
        resolvedRoom?.id,
        resolvedRoom?.current_game?.game_id,
        resolvedRoom?.current_game?.move_number,
    ]);
    // Synced during render so the refs hold the live room and game before
    // any child effect fires. `acceptCurrentGameBaseSnapshot` reads them to
    // reject snapshots that arrive after a room or board change.
    currentRoomIdRef.current = resolvedRoom?.id ?? null;
    currentRoomBoardRef.current = currentBoard;

    const activePostedVariations = React.useMemo(
        () => getVisiblePostedVariations(displayedVariations, visibleVariationIds),
        [displayedVariations, visibleVariationIds],
    );
    const activeVariationGameIds = React.useMemo(
        () => [
            ...new Set(
                activePostedVariations.flatMap((variation) =>
                    variation.review_id == null && variation.game_id != null
                        ? [variation.game_id]
                        : [],
                ),
            ),
        ],
        [activePostedVariations],
    );
    React.useEffect(() => {
        void controller.ensureGamesCached(activeVariationGameIds);
    }, [activeVariationGameIds, controller]);
    const variationGameById = React.useMemo(() => {
        const next = new Map<KibitzBoardKey, KibitzWatchedGame>();

        const addGame = (game: KibitzWatchedGame | undefined | null) => {
            const key = boardKey(game);
            if (game && key) {
                next.set(key, game);
            }
        };

        addGame(resolvedRoom?.current_game);

        for (const room of rooms) {
            addGame(room.current_game);
        }

        for (const proposal of proposals) {
            addGame(proposal.proposed_game);
        }

        for (const variation of activePostedVariations) {
            if (variation.review_id == null && variation.game_id != null) {
                addGame(controller.getCachedGame(variation.game_id));
            }
        }

        return next;
    }, [
        activePostedVariations,
        cachedGamesVersion,
        controller,
        proposals,
        resolvedRoom?.current_game,
        rooms,
    ]);
    const activePostedVariationIds = React.useMemo(
        () => new Set(activePostedVariations.map((variation) => variation.id)),
        [activePostedVariations],
    );
    const acceptCurrentGameBaseSnapshot = React.useCallback(
        (snapshot: KibitzCurrentGameBaseSnapshot) => {
            const currentRoomId = currentRoomIdRef.current;
            const currentRoomBoard = currentRoomBoardRef.current;
            if (
                currentRoomId == null ||
                currentRoomBoard == null ||
                snapshot.roomId !== currentRoomId ||
                snapshot.board !== currentRoomBoard
            ) {
                return;
            }

            setCurrentGameBaseSnapshot((previous) =>
                chooseFresherCurrentGameBaseSnapshot(previous, snapshot),
            );
        },
        [],
    );
    const gobans = useKibitzGobans({
        roomId: resolvedRoom?.id ?? null,
        currentGame: resolvedRoom?.current_game,
        secondaryPane,
        variations: displayedVariations,
        visibleVariationIds,
        variationColorIndexes,
        variationGameById,
        onMainSnapshot: acceptCurrentGameBaseSnapshot,
    });
    const { centerMode, isDraftDirty } = gobans;

    // Resolves true when it is fine to leave the current draft: there is no
    // draft, it has no unposted changes, or the user chose to discard it.
    const confirmDiscardDraft = React.useCallback(async (): Promise<boolean> => {
        if (centerMode !== "draft" || !isDraftDirty()) {
            return true;
        }
        const { value } = await alert.fire({
            customClass: {
                confirmButton: "reject",
                cancelButton: "",
            },
            text: pgettext(
                "Confirmation text for discarding a Kibitz variation draft",
                "Discard this draft? Any variation that isn't shared will be lost.",
            ),
            confirmButtonText: pgettext(
                "Confirmation button for discarding a Kibitz variation draft",
                "Discard draft",
            ),
            cancelButtonText: pgettext(
                "Cancel button for discarding a Kibitz variation draft",
                "Cancel",
            ),
            showCancelButton: true,
            focusConfirm: true,
        });
        return Boolean(value);
    }, [centerMode, isDraftDirty]);

    const onSelectRoom = React.useCallback(
        (nextRoomId: string) => {
            void confirmDiscardDraft().then((confirmed) => {
                if (confirmed) {
                    navigateToRoom(nextRoomId);
                }
            });
        },
        [confirmDiscardDraft, navigateToRoom],
    );

    const roomLiveMoveNumber = resolvedRoom?.current_game?.move_number ?? 0;
    const currentGameIsLive = Boolean(resolvedRoom?.current_game?.live);
    const pickerOpen = Boolean(pickerMode);
    const mainBoardOfficialTailMoveNumber = gobans.main
        ? (getMoveTreeTrunkTail(gobans.main.goban.engine.move_tree)?.move_number ?? 0)
        : 0;
    const mainBoardCurrentMoveNumber = gobans.main
        ? (gobans.main.goban.engine.cur_move?.move_number ?? 0)
        : 0;
    const mainBoardLastOfficialMoveNumber = gobans.main
        ? (gobans.main.goban.engine.last_official_move?.move_number ?? 0)
        : 0;
    const mainBoardSafeForReconnect = isMainBoardSafeForReconnect({
        mainBoardController: gobans.main,
        currentGame: resolvedRoom?.current_game,
        currentGameBaseSnapshotTailMoveNumber: currentGameBaseSnapshot?.trunkTailMoveNumber ?? 0,
        mainBoardOfficialTailMoveNumber,
        mainBoardCurrentMoveNumber,
        mainBoardLastOfficialMoveNumber,
    });

    useKibitzCurrentGameConnectionKeeper({
        roomId: resolvedRoom?.id ?? null,
        currentGameId,
        currentLiveTailMoveNumber: roomLiveMoveNumber,
        isLive: currentGameIsLive,
        pickerOpen,
        enabled: Boolean(resolvedRoom),
        boardController: gobans.main,
        allowReconnect: mainBoardSafeForReconnect,
    });
    React.useEffect(() => {
        setCurrentGameBaseSnapshot((previous) =>
            previous?.board === currentBoard && previous?.roomId === resolvedRoom?.id
                ? previous
                : null,
        );
    }, [currentBoard, resolvedRoom?.id]);

    React.useEffect(() => {
        currentGameBaseSnapshotRef.current = currentGameBaseSnapshot;
    }, [currentGameBaseSnapshot]);

    React.useEffect(() => {
        const target = currentGameSnapshotTarget;
        const existingSnapshot: KibitzCurrentGameBaseSnapshot | null =
            currentGameBaseSnapshotRef.current;

        if (!target) {
            setCurrentGameBaseSnapshotLoadingGameId(null);
            return;
        }

        const existingSnapshotUsable = isCurrentGameBaseSnapshotUsable(
            existingSnapshot,
            target.game,
            target.roomId,
        );

        if (existingSnapshotUsable && existingSnapshot) {
            setCurrentGameBaseSnapshotLoadingGameId(null);
            return;
        }

        const game = target.game;
        if (!game) {
            setCurrentGameBaseSnapshotLoadingGameId(null);
            return;
        }

        let cancelled = false;
        const roomIdAtStart = target.roomId;
        setCurrentGameBaseSnapshotLoadingGameId(target.gameId);

        void fetchCurrentGameBaseSnapshot(game, target.roomId)
            .then((snapshot) => {
                if (cancelled || currentRoomIdRef.current !== roomIdAtStart) {
                    return;
                }

                if (snapshot) {
                    acceptCurrentGameBaseSnapshot(snapshot);
                }
            })
            .catch((error) => {
                if (!cancelled && currentRoomIdRef.current === roomIdAtStart) {
                    console.warn("kibitz:current-game-base-snapshot-failed", error);
                }
            })
            .finally(() => {
                if (!cancelled && currentRoomIdRef.current === roomIdAtStart) {
                    setCurrentGameBaseSnapshotLoadingGameId((loadingGameId) =>
                        loadingGameId === target.gameId ? null : loadingGameId,
                    );
                }
            });

        return () => {
            cancelled = true;
        };
    }, [acceptCurrentGameBaseSnapshot, currentGameSnapshotTarget]);

    const getCurrentGameBaseSnapshotForVariation =
        React.useCallback((): KibitzCurrentGameBaseSnapshot | null => {
            const game = resolvedRoom?.current_game;
            if (!game) {
                return null;
            }

            const cachedSnapshot = currentGameBaseSnapshot;
            const cachedSnapshotUsable = isCurrentGameBaseSnapshotUsable(
                cachedSnapshot,
                game,
                resolvedRoom.id,
            );

            const mainBoardSnapshot = gobans.main
                ? captureCurrentGameBaseSnapshotFromController(gobans.main, game, resolvedRoom.id)
                : null;

            if (mainBoardSnapshot) {
                if (
                    game.live &&
                    (game.move_number ?? 0) === 0 &&
                    mainBoardSnapshot.trunkTailMoveNumber === 0
                ) {
                    return cachedSnapshotUsable ? cachedSnapshot : null;
                }

                const acceptedSnapshot = chooseFresherCurrentGameBaseSnapshot(
                    cachedSnapshot,
                    mainBoardSnapshot,
                );
                acceptCurrentGameBaseSnapshot(mainBoardSnapshot);
                return acceptedSnapshot;
            }

            if (cachedSnapshotUsable) {
                return cachedSnapshot;
            }

            return null;
        }, [
            acceptCurrentGameBaseSnapshot,
            currentGameBaseSnapshot,
            currentGameBaseSnapshotLoadingGameId,
            gobans.main,
            resolvedRoom?.current_game,
            resolvedRoom?.id,
        ]);

    const showCurrentGameBaseNotReadyToast = React.useCallback(() => {
        toast(
            <div>
                {pgettext(
                    "Notice shown when Kibitz is still loading the base game before creating a variation",
                    "Preparing the board. Try again in a moment.",
                )}
            </div>,
            CURRENT_GAME_BASE_SNAPSHOT_TOAST_MS,
        );
    }, []);
    const onOpenVariation = React.useCallback(
        (variationId: string, focusVariation: boolean = false, makeRoom: boolean = false) => {
            const isAlreadyVisibleInState = visibleVariationIds.includes(variationId);
            const isAlreadyVisibleInQuickList = activePostedVariationIds.has(variationId);
            const atLimit =
                !isAlreadyVisibleInQuickList &&
                activePostedVariations.length >= MAX_VISIBLE_VARIATIONS;
            // The user's own post must open even at the limit; the oldest
            // visible variation gives way.
            const shouldLimitOpening = atLimit && !makeRoom;
            const baseVisibleIds =
                atLimit && makeRoom ? visibleVariationIds.slice(1) : visibleVariationIds;

            if (shouldLimitOpening) {
                if (blockedVariationFlashTimerRef.current) {
                    clearTimeout(blockedVariationFlashTimerRef.current);
                }
                setBlockedVariationFlashId(variationId);
                blockedVariationFlashTimerRef.current = setTimeout(() => {
                    setBlockedVariationFlashId(null);
                    blockedVariationFlashTimerRef.current = null;
                }, VARIATION_LIMIT_FLASH_MS);
                toast(
                    <div>
                        {pgettext(
                            "Warning shown when too many Kibitz variations are already visible",
                            "Hide one variation before showing another.",
                        )}
                    </div>,
                    VARIATION_LIMIT_TOAST_MS,
                );
                return;
            }

            const nextVisibleVariationIds = isAlreadyVisibleInState
                ? visibleVariationIds
                : [...baseVisibleIds, variationId];

            if (nextVisibleVariationIds !== visibleVariationIds) {
                setVisibleVariations((previous) =>
                    withVisibleVariationIds(previous, nextVisibleVariationIds),
                );
            }
            if (focusVariation) {
                setVariationFocusRequestId((previous) => previous + 1);
            }
            controller.openVariation(variationId);
        },
        [activePostedVariations.length, activePostedVariationIds, controller, visibleVariationIds],
    );
    const onToggleVariation = React.useCallback(
        (variationId: string) => {
            const toggledVariation = displayedVariations.find(
                (variation) => variation.id === variationId,
            );
            if (!toggledVariation) {
                return;
            }

            const nextVisibleVariationIds = visibleVariationIds.filter((id) => id !== variationId);
            if (nextVisibleVariationIds.length === visibleVariationIds.length) {
                return;
            }

            setVisibleVariations((previous) =>
                withVisibleVariationIds(previous, nextVisibleVariationIds),
            );

            // Removing the variation on the board returns the center to the
            // live game rather than jumping to another variation.
            if (secondaryPane.variation_id === variationId) {
                controller.closeSecondaryPane();
            }
        },
        [controller, displayedVariations, secondaryPane.variation_id, visibleVariationIds],
    );

    React.useEffect(() => {
        return () => {
            if (blockedVariationFlashTimerRef.current) {
                clearTimeout(blockedVariationFlashTimerRef.current);
                blockedVariationFlashTimerRef.current = null;
            }
        };
    }, []);
    const onClearVariations = React.useCallback(() => {
        setVisibleVariations((previous) => withVisibleVariationIds(previous, []));
        if (secondaryPane.variation_id) {
            controller.closeSecondaryPane();
        }
    }, [controller, secondaryPane.variation_id]);
    const onCreateVariation = React.useCallback(() => {
        const main = gobans.main?.goban;
        const viewedPath =
            centerMode === "main" && main && gobanBoardKey(main) === currentBoard
                ? main.engine.cur_move.getMoveStringToThisPoint()
                : undefined;
        void startVariationAfterDiscardConfirm({
            confirmDiscardDraft,
            getSnapshot: getCurrentGameBaseSnapshotForVariation,
            currentRoomIdRef,
            currentRoomBoardRef,
            showNotReady: showCurrentGameBaseNotReadyToast,
            startVariation: (snapshot) =>
                controller.startVariationFromCurrentBoard(
                    {
                        roomId: snapshot.roomId ?? "",
                        board: snapshot.board,
                    },
                    snapshot.config.move_tree,
                    viewedPath ?? snapshot.movePath,
                    moveTreeIdAsNumber(snapshot.moveTreeId),
                ),
        });
    }, [
        centerMode,
        confirmDiscardDraft,
        controller,
        currentBoard,
        getCurrentGameBaseSnapshotForVariation,
        gobans.main,
        showCurrentGameBaseNotReadyToast,
    ]);
    // Opening a variation from the chat or the list while a draft has
    // unposted changes asks first; the post-variation effect opens directly.
    const onOpenVariationFromUser = React.useCallback(
        (variationId: string, focusVariation: boolean, source: "chat" | "list") => {
            void confirmDiscardDraft().then((confirmed) => {
                if (confirmed) {
                    kibitzTelemetry.record("open_variation", { source });
                    onOpenVariation(variationId, focusVariation);
                }
            });
        },
        [confirmDiscardDraft, onOpenVariation],
    );
    // The snapshot getter changes with every live move. Read it through a ref
    // so the main board is not re-enabled per move, which would reset its
    // mode and end a running score estimate.
    const isPresenter = useKibitzReviewPresenter(gobans.main?.goban ?? null);
    const mainBoardPlacementDepsRef = React.useRef({
        getCurrentGameBaseSnapshotForVariation,
        showCurrentGameBaseNotReadyToast,
    });
    mainBoardPlacementDepsRef.current = {
        getCurrentGameBaseSnapshotForVariation,
        showCurrentGameBaseNotReadyToast,
    };
    React.useEffect(() => {
        const main = gobans.main;
        if (!main) {
            return;
        }
        const board = main.goban;
        if (centerMode !== "main") {
            board.disableStonePlacement();
            return;
        }
        // The presenter's stones are the review's moves, sent by the board
        // itself. Theirs is the one main board where a stone is not a draft.
        if (isPresenter) {
            return observeKibitzMainBoardPlacement(board, () => false);
        }
        return observeKibitzMainBoardPlacement(board, (path) => {
            const { getCurrentGameBaseSnapshotForVariation, showCurrentGameBaseNotReadyToast } =
                mainBoardPlacementDepsRef.current;
            const snapshot = getCurrentGameBaseSnapshotForVariation();
            if (!snapshot) {
                showCurrentGameBaseNotReadyToast();
                restoreMainBoardToOfficialTail(main);
                return false;
            }
            return controller.startVariationFromCurrentBoard(
                { roomId: snapshot.roomId ?? "", board: snapshot.board },
                snapshot.config.move_tree,
                path,
                moveTreeIdAsNumber(snapshot.moveTreeId),
            );
        });
    }, [centerMode, gobans.main, controller, isPresenter]);

    const onCreateVariationFromPostedVariation = React.useCallback(
        (variation: KibitzVariationSummary, fromPath?: string) => {
            const onCurrentBoard = boardKey(variation) === currentBoard;
            const snapshot = onCurrentBoard ? getCurrentGameBaseSnapshotForVariation() : null;

            if (onCurrentBoard && !snapshot) {
                showCurrentGameBaseNotReadyToast();
                return false;
            }

            controller.startVariationFromPostedVariation(
                variation,
                snapshot?.config.move_tree,
                snapshot?.movePath,
                moveTreeIdAsNumber(snapshot?.moveTreeId ?? null),
                fromPath,
            );
            return true;
        },
        [
            controller,
            currentBoard,
            getCurrentGameBaseSnapshotForVariation,
            showCurrentGameBaseNotReadyToast,
        ],
    );
    const onBranchFromVariation = React.useCallback(() => {
        const variation =
            secondaryPane.chat_variation ??
            displayedVariations.find((candidate) => candidate.id === secondaryPane.variation_id);
        if (variation) {
            // "From here" is the move on screen, which is not always the end
            // of the line: the reader can step back through the variation
            // before branching off it.
            onCreateVariationFromPostedVariation(
                variation,
                gobans.secondary?.goban.engine.cur_move.getMoveStringToThisPoint(),
            );
        }
    }, [
        displayedVariations,
        gobans.secondary,
        onCreateVariationFromPostedVariation,
        secondaryPane.variation_id,
        secondaryPane.chat_variation,
    ]);

    React.useEffect(() => {
        const board = gobans.secondary?.goban;
        const variation =
            secondaryPane.chat_variation ??
            displayedVariations.find((candidate) => candidate.id === secondaryPane.variation_id);
        if (centerMode !== "variation" || !board || !variation) {
            return;
        }
        return observeKibitzVariationPlacement(board, (path) =>
            onCreateVariationFromPostedVariation(variation, path),
        );
    }, [
        centerMode,
        gobans.secondary,
        displayedVariations,
        secondaryPane.variation_id,
        secondaryPane.chat_variation,
        onCreateVariationFromPostedVariation,
    ]);

    const onOpenCreateRoom = React.useCallback(() => {
        setPickerMode("create-room");
    }, []);

    const onOpenChangeBoard = React.useCallback(() => {
        setPickerMode("change-board");
    }, []);

    const handleOpenChangeBoard = permissions.can_change_board_directly
        ? onOpenChangeBoard
        : undefined;

    const onClosePicker = React.useCallback(() => {
        setPickerMode(null);
    }, []);

    const onVoteProposal = React.useCallback(
        (proposalId: string, choice: "change" | "keep") => {
            controller.voteOnProposal(proposalId, choice);
        },
        [controller],
    );

    const roomProposals = proposals.filter((proposal) => proposal.room_id === resolvedRoom?.id);
    const activeProposal = roomProposals.find((proposal) => proposal.status === "active");
    const queuedRoomProposals = roomProposals.filter((proposal) => proposal.status !== "active");
    React.useEffect(() => {
        const goban = gobans.main?.goban;
        if (!goban || !resolvedRoom) {
            setGameVariations([]);
            return;
        }

        // Full rebuild — used for the initial sync (chat_log may already be
        // populated from a prior subscriber) and for "chat-reset" (goban
        // emits this on bulk wipes). Per-message updates take the
        // incremental paths below to avoid scanning the whole log on every
        // chat event.
        const rebuildGameVariations = () => {
            const next: KibitzVariationSummary[] = [];
            for (const line of goban.chat_log) {
                const variation = mapGameChatLineToVariation(resolvedRoom.id, line, goban.game_id);
                if (variation) {
                    next.push(variation);
                }
            }
            setGameVariations(next);
        };

        const onGameChat = (line?: protocol.GameChatLine) => {
            if (!line) {
                return;
            }
            const variation = mapGameChatLineToVariation(resolvedRoom.id, line, goban.game_id);
            if (!variation) {
                return;
            }
            // Goban doesn't dedupe "chat" emissions itself (GameChat.tsx
            // maintains its own dedupe table for the same reason), so guard
            // against double-appending the same variation on replay edges.
            setGameVariations((current) =>
                current.some((v) => v.id === variation.id) ? current : [...current, variation],
            );
        };

        const onGameChatRemove = (obj?: { chat_ids?: string[] }) => {
            const ids = obj?.chat_ids;
            if (!ids || ids.length === 0) {
                return;
            }
            const removed = new Set(ids);
            setGameVariations((current) => {
                const next = current.filter((v) => !removed.has(v.id));
                return next.length === current.length ? current : next;
            });
        };

        goban.on("chat", onGameChat);
        goban.on("chat-remove", onGameChatRemove);
        goban.on("chat-reset", rebuildGameVariations);
        rebuildGameVariations();

        return () => {
            goban.off("chat", onGameChat);
            goban.off("chat-remove", onGameChatRemove);
            goban.off("chat-reset", rebuildGameVariations);
        };
    }, [gobans.main, resolvedRoom]);

    React.useEffect(() => {
        setVisibleVariations((previous) =>
            withVisibleVariationIds(
                previous,
                previous.ids.filter((variationId) =>
                    displayedVariations.some((variation) => variation.id === variationId),
                ),
            ),
        );
    }, [displayedVariations]);
    const onPostVariation = React.useCallback(
        (boardController: GobanController, sourceBoard: KibitzBoardKey | undefined) => {
            if (resolvedRoom) {
                const posted = controller.postVariation(
                    resolvedRoom.id,
                    boardController,
                    sourceBoard,
                );

                const creatorId =
                    typeof currentUser?.id === "number"
                        ? currentUser.id
                        : typeof currentUser?.id === "string"
                          ? Number(currentUser.id)
                          : NaN;

                const postedBoard = boardKey(posted);
                if (posted && Number.isFinite(creatorId) && postedBoard != null) {
                    setPendingPostedVariation({
                        pendingId: posted.kibitz_pending_id ?? "",
                        board: postedBoard,
                        creatorId,
                        from: posted.from,
                        moves: posted.moves,
                        title: posted.name,
                    });
                }
            }
        },
        [controller, currentUser, resolvedRoom],
    );

    React.useEffect(() => {
        if (!pendingPostedVariation) {
            return;
        }

        const postedVariation = displayedVariations.find(
            (variation) => variation.client_pending_id === pendingPostedVariation.pendingId,
        );

        const fallbackVariation = displayedVariations.find(
            (variation) =>
                boardKey(variation) === pendingPostedVariation.board &&
                variation.creator.id === pendingPostedVariation.creatorId &&
                variation.analysis_from === pendingPostedVariation.from &&
                variation.analysis_moves === pendingPostedVariation.moves &&
                variation.title === pendingPostedVariation.title,
        );
        const matchedVariation = postedVariation ?? fallbackVariation;

        if (!matchedVariation) {
            return;
        }

        setPendingPostedVariation(null);
        onOpenVariation(matchedVariation.id, true, true);
    }, [displayedVariations, onOpenVariation, pendingPostedVariation]);

    const handleDeleteRoom = React.useCallback(async (): Promise<boolean> => {
        if (!resolvedRoom) {
            return false;
        }

        const deleted = await controller.deleteRoom(resolvedRoom.id);
        if (!deleted) {
            return false;
        }

        setPickerMode(null);
        navigateToRoom(null);
        return true;
    }, [controller, navigateToRoom, resolvedRoom]);

    const pickerOverlay = pickerMode ? (
        <KibitzGamePickerOverlay
            mode={pickerMode}
            rooms={rooms}
            currentRoom={resolvedRoom}
            canOpenCreateRoomFlow={canOpenCreateRoomFlow}
            signInHref={createRoomSignInHref}
            onClose={onClosePicker}
            onCreateRoom={async (game, roomName, description) => {
                const nextRoomId = await controller.createRoom(game, roomName, description);
                if (nextRoomId) {
                    navigateToRoom(nextRoomId);
                    setPickerMode(null);
                }
                return nextRoomId;
            }}
            onChangeBoard={(game) => {
                if (!resolvedRoom) {
                    return false;
                }

                return controller.changeBoard(resolvedRoom.id, game).then((success) => {
                    if (success) {
                        setPickerMode(null);
                    }

                    return success;
                });
            }}
            onJoinRoom={(nextRoomId) => {
                setPickerMode(null);
                onSelectRoom(nextRoomId);
            }}
            currentGameBaseSnapshot={currentGameBaseSnapshot}
        />
    ) : null;

    const onExitVariation = React.useCallback(() => {
        void confirmDiscardDraft().then((confirmed) => {
            if (confirmed) {
                controller.closeSecondaryPane();
            }
        });
    }, [confirmDiscardDraft, controller]);

    const onOpenChatMove = React.useCallback(
        (gameId: number, moveNumber: number) => {
            const main = gobans.main;
            const sourceRoomId = currentRoomIdRef.current;
            if (!main) {
                return;
            }
            void openKibitzChatMove({
                controller: main,
                gameId,
                moveNumber,
                isCurrentGame: () =>
                    currentRoomIdRef.current === sourceRoomId &&
                    currentRoomBoardRef.current === boardKey({ game_id: gameId }),
                confirmDiscardDraft,
                closeVariation: () => controller.closeSecondaryPane(),
            });
        },
        [gobans.main, confirmDiscardDraft, controller],
    );

    const onOpenChatVariation = React.useCallback(
        (variation: KibitzVariationSummary) => {
            void confirmDiscardDraft().then((confirmed) => {
                if (confirmed && currentRoomIdRef.current === variation.room_id) {
                    if (variation.review_id == null && variation.game_id != null) {
                        void controller.ensureGamesCached([variation.game_id]);
                    }
                    controller.openChatVariation(variation);
                    setVariationFocusRequestId((previous) => previous + 1);
                }
            });
        },
        [confirmDiscardDraft, controller],
    );
    const viewedVariation =
        secondaryPane.chat_variation ??
        displayedVariations.find(
            ({ id }) =>
                id === (secondaryPane.variation_id ?? secondaryPane.variation_draft_base_id),
        );
    const viewingSecondary = gobans.secondary && gobans.center === gobans.secondary;
    // Chat lines carry a game position, so only a game board gives them one.
    const viewedBoard = viewingSecondary
        ? (secondaryPane.variation_source_board ?? boardKey(viewedVariation))
        : boardKey(resolvedRoom?.current_game);
    const viewedGameId = viewedBoard ? boardIdsFromKey(viewedBoard).game_id : undefined;

    const onRoomsOpened = React.useCallback(() => {
        void controller.refreshRoomDirectory();
    }, [controller]);

    const onReturnToLive = React.useCallback(() => {
        const main = gobans.main;
        if (!main) {
            return;
        }

        if (returnToReviewPresenter(main.goban)) {
            return;
        }
        main.gotoLastMove();
        if (main.goban.mode === "analyze") {
            main.goban.setMode("play");
        }
    }, [gobans.main]);

    const roomList = (
        <KibitzRoomList
            rooms={rooms}
            activeRoomId={resolvedRoom?.id ?? ""}
            onSelectRoom={onSelectRoom}
            onCreateRoom={onOpenCreateRoom}
            canOpenCreateRoomFlow={canOpenCreateRoomFlow}
            signInHref={createRoomSignInHref}
            blockedRoomIds={blockedRoomIds}
        />
    );

    // The picker overlay and the debug panel are siblings of whichever
    // screen is showing, so they keep their state when the page moves
    // between the empty state and the room view (e.g. /kibitz resolving to
    // its first room while the create-room picker is open).
    const overlays = <>{pickerOverlay}</>;

    if (isBlockedRoom) {
        const blockedTitle = accessBlocked?.room_title ?? selectedRoom?.title ?? roomId ?? "";
        return (
            <>
                <div className="Kibitz-empty">
                    <div className="Kibitz-empty-message">
                        <p>{getKibitzBlockedRoomMessage(blockedTitle)}</p>
                        <p>{getKibitzBlockedRoomFollowupMessage()}</p>
                    </div>
                    <div className="Kibitz-empty-rooms">{roomList}</div>
                </div>
                {overlays}
            </>
        );
    }

    if (!resolvedRoom) {
        return (
            <>
                <div className="Kibitz-empty">
                    <div className="Kibitz-empty-message">
                        {rooms.length === 0
                            ? pgettext(
                                  "Kibitz placeholder shown when no rooms exist",
                                  "Create a Kibitz room to start watching a game with friends.",
                              )
                            : !roomId && !defaultRoom
                              ? pgettext(
                                    "Kibitz placeholder when all rooms are blocked for the current player",
                                    "No rooms are available to join right now.",
                                )
                              : pgettext("Kibitz loading state", "Loading Kibitz...")}
                    </div>
                    <div className="Kibitz-empty-rooms">{roomList}</div>
                </div>
                {overlays}
            </>
        );
    }

    return (
        <>
            <KibitzView
                room={resolvedRoom}
                gobans={gobans}
                isPortrait={isPortrait}
                isStacked={layout.mode === "stacked"}
                banner={
                    resolvedRoom.preset?.selection_status === "change_pending" &&
                    resolvedRoom.preset.change_effective_at ? (
                        <KibitzPresetChangePendingBanner
                            changeEffectiveAt={resolvedRoom.preset.change_effective_at}
                        />
                    ) : undefined
                }
                leftAside={{
                    rooms,
                    activeRoomId: resolvedRoom.id,
                    blockedRoomIds,
                    onSelectRoom,
                    onCreateRoom: onOpenCreateRoom,
                    canOpenCreateRoomFlow,
                    signInHref: createRoomSignInHref,
                    variations: activePostedVariations,
                    displayedVariations,
                    currentBoard: boardKey(resolvedRoom.current_game),
                    variationGameById,
                    selectedVariationId: secondaryPane.variation_id ?? null,
                    variationFocusRequestId,
                    blockedVariationFlashId,
                    onRecallVariation: (variationId) =>
                        onOpenVariationFromUser(variationId, true, "list"),
                    onHideVariation: onToggleVariation,
                    onCreateVariation,
                    onClearVariations,
                    variationColorIndexes,
                }}
                chat={{
                    room: resolvedRoom,
                    onCreateRoom: canOpenCreateRoomFlow ? onOpenCreateRoom : undefined,
                    items: stream,
                    getHistoryGame,
                    variations: displayedVariations,
                    onOpenVariation: (variationId, focusVariation = false) =>
                        onOpenVariationFromUser(variationId, focusVariation, "chat"),
                    variationColorIndexes,
                    onOpenChatMove,
                    onOpenChatVariation,
                    viewingBoard:
                        gobans.center && viewedGameId
                            ? {
                                  goban: gobans.center.goban,
                                  gameId: viewedGameId,
                                  isVariation: Boolean(viewingSecondary),
                                  variationName: viewingSecondary
                                      ? viewedVariation?.title
                                      : undefined,
                              }
                            : undefined,
                }}
                proposals={{
                    activeProposal,
                    queuedProposals: queuedRoomProposals,
                    onVote: onVoteProposal,
                }}
                onCreateVariation={onCreateVariation}
                onPostVariation={(boardController) =>
                    onPostVariation(boardController, secondaryPane.variation_source_board)
                }
                onBranchFromVariation={onBranchFromVariation}
                onExitVariation={onExitVariation}
                onReturnToLive={onReturnToLive}
                onRoomsOpened={onRoomsOpened}
                roomActivitySource={controller}
                roomsOnEntry={isKibitzEntryState(location.state) ? location.key : null}
                roomSettings={{
                    ready: activeRoom?.id === resolvedRoom.id,
                    canEditRoom: canManageRoom,
                    canDeleteRoom: permissions.can_delete_room,
                    onChangeBoard: handleOpenChangeBoard,
                    onSaveRoomDetails: async (title, description) =>
                        controller.updateRoomDetails(resolvedRoom.id, title, description),
                    onDeleteRoom: handleDeleteRoom,
                    onSetBroadcast:
                        canManageRoom && resolvedRoom.kind !== "preset"
                            ? (broadcast) => controller.setRoomBroadcast(resolvedRoom.id, broadcast)
                            : undefined,
                }}
            />
            {overlays}
        </>
    );
}

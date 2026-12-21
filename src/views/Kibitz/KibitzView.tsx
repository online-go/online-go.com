/*
 * Copyright (C)  Online-Go.com
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU Affero General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or (at your
 * option) any later version.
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
import { _, interpolate, pgettext } from "@/lib/translate";
import * as data from "@/lib/data";
import { usePreference } from "@/lib/preferences";
import { GobanController } from "@/lib/GobanController";
import { popover, PopOver } from "@/lib/popover";
import { GobanView, generateGobanHook, useGobanViewLayout } from "@/components/GobanView";
import type { GobanViewRef } from "@/components/GobanView";
import { GameMoreSettingsPanel } from "@/views/Game/GameMoreSettingsPanel";
import { KBShortcut } from "@/components/KBShortcut";
import type { KibitzRoomBroadcast, KibitzRoomSummary } from "@/models/kibitz";
import type { KibitzController } from "./KibitzController";
import type { KibitzRoomActivity } from "./kibitzRoomActivity";
import type { KibitzGobans } from "./useKibitzGobans";
import { KibitzLeftAside, KibitzLeftAsideProps } from "./KibitzLeftAside";
import { KibitzChatPanel, KibitzChatPanelProps } from "./KibitzChatPanel";
import { KibitzPortraitPanes } from "./KibitzPortraitPanes";
import {
    KIBITZ_DEFAULT_PORTRAIT_PANE,
    KibitzPortraitPane,
    readPortraitPane,
    readPortraitPaneAfterRooms,
    writePortraitPane,
} from "./kibitzPortraitPane";
import { KibitzVariationPanel } from "./KibitzVariationPanel";
import { KibitzVariationChip } from "./KibitzVariationChip";
import { KibitzProposalPanel, KibitzProposalPanelProps } from "./KibitzProposalPanel";
import {
    KibitzRoomSettingsPopover,
    KibitzRoomSettingsPopoverView,
} from "./KibitzRoomSettingsPopover";
import { KibitzKeyboardShortcuts } from "./KibitzKeyboardShortcuts";
import { KibitzStreamPanel } from "./KibitzStreamPanel";
import { useKibitzStream } from "./kibitzStream";
import {
    KibitzStreamPlayer,
    type KibitzStreamPlayerMode,
    popoutSupported,
    usePopoutWindow,
    useSlotRect,
} from "./KibitzStreamPlayer";
import { PlayerCards } from "@/views/Game/PlayerCards";
import { KibitzStackedPlayerHeader } from "./KibitzStackedPlayerHeader";
import { useKibitzThinHeader } from "./kibitzThinHeader";
import { KibitzMoreActionsRoomActions, openKibitzMoreActions } from "./KibitzMoreActionsPopover";
import { KibitzScoreEstimate } from "./KibitzScoreEstimate";
import { KibitzEvaluation } from "./KibitzEvaluation";
import { useKibitzScoreEstimation } from "./useKibitzScoreEstimation";
import { useKibitzHelp } from "./useKibitzHelp";
import { boardKey, gobanBoardKey, isReviewBoard } from "./kibitzBoardRef";
import { boardChatLabel, reviewPresenterNode } from "./kibitzReviewBoard";
import { useKibitzReviewPresenter } from "./useKibitzReviewPresenter";
import "./KibitzView.css";
import "@/views/Game/Players.css";

function KibitzSidebarPlayerCards({
    controller,
    estimatingScore,
}: {
    controller: GobanController | null;
    estimatingScore: boolean;
}): React.ReactElement | null {
    const { mode } = useGobanViewLayout();
    if (mode === "stacked" || !controller) {
        return null;
    }
    return (
        <div className="MainGobanView Kibitz-sidebar-player-cards">
            <PlayerCards
                historical_black={null}
                historical_white={null}
                estimating_score={estimatingScore}
                show_cached_avatar_fallback
                controller={controller}
            />
        </div>
    );
}

export interface KibitzViewProps {
    room: KibitzRoomSummary;
    gobans: KibitzGobans;
    /** True when the layout has no left aside (see `leftAsideAllowed`), so
     *  the rooms and variations lists go in the panes instead. */
    isPortrait: boolean;
    isStacked: boolean;
    leftAside: Omit<KibitzLeftAsideProps, "miniBoardController" | "onExitVariation">;
    chat: Omit<
        KibitzChatPanelProps,
        "gameController" | "coordinateGoban" | "showPeople" | "mode" | "visible" | "onUnreadChange"
    >;
    proposals: KibitzProposalPanelProps;
    onPostVariation: (controller: GobanController) => void;
    /** Starts a new draft from the live board; renders as the analysis
     *  action in the tab bar, as on the Game page. */
    onCreateVariation?: () => void;
    /** Starts a draft from the posted variation in the center. */
    onBranchFromVariation?: () => void;
    onExitVariation: () => void;
    onReturnToLive: () => void;
    /** Portrait only: the Rooms pane was selected. */
    onRoomsOpened?: () => void;
    /** Set (to the router location key) when the reader came to Kibitz
     *  without naming a room. Portrait then shows the Rooms pane first, and
     *  goes back to the stored pane once a room is picked. */
    roomsOnEntry?: string | null;
    roomActivitySource?: Pick<KibitzController, "on" | "off">;
    roomSettings: {
        /** False while the room's details and permissions are still
         *  loading; the room actions wait for them. */
        ready: boolean;
        canEditRoom: boolean;
        canDeleteRoom: boolean;
        onChangeBoard?: () => void;
        onSaveRoomDetails: (title: string, description: string) => Promise<boolean>;
        onDeleteRoom: () => Promise<boolean>;
        /** Sets or clears the room's stream; absent for users who may not. */
        onSetBroadcast?: (broadcast: KibitzRoomBroadcast | null) => Promise<boolean>;
    };
    /** Room status shown in the header. */
    banner?: React.ReactNode;
}

// The branch icon, not the tree: the tree is the New variation action, which
// shares this bar, and tooltips do not appear on touch.
const PANE_ICONS: Record<KibitzPortraitPane, string> = {
    "game-chat": "comment",
    "room-chat": "comments",
    people: "users",
    variations: "code-fork",
    rooms: "th-large",
    analysis: "sitemap",
    stream: "television",
};

// The bar's two portrait groups, in the order they are shown. Rooms and
// Variations navigate; the three on the right of the split switch what the
// pane area shows, and the analysis action follows them.
const PORTRAIT_LEFT_PANES: readonly KibitzPortraitPane[] = ["rooms", "variations"];
const PORTRAIT_CENTER_PANES: readonly KibitzPortraitPane[] = ["game-chat", "room-chat", "people"];

// The people label names the same list in both orientations: the pane in
// portrait, the column the action tab switches on in landscape.
const peopleLabel = () =>
    pgettext("Kibitz people list, as a panel heading and as the action that shows it", "People");

// Functions, not values: the strings are read after the language is set. The
// two chat contexts match the chat panel's own tab strip, so both share one
// translation.
const PANE_TITLES: Record<KibitzPortraitPane, (onReview: boolean) => string> = {
    "game-chat": boardChatLabel,
    "room-chat": () => pgettext("Kibitz chat tab for the kibitz room's chat", "Kibitz chat"),
    people: peopleLabel,
    variations: () => pgettext("Heading for the Kibitz variation list", "Variations"),
    rooms: () => pgettext("Heading of the room list in the Kibitz left aside", "Rooms"),
    analysis: () => pgettext("Action that starts a new Kibitz variation", "New variation"),
    stream: () => pgettext("Kibitz pane that shows the room's stream", "Stream"),
};

/** True while the main board is away from the room's position: behind the
 *  live game's last move, or off the presenter's node of a review. */
const useBehindLive = generateGobanHook(
    (goban: GobanController["goban"] | null) => {
        if (!goban) {
            return false;
        }
        const presenter = reviewPresenterNode(goban);
        if (presenter) {
            return goban.engine.cur_move !== presenter;
        }
        return goban.engine.cur_move.move_number < goban.engine.last_official_move.move_number;
    },
    ["cur_move", "last_official_move", "review.updated"],
);

/**
 * The Kibitz page laid out on GobanView: rooms and variations on the left,
 * the board with player bars in the center, proposals, variation controls
 * and chat on the right.
 */
export function KibitzView(props: KibitzViewProps): React.ReactElement | null {
    const { room, gobans, isPortrait, isStacked } = props;
    const help = useKibitzHelp(isStacked, gobans.centerMode === "variation");
    const thinHeader = useKibitzThinHeader();
    const [coordinateModifierDown, setCoordinateModifierDown] = React.useState(false);

    React.useEffect(() => {
        const updateCoordinateModifier = (event: KeyboardEvent) => {
            setCoordinateModifierDown(event.ctrlKey || event.metaKey || event.altKey);
        };
        const clearCoordinateModifier = () => setCoordinateModifierDown(false);

        window.addEventListener("keydown", updateCoordinateModifier);
        window.addEventListener("keyup", updateCoordinateModifier);
        window.addEventListener("blur", clearCoordinateModifier);

        return () => {
            window.removeEventListener("keydown", updateCoordinateModifier);
            window.removeEventListener("keyup", updateCoordinateModifier);
            window.removeEventListener("blur", clearCoordinateModifier);
        };
    }, []);

    React.useEffect(() => {
        document.documentElement.classList.toggle("kibitz-thin-header", thinHeader);
        return () => document.documentElement.classList.remove("kibitz-thin-header");
    }, [thinHeader]);
    const [scrollToNavigate] = usePreference("scroll-to-navigate");
    const onWheel: React.WheelEventHandler<HTMLDivElement> = React.useCallback(
        (event) => {
            if (!scrollToNavigate) {
                return;
            }
            if (event.deltaY > 0) {
                gobans.center?.nextMove();
            } else if (event.deltaY < 0) {
                gobans.center?.previousMove();
            }
        },
        [scrollToNavigate, gobans.center],
    );
    const scoreSource = gobans.playerBars ?? gobans.center;
    const scoreEstimation = useKibitzScoreEstimation(gobans.center, scoreSource, room.channel);
    // A review or demo board is not a game in play, so there is no result for
    // the score bar to track.
    const scoreBarAvailable = !isReviewBoard(room.current_game);
    const [showScoreBar, setShowScoreBar] = React.useState(false);
    const [scoreBarLabel, setScoreBarLabel] = React.useState<string | null>(null);
    const showScore = scoreEstimation.estimating || scoreBarLabel !== null;
    const scoreLabel = gobans.center ? (
        <KibitzScoreEstimate
            controller={gobans.center}
            scoreText={scoreBarLabel}
            estimating={scoreEstimation.estimating}
        />
    ) : null;
    const stopEstimate = React.useCallback(() => {
        if (gobans.center?.estimating_score) {
            gobans.center.stopEstimatingScore();
        }
    }, [gobans.center]);
    const coordinateGoban =
        gobanBoardKey(scoreSource?.goban) === boardKey(room.current_game)
            ? (gobans.center?.goban ?? null)
            : null;
    const gobanViewRef = React.useRef<GobanViewRef>(null);
    const [themeSettingsOpen, setThemeSettingsOpen] = React.useState(false);
    const settingsPopoverRef = React.useRef<PopOver | null>(null);
    const moreActionsPopoverRef = React.useRef<PopOver | null>(null);
    const isPresenter = useKibitzReviewPresenter(gobans.main?.goban ?? null);
    const stream = useKibitzStream(room.id, room.broadcast);
    const hasStream = !!room.broadcast || !!stream.channel || stream.hidden;
    // The stream panel's slot, which the docked player covers; the separate
    // pop-out window; and, in landscape, whether the reader moved the
    // player into the mini player.
    const [streamSlot, setStreamSlot] = React.useState<HTMLDivElement | null>(null);
    const streamSlotRect = useSlotRect(streamSlot);
    const popout = usePopoutWindow();
    const [preferMiniPlayer, setPreferMiniPlayer] = React.useState(false);
    const canPopout = popoutSupported();
    React.useEffect(() => {
        if (!stream.channel) {
            popout.close();
        }
    }, [stream.channel, popout.close]);
    const behindLive = useBehindLive(
        gobans.centerMode === "main" ? (gobans.main?.goban ?? null) : null,
    );

    const { onExitVariation, onRoomsOpened, roomSettings, roomActivitySource } = props;
    const onCreateVariation = React.useCallback(() => {
        stopEstimate();
        if (gobans.centerMode === "variation" && props.onBranchFromVariation) {
            props.onBranchFromVariation();
        } else {
            (props.onCreateVariation ?? props.leftAside.onCreateVariation)?.();
        }
    }, [
        gobans.centerMode,
        props.onBranchFromVariation,
        props.onCreateVariation,
        props.leftAside.onCreateVariation,
        stopEstimate,
    ]);
    const onBranchFromVariation = React.useCallback(() => {
        stopEstimate();
        props.onBranchFromVariation?.();
    }, [props.onBranchFromVariation, stopEstimate]);

    // Portrait only: which of the five panels below the board is on screen,
    // and the unread state the two chat panes report for their tab dots.
    const [pane, setPane] = React.useState(readPortraitPane);
    const { roomsOnEntry } = props;
    const handledEntry = React.useRef<string | null>(null);
    const roomsOpenedOnEntry = React.useRef(false);
    React.useEffect(() => {
        if (!isPortrait || !roomsOnEntry || handledEntry.current === roomsOnEntry) {
            return;
        }
        handledEntry.current = roomsOnEntry;
        roomsOpenedOnEntry.current = true;
        // Not written to storage: the list is shown for this entry only.
        setPane("rooms");
    }, [isPortrait, roomsOnEntry]);
    const entryRoomId = React.useRef(props.leftAside.activeRoomId);
    React.useEffect(() => {
        const roomId = props.leftAside.activeRoomId;
        if (entryRoomId.current === roomId) {
            return;
        }
        entryRoomId.current = roomId;
        if (!roomsOpenedOnEntry.current) {
            return;
        }
        roomsOpenedOnEntry.current = false;
        setPane((current) => (current === "rooms" ? readPortraitPaneAfterRooms() : current));
    }, [props.leftAside.activeRoomId]);
    const [chatUnread, setChatUnread] = React.useState({ room: false, game: false });
    const [leftAsideCollapsed, setLeftAsideCollapsed] = React.useState(
        () => data.get("kibitz.left_aside.hidden", false) === true,
    );
    const toggleLeftAside = () => {
        const next = !leftAsideCollapsed;
        data.set("kibitz.left_aside.hidden", next);
        setLeftAsideCollapsed(next);
    };
    // Posting ends the composing session, and the post itself lands in the
    // Kibitz chat, so that is where the reader is sent. The flag carries that
    // through the render where the posted variation arrives as a controller
    // of its own, which would otherwise pull the analysis pane forward again.
    const chatAfterPost = React.useRef(false);
    // What was on screen before the pane that is on it now, so a list that
    // opens over the reader's reading can put it back.
    const paneBefore = React.useRef<KibitzPortraitPane | null>(null);
    const selectPane = React.useCallback((next: KibitzPortraitPane) => {
        setPane((current) => {
            if (current !== next) {
                paneBefore.current = current;
            }
            return next;
        });
        writePortraitPane(next);
        // The reader is steering again, so a post that never produced a
        // variation to open leaves no intent behind.
        chatAfterPost.current = false;
    }, []);

    // The analysis pane holds the variation panel, so it comes forward
    // whenever the centre stops showing the live game and steps back when it
    // returns — to whichever pane the reader was on, not to a default.
    //
    // The secondary controller is in the dependencies because each draft and
    // each posted variation gets one of its own: starting a second variation
    // while the first is still open never changes `centerShowsVariation`, and
    // without this the pane would stay wherever the reader was.
    const paneBeforeAnalysis = React.useRef<KibitzPortraitPane | null>(null);
    const centerShowsVariation = gobans.centerMode !== "main";
    const secondaryController = gobans.secondary;
    // The pane state stores reader intent. Analysis is a presentation of a
    // non-live centre, so derive it for this render instead of first
    // rendering an invalid pane and repairing it in an effect.
    // A room without a stream has no stream pane, so a stored "stream"
    // falls back to the default rather than showing an empty area.
    const displayedPane: KibitzPortraitPane =
        !centerShowsVariation && pane === "analysis"
            ? (paneBeforeAnalysis.current ?? readPortraitPane())
            : pane === "stream" && !hasStream
              ? KIBITZ_DEFAULT_PORTRAIT_PANE
              : pane;
    const roomsOpen = isPortrait && displayedPane === "rooms";
    const [activity, setActivity] = React.useState(() => ({
        markers: new Map<string, KibitzRoomActivity>(),
        revision: 0,
    }));
    const { activeRoomId, blockedRoomIds, rooms } = props.leftAside;
    React.useEffect(() => {
        if (!isPortrait || !roomActivitySource) {
            return;
        }
        const onActivity = (roomId: string, reason: KibitzRoomActivity) => {
            if (roomId === activeRoomId || blockedRoomIds?.has(roomId)) {
                return;
            }
            setActivity((current) => {
                const previous = current.markers.get(roomId);
                if (previous === reason || previous === "new") {
                    return current;
                }
                const markers = new Map(current.markers);
                markers.set(roomId, reason);
                return { markers, revision: current.revision + 1 };
            });
        };
        roomActivitySource.on("room-activity", onActivity);
        return () => {
            roomActivitySource.off("room-activity", onActivity);
        };
    }, [activeRoomId, blockedRoomIds, isPortrait, roomActivitySource]);
    React.useEffect(() => {
        if (!roomsOpen) {
            return;
        }
        return () => {
            setActivity((current) => ({ ...current, markers: new Map() }));
        };
    }, [roomsOpen]);
    const roomActivity = new Map(
        rooms.flatMap(({ id }) => {
            const reason = activity.markers.get(id);
            return reason && id !== activeRoomId && !blockedRoomIds?.has(id)
                ? [[id, reason] as const]
                : [];
        }),
    );
    const showRoomActivityDot = !roomsOpen && roomActivity.size > 0;

    React.useEffect(() => {
        if (!isPortrait) {
            return;
        }
        const posted = chatAfterPost.current;
        // Posting tears the draft down a render before the posted variation
        // arrives with a controller of its own. The intent has to outlive
        // that gap, so it is spent on the controller that lands, not on the
        // render that clears the old one.
        if (posted && centerShowsVariation && !secondaryController) {
            paneBeforeAnalysis.current = null;
            return;
        }
        chatAfterPost.current = false;
        if (centerShowsVariation) {
            if (posted) {
                // The reader is on the chat and left no pane behind.
                paneBeforeAnalysis.current = null;
                return;
            }
            setPane((current) => {
                if (current === "analysis") {
                    return current;
                }
                paneBeforeAnalysis.current = current;
                return "analysis";
            });
            return;
        }
        setPane((current) => {
            if (current !== "analysis") {
                return current;
            }
            const previous = paneBeforeAnalysis.current;
            paneBeforeAnalysis.current = null;
            return previous ?? readPortraitPane();
        });
    }, [isPortrait, centerShowsVariation, secondaryController]);

    const propsOnPostVariation = props.onPostVariation;
    const onPostVariation = React.useCallback(
        (boardController: GobanController) => {
            stopEstimate();
            if (isPortrait) {
                // After the pane call, which clears the flag as a reader's
                // own navigation would.
                selectPane("room-chat");
                chatAfterPost.current = true;
            }
            propsOnPostVariation(boardController);
        },
        [isPortrait, propsOnPostVariation, selectPane, stopEstimate],
    );

    // Opening a variation by hand is the reader steering, so the analysis
    // pane comes forward as usual. Only the open the app performs itself
    // after a post — which goes through neither of these — leaves the reader
    // where the post put them.
    const chatOnOpenVariation = props.chat.onOpenVariation;
    const onOpenVariationByReader = React.useCallback(
        (variationId: string, focusVariation?: boolean) => {
            stopEstimate();
            chatAfterPost.current = false;
            chatOnOpenVariation(variationId, focusVariation);
        },
        [chatOnOpenVariation, stopEstimate],
    );
    const asideOnRecallVariation = props.leftAside.onRecallVariation;
    const onRecallVariationByReader = React.useCallback(
        (variationId: string) => {
            stopEstimate();
            chatAfterPost.current = false;
            asideOnRecallVariation(variationId);
        },
        [asideOnRecallVariation, stopEstimate],
    );

    // The room and variation lists open over whatever the reader was reading,
    // so pressing their action again puts that back rather than stranding
    // them on a list — the way pressing the analysis action again leaves the
    // draft it opened. Analysis is only worth returning to while the centre
    // still holds something to analyze.
    const centerHoldsVariation = gobans.centerMode !== "main";
    const togglePane = React.useCallback(
        (id: KibitzPortraitPane) => {
            if (pane !== id) {
                selectPane(id);
                return;
            }
            const previous = paneBefore.current;
            const usable = previous && (previous !== "analysis" || centerHoldsVariation);
            selectPane(usable ? previous : KIBITZ_DEFAULT_PORTRAIT_PANE);
        },
        [centerHoldsVariation, pane, selectPane],
    );

    // Refresh the room directory whenever the Rooms pane comes on screen,
    // including the first render, where a stored `rooms` pane is already
    // active and never goes through selectPane.
    React.useEffect(() => {
        if (isPortrait && pane === "rooms") {
            onRoomsOpened?.();
        }
    }, [isPortrait, pane, onRoomsOpened]);

    const [showPeople, setShowPeople] = React.useState(() =>
        data.get("kibitz.people_column", true),
    );
    const togglePeople = React.useCallback(() => {
        setShowPeople((previous) => {
            const next = !previous;
            data.set("kibitz.people_column", next);
            return next;
        });
    }, []);

    React.useEffect(
        () => () => {
            settingsPopoverRef.current?.close();
            settingsPopoverRef.current = null;
            moreActionsPopoverRef.current?.close();
            moreActionsPopoverRef.current = null;
        },
        [],
    );

    const openSettings = React.useCallback(
        (anchor: HTMLElement, initialView: KibitzRoomSettingsPopoverView = "menu") => {
            settingsPopoverRef.current?.close();
            const close = () => {
                settingsPopoverRef.current?.close();
                settingsPopoverRef.current = null;
            };
            settingsPopoverRef.current = popover({
                elt: (
                    <KibitzRoomSettingsPopover
                        room={room}
                        canEditRoom={roomSettings.canEditRoom}
                        canDeleteRoom={roomSettings.canDeleteRoom}
                        canChangeBoard={!!roomSettings.onChangeBoard}
                        onClose={close}
                        onRequestChangeBoard={() => {
                            close();
                            roomSettings.onChangeBoard?.();
                        }}
                        onDeleteRoom={roomSettings.onDeleteRoom}
                        onSaveRoomDetails={roomSettings.onSaveRoomDetails}
                        onSetBroadcast={roomSettings.onSetBroadcast}
                        initialView={initialView}
                    />
                ),
                below: anchor,
                minWidth: 280,
            });
        },
        [room, roomSettings],
    );

    // The room-management entries the More menu shows. They are anchored to
    // the More button, because that is what the user pressed to reach them.
    const roomActions = React.useCallback(
        (anchor: HTMLElement): KibitzMoreActionsRoomActions | undefined =>
            roomSettings.ready
                ? {
                      canEditRoom: roomSettings.canEditRoom,
                      canChangeBoard: !!roomSettings.onChangeBoard,
                      canDeleteRoom: roomSettings.canDeleteRoom,
                      onEditDetails: () => openSettings(anchor, "edit-details"),
                      onChangeBoard: () => roomSettings.onChangeBoard?.(),
                      onRoomInformation: () => openSettings(anchor, "menu"),
                  }
                : undefined,
        [openSettings, roomSettings],
    );

    // KBShortcut lets Escape through from inputs so dialogs can close; here
    // Escape in the chat or the variation name field must not close the
    // variation under the user.
    const onEscape = React.useCallback(() => {
        const active = document.activeElement as HTMLElement | null;
        if (
            active &&
            (active.tagName === "INPUT" ||
                active.tagName === "TEXTAREA" ||
                active.isContentEditable)
        ) {
            return;
        }
        if (gobans.center?.estimating_score) {
            stopEstimate();
        } else {
            onExitVariation();
        }
    }, [gobans.center, onExitVariation, stopEstimate]);

    if (!gobans.center && boardKey(room.current_game)) {
        // The live controller is created after the first commit. Render
        // nothing for that one commit, so the chat and panels mount once.
        return null;
    }

    // A room between games has no controller at all. It renders the same tree
    // as everything else — the action bar included — with this message where
    // the board would be.
    const waitingMessage = (
        <div className="KibitzView-waiting-message">
            {pgettext(
                "Shown in a kibitz preset room when no eligible live game is currently being watched",
                "Looking for a suitable live game.",
            )}
        </div>
    );

    // Where the stream plays. In portrait the stream pane is its full-size
    // place and leaving the pane shrinks it into the mini player, as a
    // video app does; in landscape the reader chooses.
    const streamPlayerMode: KibitzStreamPlayerMode = !stream.channel
        ? "off"
        : popout.window
          ? "popout"
          : (isPortrait ? displayedPane === "stream" : !preferMiniPlayer)
            ? "docked"
            : "mini";
    const dockStream = () => {
        popout.close();
        setPreferMiniPlayer(false);
        if (isPortrait) {
            selectPane("stream");
        }
    };

    const viewingOther = gobans.centerMode !== "main";
    // Player information intentionally follows useKibitzGobans' selection,
    // which can differ from the centre board when analyzing the live game.
    const playerInfoController = gobans.playerBars ?? gobans.center;
    // Landscape only: the thumbnail keeps the live game in view beside a
    // variation, and portrait has no width to spare for it — the analysis
    // pane's Back to game button is the way back there.
    //
    // By identity, not mode: as a variation opens there is one commit where
    // the mode has changed but the secondary controller does not exist yet.
    // Mounting one board div in both places breaks the next unmount.
    const miniBoardController = !isPortrait && gobans.center !== gobans.main ? gobans.main : null;
    const panelVariationId =
        gobans.centerMode === "variation" ? props.leftAside.selectedVariationId : null;
    const panelColorIndex = panelVariationId
        ? (props.leftAside.variationColorIndexes[panelVariationId] ?? null)
        : null;

    const selectedVariation = panelVariationId
        ? (props.leftAside.variations.find((v) => v.id === panelVariationId) ?? null)
        : null;
    const chipBoard = boardKey(selectedVariation);
    const chipOtherGame =
        chipBoard != null && chipBoard !== boardKey(room.current_game)
            ? (props.leftAside.variationGameById.get(chipBoard) ?? null)
            : null;
    const variationPanel =
        viewingOther && gobans.secondary ? (
            <KibitzVariationPanel
                controller={gobans.secondary}
                mode={gobans.centerMode === "draft" ? "draft" : "variation"}
                onPost={onPostVariation}
                onBackToGame={onExitVariation}
                onBranch={
                    gobans.centerMode === "variation" && props.onBranchFromVariation
                        ? onBranchFromVariation
                        : undefined
                }
                colorIndex={panelColorIndex}
            />
        ) : null;

    // The game's result sits on the title's own line, pulled to the right;
    // the game's settings are in the More actions menu.
    const resultEngine = gobans.main?.goban.engine ?? null;
    const outcome =
        resultEngine && resultEngine.phase === "finished" ? (resultEngine.outcome ?? "") : "";
    const resultWinner =
        resultEngine && resultEngine.winner != null
            ? resultEngine.players.black.id === Number(resultEngine.winner)
                ? resultEngine.players.black
                : resultEngine.players.white.id === Number(resultEngine.winner)
                  ? resultEngine.players.white
                  : null
            : null;
    const resultLine = outcome
        ? resultWinner
            ? interpolate(
                  pgettext(
                      "Result of the watched game, shown beside the Kibitz room title",
                      "{{winner}} won by {{outcome}}",
                  ),
                  { winner: resultWinner.username, outcome },
              )
            : outcome
        : null;

    const variationChip =
        gobans.centerMode === "main" ? null : (
            <KibitzVariationChip
                mode={gobans.centerMode === "draft" ? "draft" : "variation"}
                variation={selectedVariation}
                colorIndex={panelColorIndex}
                otherGame={chipOtherGame}
                onClose={onExitVariation}
            />
        );

    // Landscape only. Portrait reaches the same lists through the panes, and
    // the mini board must be mounted in one place at a time.
    const leftAside = isPortrait ? null : (
        <KibitzLeftAside
            {...props.leftAside}
            collapsed={leftAsideCollapsed}
            onToggleCollapsed={toggleLeftAside}
            onCreateVariation={props.leftAside.onCreateVariation ? onCreateVariation : undefined}
            onRecallVariation={onRecallVariationByReader}
            miniBoardController={miniBoardController}
            createVariationDisabled={!gobans.main}
            onExitVariation={onExitVariation}
        />
    );

    return (
        <GobanView
            ref={gobanViewRef}
            controller={gobans.center}
            onWheel={onWheel}
            className={`Kibitz${thinHeader ? " Kibitz-thin-header" : ""}${
                coordinateModifierDown ? " Kibitz-coordinate-shortcut-active" : ""
            }`}
            header={
                // The header says what the centre is showing. Watching the
                // game that is the room and its result; showing a variation,
                // the variation alone, since the room is what the reader
                // closes back to rather than what they are looking at.
                <div className="Kibitz-header" ref={help.roomRef}>
                    {scoreBarAvailable && gobans.center && gobans.main && (
                        <KibitzEvaluation
                            controller={gobans.center}
                            source={
                                gobans.center.goban.engine.game_id &&
                                gobans.center.goban.engine.game_id !==
                                    gobans.main.goban.engine.game_id
                                    ? gobans.center
                                    : gobans.main
                            }
                            key={`${gobans.center.goban.engine.game_id || room.current_game?.game_id || 0}:${gobans.center.goban.engine.move_tree?.id}`}
                            gameId={
                                gobans.center.goban.engine.game_id ||
                                room.current_game?.game_id ||
                                0
                            }
                            enabled={showScoreBar}
                            onLabelChange={setScoreBarLabel}
                        />
                    )}

                    {variationChip ? (
                        <div ref={help.variationRef}>{variationChip}</div>
                    ) : (
                        <div className="Kibitz-header-titleRow">
                            <span
                                className="Kibitz-room-title"
                                data-game-id={room.current_game?.game_id}
                            >
                                {room.title}
                            </span>
                            {resultLine ? (
                                <span className="Kibitz-header-result">{resultLine}</span>
                            ) : null}
                        </div>
                    )}
                    {props.banner}
                </div>
            }
            leftAside={leftAside}
            leftAsideMinWidth={240}
            leftAsideCollapsedWidth={leftAsideCollapsed ? 28 : undefined}
            centerPlaceholder={waitingMessage}
            boardNotice={
                // Only the main board is the demo board: a draft or a
                // variation in the centre is the presenter's own.
                isPresenter && gobans.centerMode === "main" ? (
                    <div
                        className="Kibitz-presenting-notice"
                        title={pgettext(
                            "Tooltip on the notice a demo board's presenter sees above the board in a Kibitz room",
                            "Stones you place on this board go to the demo board, for everyone in the room.",
                        )}
                    >
                        {pgettext(
                            "Notice a demo board's presenter sees directly above the board in a Kibitz room",
                            "You are presenting",
                        )}
                    </div>
                ) : undefined
            }
            aboveBoard={
                <KibitzStackedPlayerHeader
                    controller={playerInfoController}
                    estimatingScore={
                        scoreEstimation.estimating && playerInfoController === gobans.center
                    }
                />
            }
            belowBoard={isPortrait && showScore ? scoreLabel : null}
            /* Kibitz presents both players together in the sidebar on every
             * horizontal layout, and in the compact header when stacked. */
            playerBars={false}
            portraitSplit
            portraitPanelMinHeightRem={thinHeader ? 6 : undefined}
        >
            {gobans.center && <KibitzKeyboardShortcuts />}
            <KibitzStreamPlayer
                channel={stream.channel}
                mode={streamPlayerMode}
                slotRect={streamSlotRect}
                popoutWindow={popout.window}
                canPopout={canPopout}
                onExpand={dockStream}
                onPopout={() => void popout.open()}
                onClose={stream.hide}
            />
            {(viewingOther || scoreEstimation.estimating) && (
                <KBShortcut shortcut="esc" action={onEscape} />
            )}

            <GobanView.Tab id="kibitz-main" type="always">
                <KibitzSidebarPlayerCards
                    controller={playerInfoController}
                    estimatingScore={
                        scoreEstimation.estimating && playerInfoController === gobans.center
                    }
                />
                {!isPortrait && showScore && scoreLabel}
                <KibitzProposalPanel {...props.proposals} />
                {!isPortrait && variationPanel}
                {isPortrait ? (
                    <KibitzPortraitPanes
                        active={displayedPane}
                        roomActivity={roomActivity}
                        chat={{
                            ...props.chat,
                            onOpenVariation: onOpenVariationByReader,
                            gameController: gobans.main,
                            coordinateGoban,
                            showPeople: false,
                            onUnreadChange: setChatUnread,
                        }}
                        leftAside={{
                            ...props.leftAside,
                            onCreateVariation: props.leftAside.onCreateVariation
                                ? onCreateVariation
                                : undefined,
                            onRecallVariation: onRecallVariationByReader,
                            miniBoardController: null,
                            // Same condition as the analysis action in the
                            // tab bar: nothing to make a variation of.
                            createVariationDisabled: !gobans.main,
                            onExitVariation,
                        }}
                        roomChannel={room.channel}
                        analysis={variationPanel}
                        analysisPending={viewingOther && !gobans.secondary}
                        stream={
                            hasStream ? (
                                <KibitzStreamPanel
                                    broadcast={room.broadcast}
                                    stream={stream}
                                    fill
                                    onSlot={setStreamSlot}
                                    playerMode={streamPlayerMode}
                                    canPopout={canPopout}
                                    onPopout={() => void popout.open()}
                                    onDock={dockStream}
                                />
                            ) : undefined
                        }
                    />
                ) : (
                    <>
                        {hasStream ? (
                            <KibitzStreamPanel
                                broadcast={room.broadcast}
                                stream={stream}
                                onSlot={setStreamSlot}
                                playerMode={streamPlayerMode}
                                canPopout={canPopout}
                                onMini={() => setPreferMiniPlayer(true)}
                                onPopout={() => void popout.open()}
                                onDock={dockStream}
                            />
                        ) : null}
                        <KibitzChatPanel
                            {...props.chat}
                            onOpenVariation={onOpenVariationByReader}
                            gameController={gobans.main}
                            coordinateGoban={coordinateGoban}
                            showPeople={showPeople}
                        />
                    </>
                )}
            </GobanView.Tab>

            <GobanView.Tab
                id="kibitz-more-settings"
                type="takeover"
                hideFromBar
                hideCloseButton
                keepGobanVisible
                title={_("Settings")}
                onToggle={setThemeSettingsOpen}
            >
                {themeSettingsOpen && (
                    <GameMoreSettingsPanel
                        onClose={() => gobanViewRef.current?.setActiveTakeover(null)}
                    />
                )}
            </GobanView.Tab>

            {isPortrait &&
                PORTRAIT_LEFT_PANES.map((id) => (
                    <GobanView.Tab
                        key={id}
                        id={`kibitz-pane-${id}`}
                        type="action"
                        align="left"
                        buttonRef={isStacked && id === "rooms" ? help.roomSwitcherRef : undefined}
                        icon={
                            id === "rooms" && showRoomActivityDot ? (
                                <span className="Kibitz-pane-icon">
                                    <i className={`fa fa-${PANE_ICONS.rooms}`} aria-hidden="true" />
                                    <span
                                        key={activity.revision}
                                        className="Kibitz-pane-unread Kibitz-rooms-activity"
                                        aria-hidden="true"
                                    />
                                </span>
                            ) : (
                                PANE_ICONS[id]
                            )
                        }
                        title={
                            id === "rooms" && showRoomActivityDot
                                ? pgettext("Kibitz Rooms tab with an alert", "Rooms (new activity)")
                                : isStacked && id === "rooms"
                                  ? pgettext("Kibitz mobile toolbar button", "Switch rooms")
                                  : PANE_TITLES[id](isReviewBoard(room.current_game))
                        }
                        active={displayedPane === id}
                        onClick={() => {
                            if (id === "rooms") {
                                help.acknowledgeRoomSwitcher();
                            }
                            togglePane(id);
                        }}
                    />
                ))}

            {isPortrait &&
                (hasStream
                    ? (["stream", ...PORTRAIT_CENTER_PANES] as const)
                    : PORTRAIT_CENTER_PANES
                ).map((id) => (
                    <GobanView.Tab
                        key={id}
                        id={`kibitz-pane-${id}`}
                        type="action"
                        align="center"
                        icon={
                            <span className="Kibitz-pane-icon">
                                <i className={`fa fa-${PANE_ICONS[id]}`} />
                                {((id === "game-chat" && chatUnread.game) ||
                                    (id === "room-chat" && chatUnread.room)) &&
                                pane !== id ? (
                                    <span className="Kibitz-pane-unread" />
                                ) : null}
                            </span>
                        }
                        title={PANE_TITLES[id](isReviewBoard(room.current_game))}
                        active={pane === id}
                        onClick={() => selectPane(id)}
                    />
                ))}

            {props.onCreateVariation && (
                <GobanView.Tab
                    id="kibitz-new-variation"
                    type="action"
                    align="center"
                    icon="sitemap"
                    title={pgettext("Action that starts a new Kibitz variation", "New variation")}
                    active={
                        isPortrait ? displayedPane === "analysis" : gobans.centerMode === "draft"
                    }
                    disabled={!gobans.main}
                    onClick={() => {
                        // Pressing it again on the pane it opened leaves the draft.
                        // Reaching the pane from elsewhere only switches: a draft
                        // is not discarded by navigation.
                        if (gobans.centerMode === "draft") {
                            if (!isPortrait || pane === "analysis") {
                                onExitVariation();
                            } else {
                                selectPane("analysis");
                            }
                            return;
                        }
                        if (isPortrait && viewingOther) {
                            selectPane("analysis");
                            return;
                        }
                        onCreateVariation();
                    }}
                />
            )}

            <GobanView.Tab
                id="kibitz-estimate-score"
                type="action"
                align="center"
                icon="tachometer"
                title={_("Estimate score")}
                active={scoreEstimation.estimating}
                disabled={scoreEstimation.disabled && !scoreEstimation.estimating}
                onClick={scoreEstimation.toggle}
            />

            {scoreBarAvailable && (
                <GobanView.Tab
                    id="kibitz-score-bar"
                    type="action"
                    align="center"
                    icon="balance-scale"
                    title={pgettext("Kibitz action that shows the score bar", "Score bar")}
                    active={showScoreBar}
                    disabled={scoreEstimation.disabled && !showScoreBar}
                    onClick={() => setShowScoreBar((shown) => !shown)}
                />
            )}

            {!isPortrait && (
                <GobanView.Tab
                    id="kibitz-people"
                    type="action"
                    align="center"
                    icon="users"
                    title={peopleLabel()}
                    active={showPeople}
                    onClick={togglePeople}
                />
            )}

            {!viewingOther && behindLive && (
                <GobanView.Tab
                    id="kibitz-return-to-live"
                    type="action"
                    align="right"
                    icon="forward"
                    title={pgettext(
                        "Action that jumps a Kibitz board to the latest move",
                        "Return to live",
                    )}
                    onClick={props.onReturnToLive}
                />
            )}

            <GobanView.Tab
                id="kibitz-more"
                type="action"
                align="right"
                icon="ellipsis-h"
                title={_("More actions")}
                onClick={(event) => {
                    if (!event) {
                        return;
                    }
                    const anchor = event.currentTarget;
                    moreActionsPopoverRef.current?.close();
                    moreActionsPopoverRef.current = openKibitzMoreActions(anchor, {
                        controller: gobans.main,
                        compact: isPortrait,
                        onShowThemeSettings: () =>
                            gobanViewRef.current?.setActiveTakeover("kibitz-more-settings"),
                        roomActions: roomActions(anchor),
                    });
                }}
            />
        </GobanView>
    );
}

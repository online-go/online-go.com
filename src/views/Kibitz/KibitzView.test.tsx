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
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as DynamicHelp from "react-dynamic-help";
import * as data from "@/lib/data";
import * as preferences from "@/lib/preferences";
import { close_all_popovers } from "@/lib/popover";
import type { GobanController } from "@/lib/GobanController";
import type { KibitzRoomUser, KibitzVariationSummary, KibitzWatchedGame } from "@/models/kibitz";
import { KIBITZ_INTRO_FLOW, KIBITZ_ROOM_SWITCHER_TARGET } from "./KibitzHelpFlows";
import { KibitzView, KibitzViewProps } from "./KibitzView";

jest.mock("./KibitzEvaluation", () => ({
    KibitzEvaluation: () => <div data-testid="evaluation" />,
}));
jest.mock("@/components/Player", () => ({
    __esModule: true,
    Player: ({ user }: { user?: { username?: string } }) => (
        <span data-testid="Player">{user?.username ?? ""}</span>
    ),
}));
jest.mock("@/components/KBShortcut", () => ({
    __esModule: true,
    KBShortcut: ({ shortcut, action }: { shortcut: string; action: () => void }) => {
        React.useEffect(() => {
            const onKey = (event: KeyboardEvent) => {
                if (shortcut === "esc" && event.key === "Escape") {
                    action();
                }
            };
            document.addEventListener("keydown", onKey);
            return () => document.removeEventListener("keydown", onKey);
        }, [shortcut, action]);
        return null;
    },
}));
jest.mock("@/components/GobanContainer", () => ({
    __esModule: true,
    GobanContainer: ({ onWheel }: { onWheel?: React.WheelEventHandler<HTMLDivElement> }) => (
        <div data-testid="goban-container" onWheel={onWheel} />
    ),
}));
jest.mock("@/components/GobanView/PlayerBar", () => ({
    __esModule: true,
    PlayerBar: ({ color }: { color: string }) => <div data-testid={`bar-${color}`} />,
}));
jest.mock("@/views/Game/CompactPlayerHeader", () => ({
    __esModule: true,
    CompactPlayerHeader: ({
        controller,
    }: {
        controller?: { goban?: { config?: { game_id?: number } } };
    }) => (
        <div
            data-testid="compact-player-header"
            data-game-id={controller?.goban?.config?.game_id ?? ""}
        />
    ),
}));
jest.mock("./KibitzStackedPlayerHeader", () => ({
    __esModule: true,
    KibitzStackedPlayerHeader: ({
        controller,
        fallbackBlackPlayer,
        fallbackWhitePlayer,
    }: {
        controller?: { goban?: { config?: { game_id?: number } } } | null;
        fallbackBlackPlayer?: { id: number; username: string };
        fallbackWhitePlayer?: { id: number; username: string };
    }) => (
        <>
            <div
                data-testid="stacked-player-header"
                data-black-id={fallbackBlackPlayer?.id}
                data-black-username={fallbackBlackPlayer?.username}
                data-white-id={fallbackWhitePlayer?.id}
                data-white-username={fallbackWhitePlayer?.username}
            />
            <div
                data-testid="compact-player-header"
                data-game-id={controller?.goban?.config?.game_id ?? ""}
            />
        </>
    ),
}));
jest.mock("@/views/Game/PlayerCards", () => ({
    __esModule: true,
    PlayerCards: ({
        controller,
    }: {
        controller?: { goban?: { config?: { game_id?: number } } };
    }) => (
        <div data-testid="player-cards" data-game-id={controller?.goban?.config?.game_id ?? ""}>
            <div className="player-container" />
            <div className="player-container" />
        </div>
    ),
}));
jest.mock("@/components/GobanView/MoveNumberControl", () => ({
    __esModule: true,
    MoveNumberControl: () => <div data-testid="slider" />,
}));
jest.mock("./KibitzLeftAside", () => ({
    __esModule: true,
    KibitzLeftAside: ({ miniBoardController }: { miniBoardController: unknown }) => (
        <div data-testid="left-aside" data-mini={miniBoardController ? "yes" : "no"} />
    ),
}));
jest.mock("./KibitzChatPanel", () => ({
    __esModule: true,
    KibitzChatPanel: () => <div data-testid="chat" />,
}));
jest.mock("./KibitzPortraitPanes", () => ({
    __esModule: true,
    // The analysis node is rendered so tests can reach the variation panel,
    // which portrait puts inside this pane.
    KibitzPortraitPanes: ({ active, analysis }: { active: string; analysis: React.ReactNode }) => (
        <div data-testid="portrait-panes" data-active={active}>
            {analysis}
        </div>
    ),
}));
jest.mock("./KibitzVariationPanel", () => ({
    __esModule: true,
    KibitzVariationPanel: ({
        mode,
        onPost,
        onBranch,
    }: {
        mode: string;
        onPost: () => void;
        onBranch?: () => void;
    }) => (
        <div data-testid={`variation-panel-${mode}`}>
            <button type="button" onClick={() => onPost()}>
                mock post
            </button>
            {onBranch && (
                <button type="button" onClick={onBranch}>
                    mock branch
                </button>
            )}
        </div>
    ),
}));
jest.mock("./KibitzProposalPanel", () => ({
    __esModule: true,
    KibitzProposalPanel: () => <div data-testid="proposals" />,
}));
jest.mock("./KibitzRoomSettingsPopover", () => ({
    __esModule: true,
    KibitzRoomSettingsPopover: () => null,
}));
jest.mock("@/lib/hooks", () => ({
    ...jest.requireActual("@/lib/hooks"),
    useUser: () => ({ id: 1, anonymous: false }),
}));
jest.mock("@/components/GobanThemePicker/GobanThemePicker", () => ({
    GobanThemePicker: () => null,
}));
jest.mock("@/views/Settings/ThemePreferences", () => ({ ThemePreferences: () => null }));
jest.mock("@/views/Settings/GamePreferences", () => ({ GamePreferences: () => null }));

function fakeController(curMove = 5, lastOfficialMove = 5): GobanController {
    return {
        canEstimateScore: jest.fn(() => true),
        estimateScore: jest.fn(),
        stopEstimatingScore: jest.fn(),
        nextMove: jest.fn(),
        previousMove: jest.fn(),
        goban: {
            config: { game_id: 100 },
            engine: {
                config: { black_player_id: 2, white_player_id: 3 },
                rules: "japanese",
                players: { black: { id: 1 }, white: { id: 2 } },
                playerColor: () => "invalid",
                rengo: false,
                cur_move: { move_number: curMove },
                last_official_move: { move_number: lastOfficialMove },
            },
            on: jest.fn(),
            off: jest.fn(),
        },
        on: jest.fn(),
        off: jest.fn(),
    } as unknown as GobanController;
}

function baseProps(overrides: Partial<KibitzViewProps> = {}): KibitzViewProps {
    const main = fakeController();
    return {
        room: { id: "r1", title: "Room", channel: "kibitz-r1" } as KibitzViewProps["room"],
        gobans: {
            main,
            secondary: null,
            center: main,
            centerMode: "main",
            playerBars: main,
            isDraftDirty: () => false,
        },
        isPortrait: false,
        isStacked: overrides.isPortrait ?? false,
        leftAside: variationLeftAside(),
        chat: {} as KibitzViewProps["chat"],
        proposals: { activeProposal: undefined, queuedProposals: [], onVote: jest.fn() },
        onPostVariation: jest.fn(),
        onExitVariation: jest.fn(),
        onReturnToLive: jest.fn(),
        roomSettings: {
            ready: true,
            canEditRoom: false,
            canDeleteRoom: false,
            onSaveRoomDetails: jest.fn(),
            onDeleteRoom: jest.fn(),
        },
        ...overrides,
    };
}

function makeRoomUser(id: number, username: string): KibitzRoomUser {
    return { id, username, ranking: 0, professional: false, ui_class: "" };
}

function makeVariation(overrides: Partial<KibitzVariationSummary> = {}): KibitzVariationSummary {
    return {
        id: "v1",
        room_id: "r1",
        game_id: 100,
        creator: makeRoomUser(1, "alice"),
        created_at: 0,
        viewer_count: 0,
        current_viewers: [],
        title: "Tenuki instead",
        ...overrides,
    };
}

function makeWatchedGame(overrides: Partial<KibitzWatchedGame> = {}): KibitzWatchedGame {
    return {
        game_id: 42,
        board_size: "19x19",
        title: "Round 3",
        black: makeRoomUser(1, "b"),
        white: makeRoomUser(2, "w"),
        ...overrides,
    };
}

/** The left aside as KibitzInner supplies it, with nothing in it. */
function variationLeftAside(
    overrides: Partial<KibitzViewProps["leftAside"]> = {},
): KibitzViewProps["leftAside"] {
    return {
        rooms: [],
        activeRoomId: "r1",
        blockedRoomIds: new Set(),
        onSelectRoom: jest.fn(),
        canOpenCreateRoomFlow: false,
        signInHref: "/login",
        variations: [],
        currentBoard: "game:100",
        variationGameById: new Map(),
        selectedVariationId: null,
        variationFocusRequestId: 0,
        blockedVariationFlashId: null,
        onRecallVariation: jest.fn(),
        onHideVariation: jest.fn(),
        variationColorIndexes: {},
        ...overrides,
    };
}

// jsdom reports a 1024x768 window, which GobanView resolves as a horizontal
// desktop layout unless a test sets a compact viewport explicitly.
describe("KibitzView", () => {
    test.each([false, true])("keeps room status in the header (portrait: %s)", (isPortrait) => {
        const props = baseProps({ isPortrait, banner: <span>Next game in 0:30</span> });
        const { rerender } = render(<KibitzView {...props} />);
        expect(screen.getByText("Next game in 0:30").closest(".Kibitz-header")).not.toBeNull();
        const secondary = fakeController();
        rerender(
            <KibitzView
                {...props}
                gobans={{ ...props.gobans, center: secondary, secondary, centerMode: "variation" }}
            />,
        );
        expect(screen.getByText("Next game in 0:30").closest(".Kibitz-header")).not.toBeNull();
    });

    test("offers the score bar on a game but not on a review or demo board", () => {
        const props = baseProps();
        const { rerender } = render(<KibitzView {...props} />);
        expect(screen.getByTitle("Score bar")).toBeInTheDocument();
        expect(screen.getByTestId("evaluation")).toBeInTheDocument();
        rerender(
            <KibitzView
                {...props}
                room={{
                    ...props.room,
                    current_game: { ...props.room.current_game!, game_id: undefined, review_id: 7 },
                }}
            />,
        );
        expect(screen.queryByTitle("Score bar")).toBeNull();
        expect(screen.queryByTestId("evaluation")).toBeNull();
    });

    test("horizontal mode shows sidebar cards before Kibitz content and no board bars", () => {
        const props = baseProps({ banner: <div data-testid="banner" /> });
        const { container } = render(<KibitzView {...props} />);
        expect(container.querySelector(".Kibitz-header")).toContainElement(
            screen.getByTestId("evaluation"),
        );
        expect(screen.getByTestId("goban-container")).toBeInTheDocument();
        expect(screen.getByTestId("player-cards")).toHaveAttribute("data-game-id", "100");
        expect(container.querySelectorAll(".player-container")).toHaveLength(2);
        expect(container.querySelectorAll(".GobanView-player-bar")).toHaveLength(0);
        const panel = container.querySelector(
            ".GobanView-sidebar-content .GobanView-tab-panel.always",
        )!;
        expect(panel.firstElementChild).toHaveClass("Kibitz-sidebar-player-cards");
        expect(screen.getByTestId("banner").closest(".Kibitz-header")).not.toBeNull();
        expect(panel.children[0].compareDocumentPosition(screen.getByTestId("proposals"))).toBe(
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
        expect(screen.getByTestId("chat")).toBeInTheDocument();
        expect(screen.queryByTestId(/variation-panel/)).toBeNull();
        expect(screen.getByTestId("left-aside")).toHaveAttribute("data-mini", "no");
        expect(screen.getByTitle("More actions")).toBeInTheDocument();
        expect(screen.queryByTitle("Settings")).toBeNull();
    });

    test.each([false, true])(
        "opens board settings and More options from the actions menu (portrait: %s)",
        async (isPortrait) => {
            const originalPosition = preferences.get("label-positioning");
            const originalResizeObserver = window.ResizeObserver;
            window.ResizeObserver = class {
                observe() {}
                unobserve() {}
                disconnect() {}
            };
            preferences.set("label-positioning", "top-right");
            const user = userEvent.setup();
            try {
                render(<KibitzView {...baseProps({ isPortrait })} />);
                await user.click(screen.getByTitle("More actions"));
                await user.click(screen.getByRole("button", { name: "Settings" }));

                expect(screen.getByRole("slider", { name: "Volume" })).toBeInTheDocument();
                expect(screen.getByText("Theme")).toBeInTheDocument();
                expect(
                    screen.getByRole("radiogroup", { name: "Move controls" }),
                ).toBeInTheDocument();
                const coordinates = screen.getByRole("combobox", { name: "Coordinates" });
                expect(coordinates).toHaveValue("top-right");
                await user.selectOptions(coordinates, "none");
                expect(preferences.get("label-positioning")).toBe("none");
                await user.selectOptions(coordinates, "all");
                expect(preferences.get("label-positioning")).toBe("all");

                await user.click(screen.getByRole("button", { name: "More options" }));
                expect(screen.getByRole("heading", { name: "Themes & Visuals" })).toBeVisible();
                expect(screen.getByRole("heading", { name: "Game Preferences" })).toBeVisible();
                expect(screen.getByTestId("goban-container")).toBeVisible();
                await user.click(screen.getByRole("button", { name: "Done" }));
                expect(screen.queryByRole("heading", { name: "Themes & Visuals" })).toBeNull();
            } finally {
                close_all_popovers();
                window.ResizeObserver = originalResizeObserver;
                preferences.set("label-positioning", originalPosition);
            }
        },
    );

    test("draft mode shows the draft panel and the mini board", () => {
        const props = baseProps();
        const secondary = fakeController();
        props.gobans = { ...props.gobans, secondary, center: secondary, centerMode: "draft" };
        render(<KibitzView {...props} />);
        expect(screen.getByTestId("variation-panel-draft")).toBeInTheDocument();
        expect(screen.getByTestId("left-aside")).toHaveAttribute("data-mini", "yes");
        // No Return to game tab: the variation panel's own Back to game
        // button, the mini board and Escape are the ways out.
        expect(screen.queryByTitle("Return to game")).toBeNull();
    });

    test("variation mode shows the read-only panel", () => {
        const props = baseProps();
        const secondary = fakeController();
        props.gobans = { ...props.gobans, secondary, center: secondary, centerMode: "variation" };
        render(<KibitzView {...props} />);
        expect(screen.getByTestId("variation-panel-variation")).toBeInTheDocument();
    });

    test("a variation of a different game names that game in the header chip", () => {
        const otherGame = makeWatchedGame({ game_id: 42, title: "Round 3" });
        const variation = makeVariation({ id: "v1", game_id: 42, title: "Tenuki instead" });
        const props = baseProps({
            room: {
                id: "r1",
                title: "Room",
                channel: "kibitz-r1",
                current_game: { game_id: 100 },
            } as unknown as KibitzViewProps["room"],
            leftAside: variationLeftAside({
                variations: [variation],
                selectedVariationId: "v1",
                variationGameById: new Map([["game:42" as const, otherGame]]),
            }),
        });
        const secondary = fakeController();
        props.gobans = { ...props.gobans, secondary, center: secondary, centerMode: "variation" };
        render(<KibitzView {...props} />);
        // Assert the variation itself resolved (not just that some text
        // matched), so a fixture that leaves `selectedVariation` null can't
        // pass this test for the wrong reason.
        expect(screen.getByText("Tenuki instead")).toBeInTheDocument();
        expect(screen.getByText(/Round 3/)).toBeInTheDocument();
    });

    test("a variation of the room's current game shows no other-game label", () => {
        const variation = makeVariation({ id: "v1", game_id: 100, title: "Tenuki instead" });
        const props = baseProps({
            room: {
                id: "r1",
                title: "Room",
                channel: "kibitz-r1",
                current_game: { game_id: 100 },
            } as unknown as KibitzViewProps["room"],
            leftAside: variationLeftAside({
                variations: [variation],
                selectedVariationId: "v1",
                variationGameById: new Map([
                    [
                        "game:100" as const,
                        makeWatchedGame({ game_id: 100, title: "Should not appear" }),
                    ],
                ]),
            }),
        });
        const secondary = fakeController();
        props.gobans = { ...props.gobans, secondary, center: secondary, centerMode: "variation" };
        const { container } = render(<KibitzView {...props} />);
        expect(screen.getByText("Tenuki instead")).toBeInTheDocument();
        expect(container.querySelector(".KibitzVariationChip-game")).toBeNull();
    });

    test("a variation of an untracked older game renders without the label", () => {
        const variation = makeVariation({ id: "v1", game_id: 42, title: "Tenuki instead" });
        const props = baseProps({
            room: {
                id: "r1",
                title: "Room",
                channel: "kibitz-r1",
                current_game: { game_id: 100 },
            } as unknown as KibitzViewProps["room"],
            leftAside: variationLeftAside({
                variations: [variation],
                selectedVariationId: "v1",
                variationGameById: new Map(),
            }),
        });
        const secondary = fakeController();
        props.gobans = { ...props.gobans, secondary, center: secondary, centerMode: "variation" };
        const { container } = render(<KibitzView {...props} />);
        expect(screen.getByText("Tenuki instead")).toBeInTheDocument();
        expect(container.querySelector(".KibitzVariationChip-game")).toBeNull();
    });

    test("a main board behind the official tail offers Return to live", () => {
        const main = fakeController(3, 5);
        const props = baseProps({
            gobans: {
                main,
                secondary: null,
                center: main,
                centerMode: "main",
                playerBars: main,
                isDraftDirty: () => false,
            },
        });
        render(<KibitzView {...props} />);
        expect(screen.getByTitle("Return to live")).toBeInTheDocument();
    });

    test("a variation opening before its controller exists mounts one board", () => {
        const main = fakeController();
        const props = baseProps({
            gobans: {
                main,
                secondary: null,
                center: main,
                centerMode: "variation",
                playerBars: main,
                isDraftDirty: () => false,
            },
        });
        render(<KibitzView {...props} />);
        expect(screen.getAllByTestId("goban-container")).toHaveLength(1);
        expect(screen.getByTestId("left-aside")).toHaveAttribute("data-mini", "no");
    });

    test("a room with no board shows the waiting message, rooms and chat", () => {
        const props = baseProps({
            gobans: {
                main: null,
                secondary: null,
                center: null,
                centerMode: "main",
                playerBars: null,
                isDraftDirty: () => false,
            },
        });
        render(<KibitzView {...props} />);
        expect(screen.getByText("Looking for a suitable live game.")).toBeInTheDocument();
        expect(screen.getByTestId("chat")).toBeInTheDocument();
        expect(screen.getByTestId("left-aside")).toBeInTheDocument();
        expect(screen.queryByTestId("goban-container")).toBeNull();
        expect(screen.queryByTestId("player-cards")).toBeNull();
    });

    test.each([
        [844, 390, "compactHorizontal"],
        [1280, 800, "fullHorizontal"],
    ])(
        "horizontal player cards follow the selected controller at %ix%i (%s)",
        (width, height, mode) => {
            const previousSize = {
                width: window.innerWidth,
                height: window.innerHeight,
                clientWidth: document.documentElement.clientWidth,
                clientHeight: document.documentElement.clientHeight,
            };
            Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
            Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
            Object.defineProperty(document.documentElement, "clientWidth", {
                configurable: true,
                value: width,
            });
            Object.defineProperty(document.documentElement, "clientHeight", {
                configurable: true,
                value: height,
            });
            window.dispatchEvent(new Event("resize"));

            const props = baseProps();
            const otherGame = fakeController();
            otherGame.goban.config.game_id = 200;
            props.gobans = {
                ...props.gobans,
                secondary: otherGame,
                center: otherGame,
                centerMode: "variation",
                playerBars: props.gobans.main,
            };
            const view = render(<KibitzView {...props} />);
            try {
                const root = view.container.querySelector(".GobanView.Kibitz")!;
                expect(root).toHaveClass(
                    mode === "fullHorizontal" ? "has-left-aside" : "compactHorizontal",
                );
                expect(screen.getByTestId("player-cards")).toHaveAttribute("data-game-id", "100");
                expect(root.querySelectorAll(".GobanView-player-bar")).toHaveLength(0);

                view.rerender(
                    <KibitzView {...props} gobans={{ ...props.gobans, playerBars: otherGame }} />,
                );
                expect(screen.getByTestId("player-cards")).toHaveAttribute("data-game-id", "200");
            } finally {
                view.unmount();
                Object.defineProperty(window, "innerWidth", {
                    configurable: true,
                    value: previousSize.width,
                });
                Object.defineProperty(window, "innerHeight", {
                    configurable: true,
                    value: previousSize.height,
                });
                Object.defineProperty(document.documentElement, "clientWidth", {
                    configurable: true,
                    value: previousSize.clientWidth,
                });
                Object.defineProperty(document.documentElement, "clientHeight", {
                    configurable: true,
                    value: previousSize.clientHeight,
                });
                window.dispatchEvent(new Event("resize"));
            }
        },
    );

    describe("portrait", () => {
        beforeEach(() => {
            data.remove("kibitz.portrait_pane");
            data.remove("kibitz.chat_tab");
        });

        test("shows the panes instead of the chat and the left aside", () => {
            render(<KibitzView {...baseProps({ isPortrait: true })} />);
            for (const title of [
                "Game chat",
                "Kibitz chat",
                "People",
                "Variations",
                "Switch rooms",
            ]) {
                expect(screen.getByTitle(title)).toBeInTheDocument();
            }
            expect(screen.getByTestId("portrait-panes")).toHaveAttribute(
                "data-active",
                "room-chat",
            );
            expect(screen.queryByTestId("chat")).toBeNull();
            expect(screen.queryByTestId("left-aside")).toBeNull();
        });

        test("uses room fallbacks and the selected controller for the compact header", () => {
            const previousSize = {
                width: window.innerWidth,
                height: window.innerHeight,
                clientWidth: document.documentElement.clientWidth,
                clientHeight: document.documentElement.clientHeight,
            };
            Object.defineProperty(window, "innerWidth", { configurable: true, value: 390 });
            Object.defineProperty(window, "innerHeight", { configurable: true, value: 844 });
            Object.defineProperty(document.documentElement, "clientWidth", {
                configurable: true,
                value: 390,
            });
            Object.defineProperty(document.documentElement, "clientHeight", {
                configurable: true,
                value: 844,
            });
            window.dispatchEvent(new Event("resize"));

            // The outer left-aside flag is intentionally not the source of
            // truth for player placement; GobanView resolves this viewport
            // as stacked even when that flag is false.
            const props = baseProps({ isPortrait: false });
            props.room = {
                ...props.room,
                current_game: makeWatchedGame({
                    game_id: 100,
                    black: makeRoomUser(31, "Demo Black"),
                    white: makeRoomUser(32, "Demo White"),
                }),
            };
            const main = props.gobans.main!;
            const otherGame = fakeController();
            otherGame.goban.config.game_id = 200;
            props.gobans = {
                ...props.gobans,
                secondary: otherGame,
                center: otherGame,
                centerMode: "variation",
                playerBars: main,
            };

            const view = render(<KibitzView {...props} />);
            try {
                expect(screen.getByTestId("compact-player-header")).toHaveAttribute(
                    "data-game-id",
                    "100",
                );
                const playerHeader = screen.getByTestId("stacked-player-header");
                expect(playerHeader).toHaveAttribute("data-black-id", "31");
                expect(playerHeader).toHaveAttribute("data-black-username", "Demo Black");
                expect(playerHeader).toHaveAttribute("data-white-id", "32");
                expect(playerHeader).toHaveAttribute("data-white-username", "Demo White");
                expect(screen.queryByTestId("player-cards")).toBeNull();
                expect(screen.queryByTestId("bar-black")).toBeNull();
                expect(screen.queryByTestId("bar-white")).toBeNull();

                // Variations from a different game use their own controller;
                // switching back to the live board follows the new room game.
                view.rerender(
                    <KibitzView {...props} gobans={{ ...props.gobans, playerBars: otherGame }} />,
                );
                expect(screen.getByTestId("compact-player-header")).toHaveAttribute(
                    "data-game-id",
                    "200",
                );

                main.goban.config.game_id = 300;
                view.rerender(
                    <KibitzView
                        {...props}
                        gobans={{
                            ...props.gobans,
                            center: main,
                            centerMode: "main",
                            playerBars: main,
                        }}
                    />,
                );
                expect(screen.getByTestId("compact-player-header")).toHaveAttribute(
                    "data-game-id",
                    "300",
                );
            } finally {
                view.unmount();
                Object.defineProperty(window, "innerWidth", {
                    configurable: true,
                    value: previousSize.width,
                });
                Object.defineProperty(window, "innerHeight", {
                    configurable: true,
                    value: previousSize.height,
                });
                Object.defineProperty(document.documentElement, "clientWidth", {
                    configurable: true,
                    value: previousSize.clientWidth,
                });
                Object.defineProperty(document.documentElement, "clientHeight", {
                    configurable: true,
                    value: previousSize.clientHeight,
                });
                window.dispatchEvent(new Event("resize"));
            }
        });

        test("the action bar switches the pane and remembers the choice", () => {
            render(<KibitzView {...baseProps({ isPortrait: true })} />);
            fireEvent.click(screen.getByTitle("Variations"));
            expect(screen.getByTestId("portrait-panes")).toHaveAttribute(
                "data-active",
                "variations",
            );
            expect(data.get("kibitz.portrait_pane")).toBe("variations");
        });

        test("an entry without a room shows the Rooms pane, then the room chat once a room is picked", () => {
            data.set("kibitz.portrait_pane", "people");
            const props = baseProps({ isPortrait: true, roomsOnEntry: "entry-key" });
            const { rerender } = render(<KibitzView {...props} />);
            const panes = screen.getByTestId("portrait-panes");
            expect(panes).toHaveAttribute("data-active", "rooms");
            expect(data.get("kibitz.portrait_pane")).toBe("people");

            rerender(
                <KibitzView
                    {...props}
                    roomsOnEntry={null}
                    leftAside={{ ...props.leftAside, activeRoomId: "another-room" }}
                />,
            );
            expect(panes).toHaveAttribute("data-active", "people");
        });

        test("an entry without a room leaves landscape alone", () => {
            render(<KibitzView {...baseProps({ isPortrait: false, roomsOnEntry: "entry-key" })} />);
            expect(data.get("kibitz.portrait_pane")).toBeUndefined();
        });

        test("a stored Rooms pane refreshes the room directory on the first render", () => {
            data.set("kibitz.portrait_pane", "rooms");
            const onRoomsOpened = jest.fn();
            render(<KibitzView {...baseProps({ isPortrait: true, onRoomsOpened })} />);
            expect(onRoomsOpened).toHaveBeenCalledTimes(1);
        });

        test("landscape does not refresh the directory for a stored Rooms pane", () => {
            data.set("kibitz.portrait_pane", "rooms");
            const onRoomsOpened = jest.fn();
            render(<KibitzView {...baseProps({ isPortrait: false, onRoomsOpened })} />);
            expect(onRoomsOpened).not.toHaveBeenCalled();
        });

        test.each([
            ["during portrait help", true, true, true, "Switch rooms", 1],
            ["before portrait help is ready", true, false, true, "Switch rooms", 0],
            ["after portrait help is dismissed", true, true, false, "Switch rooms", 0],
            ["in compact landscape", false, true, true, "Rooms", 0],
        ])(
            "opens the room directory %s and acknowledges help when active",
            (_, isStacked, initialized, visible, buttonName, acknowledgements) => {
                const onRoomsOpened = jest.fn();
                const used = jest.fn();
                const roomSwitcher = { used };
                const api = {
                    registerTargetItem: (id: string) =>
                        id === KIBITZ_ROOM_SWITCHER_TARGET ? roomSwitcher : undefined,
                    getSystemStatus: () => ({ enabled: true, initialized }),
                    getFlowInfo: () => [{ id: KIBITZ_INTRO_FLOW, visible }],
                } as unknown as DynamicHelp.AppApi;
                render(
                    <DynamicHelp.Api.Provider value={api}>
                        <KibitzView
                            {...baseProps({ isPortrait: true, isStacked, onRoomsOpened })}
                        />
                    </DynamicHelp.Api.Provider>,
                );
                used.mockClear();
                expect(onRoomsOpened).not.toHaveBeenCalled();
                fireEvent.click(screen.getByRole("button", { name: buttonName }));
                expect(used).toHaveBeenCalledTimes(acknowledgements);
                expect(onRoomsOpened).toHaveBeenCalledTimes(1);
                expect(screen.getByTestId("portrait-panes")).toHaveAttribute(
                    "data-active",
                    "rooms",
                );
            },
        );

        test("a second variation brings the analysis pane forward again", () => {
            // The reader can walk away from the analysis pane with a draft
            // still open. Starting another one there leaves the centre
            // showing a variation throughout, so only the new controller
            // says anything happened.
            const props = baseProps({ isPortrait: true });
            const firstDraft = fakeController();
            props.gobans = {
                ...props.gobans,
                secondary: firstDraft,
                center: firstDraft,
                centerMode: "draft",
            };
            const { rerender } = render(<KibitzView {...props} />);
            expect(screen.getByTestId("portrait-panes")).toHaveAttribute("data-active", "analysis");

            fireEvent.click(screen.getByTitle("Variations"));
            expect(screen.getByTestId("portrait-panes")).toHaveAttribute(
                "data-active",
                "variations",
            );

            const secondDraft = fakeController();
            rerender(
                <KibitzView
                    {...props}
                    gobans={{
                        ...props.gobans,
                        secondary: secondDraft,
                        center: secondDraft,
                        centerMode: "draft",
                    }}
                />,
            );
            expect(screen.getByTestId("portrait-panes")).toHaveAttribute("data-active", "analysis");
        });

        test("posting a variation leaves the reader on the Kibitz chat", () => {
            // The post lands in the chat, and the posted variation arrives a
            // render after the draft goes, so the pane has to hold through a
            // moment where the centre shows a variation with no controller.
            const props = baseProps({ isPortrait: true });
            const draft = fakeController();
            props.gobans = {
                ...props.gobans,
                secondary: draft,
                center: draft,
                centerMode: "draft",
            };
            const { rerender } = render(<KibitzView {...props} />);
            expect(screen.getByTestId("portrait-panes")).toHaveAttribute("data-active", "analysis");

            fireEvent.click(screen.getByText("mock post"));
            expect(screen.getByTestId("portrait-panes")).toHaveAttribute(
                "data-active",
                "room-chat",
            );

            const gap = { ...props.gobans, secondary: null, center: null, centerMode: "variation" };
            rerender(<KibitzView {...props} gobans={gap as KibitzViewProps["gobans"]} />);
            const posted = fakeController();
            rerender(
                <KibitzView
                    {...props}
                    gobans={{
                        ...props.gobans,
                        secondary: posted,
                        center: posted,
                        centerMode: "variation",
                    }}
                />,
            );
            expect(screen.getByTestId("portrait-panes")).toHaveAttribute(
                "data-active",
                "room-chat",
            );
        });

        test("the room and variation lists close back to what was on screen", () => {
            render(<KibitzView {...baseProps({ isPortrait: true })} />);
            const active = () => screen.getByTestId("portrait-panes").getAttribute("data-active");

            fireEvent.click(screen.getByTitle("Game chat"));
            expect(active()).toBe("game-chat");

            fireEvent.click(screen.getByTitle("Switch rooms"));
            expect(active()).toBe("rooms");
            fireEvent.click(screen.getByTitle("Switch rooms"));
            expect(active()).toBe("game-chat");

            fireEvent.click(screen.getByTitle("Variations"));
            expect(active()).toBe("variations");
            fireEvent.click(screen.getByTitle("Variations"));
            expect(active()).toBe("game-chat");
        });

        test("a list does not close back to an analysis pane with nothing in it", () => {
            // The centre is on the live game, so the pane the reader left
            // behind holds no variation to come back to.
            const props = baseProps({ isPortrait: true });
            const draft = fakeController();
            props.gobans = {
                ...props.gobans,
                secondary: draft,
                center: draft,
                centerMode: "draft",
            };
            const { rerender } = render(<KibitzView {...props} />);
            const active = () => screen.getByTestId("portrait-panes").getAttribute("data-active");
            expect(active()).toBe("analysis");

            fireEvent.click(screen.getByTitle("Switch rooms"));
            expect(active()).toBe("rooms");
            // With the draft still open the reader gets it back.
            fireEvent.click(screen.getByTitle("Switch rooms"));
            expect(active()).toBe("analysis");

            fireEvent.click(screen.getByTitle("Switch rooms"));
            rerender(<KibitzView {...baseProps({ isPortrait: true })} />);
            fireEvent.click(screen.getByTitle("Switch rooms"));
            expect(active()).toBe("room-chat");
        });

        test("keeps the room title above the board", () => {
            const { container } = render(<KibitzView {...baseProps({ isPortrait: true })} />);
            expect(container.querySelector(".Kibitz-room-title")).not.toBeNull();
        });

        test("the variation chip takes the header over from the room title", () => {
            // The header names what the centre shows: the room, or the
            // variation on its own. The game's settings live in the More
            // actions menu, so there is no second line either way.
            const live = render(<KibitzView {...baseProps({ isPortrait: true })} />);
            expect(live.container.querySelector(".KibitzVariationChip")).toBeNull();
            expect(live.container.querySelector(".Kibitz-room-title")).not.toBeNull();
            live.unmount();

            const props = baseProps({ isPortrait: true });
            const secondary = fakeController();
            props.gobans = { ...props.gobans, secondary, center: secondary, centerMode: "draft" };
            const variation = render(<KibitzView {...props} />);
            expect(variation.container.querySelector(".KibitzVariationChip")).not.toBeNull();
            expect(variation.container.querySelector(".Kibitz-room-title")).toBeNull();
            expect(variation.container.querySelector(".Kibitz-header-result")).toBeNull();
        });
    });

    test("a room with a game but no controller yet renders nothing", () => {
        const props = baseProps({
            room: {
                id: "r1",
                title: "Room",
                channel: "kibitz-r1",
                current_game: { game_id: 100 },
            } as unknown as KibitzViewProps["room"],
            gobans: {
                main: null,
                secondary: null,
                center: null,
                centerMode: "main",
                playerBars: null,
                isDraftDirty: () => false,
            },
        });
        const { container } = render(<KibitzView {...props} />);
        expect(container).toBeEmptyDOMElement();
        expect(screen.queryByText("Looking for a suitable live game.")).toBeNull();
    });

    test("the analysis action leaves the draft when it is already active", async () => {
        const props = baseProps();
        const secondary = fakeController();
        props.gobans = { ...props.gobans, secondary, center: secondary, centerMode: "draft" };
        props.onCreateVariation = jest.fn();
        props.onExitVariation = jest.fn();
        render(<KibitzView {...props} />);
        await userEvent.click(screen.getByTitle("New variation"));
        expect(props.onExitVariation).toHaveBeenCalledTimes(1);
        expect(props.onCreateVariation).not.toHaveBeenCalled();
    });

    test("the analysis action starts a draft when it is not active", async () => {
        const props = baseProps();
        props.onCreateVariation = jest.fn();
        props.onExitVariation = jest.fn();
        render(<KibitzView {...props} />);
        await userEvent.click(screen.getByTitle("New variation"));
        expect(props.onCreateVariation).toHaveBeenCalledTimes(1);
        expect(props.onExitVariation).not.toHaveBeenCalled();
    });

    test("a room between games keeps the action bar and the panels", () => {
        // The waiting state renders the same tree as everything else, with a
        // message where the board would be, so the tab bar is still there.
        const props = baseProps();
        props.gobans = {
            ...props.gobans,
            main: null,
            center: null,
            playerBars: null,
            centerMode: "main",
        };
        props.room = { ...props.room, current_game: undefined };
        const { container } = render(<KibitzView {...props} />);

        expect(container.querySelector(".KibitzView-waiting-message")).not.toBeNull();
        expect(container.querySelector(".GobanView-tab-bar")).not.toBeNull();
        expect(screen.getByTitle("More actions")).toBeInTheDocument();
        expect(screen.getByTestId("chat")).toBeInTheDocument();
        // No board means no bars and no move-number strip to drive.
        expect(screen.queryByTestId("bar-black")).toBeNull();
        expect(screen.queryByTestId("move-number-control")).toBeNull();
        expect(container.querySelector(".GobanView.has-no-board")).not.toBeNull();
    });
});

describe("Kibitz score estimation", () => {
    test("the toolbar estimates the watched game", () => {
        const props = baseProps();
        render(<KibitzView {...props} />);
        fireEvent.click(screen.getByTitle("Estimate score"));
        expect(props.gobans.main?.estimateScore).toHaveBeenCalledWith({
            source: props.gobans.main,
            preserveAnnotations: true,
        });
    });

    test("a displayed variation estimates itself with its source game's restrictions", () => {
        const props = baseProps();
        const secondary = fakeController();
        render(
            <KibitzView
                {...props}
                gobans={{ ...props.gobans, secondary, center: secondary, centerMode: "draft" }}
            />,
        );
        fireEvent.click(screen.getByTitle("Estimate score"));
        expect(secondary.estimateScore).toHaveBeenCalledWith({
            source: props.gobans.main,
            preserveAnnotations: true,
        });
        expect(props.gobans.main?.estimateScore).not.toHaveBeenCalled();
    });

    test("keeps the action disabled when the controller refuses estimation", () => {
        const props = baseProps();
        jest.mocked(props.gobans.main!.canEstimateScore).mockReturnValue(false);
        render(<KibitzView {...props} />);
        expect(screen.getByTitle("Estimate score")).toBeDisabled();
        fireEvent.click(screen.getByTitle("Estimate score"));
        expect(props.gobans.main?.estimateScore).not.toHaveBeenCalled();
    });

    test("the result and Back to Board control are visible on desktop", () => {
        const props = baseProps();
        const controller = props.gobans.main!;
        Object.defineProperty(controller, "estimating_score", { value: true });
        Object.assign(controller.goban, { score_estimator: { winner: "Black", amount: 2.5 } });
        const { container } = render(<KibitzView {...props} />);
        expect(screen.getByRole("status")).toHaveTextContent("Black by 2.5");
        expect(
            container.querySelector(".GobanView-sidebar-content .KibitzScoreEstimate"),
        ).not.toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "Back to Board" }));
        expect(controller.stopEstimatingScore).toHaveBeenCalledTimes(1);
    });

    test("Escape exits estimation before it closes a variation", () => {
        const props = baseProps();
        const controller = props.gobans.main!;
        Object.defineProperty(controller, "estimating_score", { value: true });
        render(<KibitzView {...props} />);
        fireEvent.keyDown(document, { key: "Escape" });
        expect(controller.stopEstimatingScore).toHaveBeenCalledTimes(1);
        expect(props.onExitVariation).not.toHaveBeenCalled();
    });

    test("stops estimation before branching from a posted variation", () => {
        const props = baseProps({ onBranchFromVariation: jest.fn() });
        const secondary = fakeController();
        Object.defineProperty(secondary, "estimating_score", { value: true });
        render(
            <KibitzView
                {...props}
                gobans={{ ...props.gobans, secondary, center: secondary, centerMode: "variation" }}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "mock branch" }));
        expect(secondary.stopEstimatingScore).toHaveBeenCalledTimes(1);
        expect(props.onBranchFromVariation).toHaveBeenCalledTimes(1);
        expect(jest.mocked(secondary.stopEstimatingScore).mock.invocationCallOrder[0]).toBeLessThan(
            jest.mocked(props.onBranchFromVariation!).mock.invocationCallOrder[0],
        );
    });

    test("stops estimation before creating a variation snapshot", () => {
        const props = baseProps({ onCreateVariation: jest.fn() });
        const controller = props.gobans.main!;
        Object.defineProperty(controller, "estimating_score", { value: true });
        render(<KibitzView {...props} />);
        fireEvent.click(screen.getByTitle("New variation"));
        expect(controller.stopEstimatingScore).toHaveBeenCalledTimes(1);
        expect(props.onCreateVariation).toHaveBeenCalledTimes(1);
        expect(
            jest.mocked(controller.stopEstimatingScore).mock.invocationCallOrder[0],
        ).toBeLessThan(jest.mocked(props.onCreateVariation!).mock.invocationCallOrder[0]);
    });
});

test("wheel navigation follows the enabled preference and the center board", () => {
    const savedPreference = preferences.get("scroll-to-navigate");
    preferences.set("scroll-to-navigate", true);
    const props = baseProps();
    const main = props.gobans.main!;
    const variation = fakeController();
    const { container, rerender, unmount } = render(<KibitzView {...props} />);
    try {
        const board = screen.getByTestId("goban-container");
        fireEvent.wheel(board, { deltaY: 1 });
        fireEvent.wheel(board, { deltaY: -1 });
        fireEvent.wheel(board, { deltaY: 0 });
        expect(main.nextMove).toHaveBeenCalledTimes(1);
        expect(main.previousMove).toHaveBeenCalledTimes(1);

        fireEvent.wheel(screen.getByTestId("chat"), { deltaY: 1 });
        expect(main.nextMove).toHaveBeenCalledTimes(1);

        rerender(
            <KibitzView
                {...props}
                gobans={{
                    ...props.gobans,
                    center: variation,
                    secondary: variation,
                    centerMode: "variation",
                }}
            />,
        );
        fireEvent.wheel(container.querySelector(".GobanView-center")!, { deltaY: 1 });
        expect(variation.nextMove).toHaveBeenCalledTimes(1);
        expect(main.nextMove).toHaveBeenCalledTimes(1);
        rerender(
            <KibitzView
                {...props}
                gobans={{
                    ...props.gobans,
                    center: variation,
                    secondary: variation,
                    centerMode: "draft",
                }}
            />,
        );
        fireEvent.wheel(container.querySelector(".GobanView-center")!, { deltaY: -1 });
        expect(variation.previousMove).toHaveBeenCalledTimes(1);
        act(() => preferences.set("scroll-to-navigate", false));
        fireEvent.wheel(container.querySelector(".GobanView-center")!, { deltaY: -1 });
        expect(variation.previousMove).toHaveBeenCalledTimes(1);
    } finally {
        unmount();
        preferences.set("scroll-to-navigate", savedPreference);
    }
});

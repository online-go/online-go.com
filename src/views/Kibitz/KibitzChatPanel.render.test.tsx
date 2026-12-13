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
import { act, fireEvent, render as renderWithOptions, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ChatMessage, ChatSystemLink } from "@/lib/chat_manager";
import { system_line_markup } from "@/components/Chat/system_line_markup";
import type {
    KibitzRoomSummary,
    KibitzStreamItem,
    KibitzVariationSummary,
    KibitzWatchedGame,
} from "@/models/kibitz";
import * as data from "@/lib/data";
import { KibitzChatPanel } from "./KibitzChatPanel";
import { sanitizeMessage } from "@/lib/misc";

jest.mock("@/lib/misc", () => ({
    sanitizeMessage: jest.fn((text: string) => text.trim()),
}));

jest.mock("@/lib/profanity_filter", () => ({
    profanity_filter: (text: string) => text,
}));

let observedWidth = 600;
beforeAll(() => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
        configurable: true,
        get() {
            return observedWidth;
        },
    });
    global.ResizeObserver = class {
        constructor(private cb: () => void) {}
        observe() {
            this.cb();
        }
        unobserve() {}
        disconnect() {}
    } as unknown as typeof ResizeObserver;
});

const mockRoomProxy = {
    channel: {
        markAsRead: jest.fn(),
        send: jest.fn(),
    },
    on: jest.fn(),
    off: jest.fn(),
    part: jest.fn(),
};
const mockChatUser = { anonymous: false, email_validated: true };

jest.mock("@/components/Chat", () => ({
    __esModule: true,
    ChatLine: ({
        line,
        lastLine,
        goban,
        systemLinkLabel,
    }: {
        line: ChatMessage;
        lastLine?: ChatMessage;
        goban?: { game_id: number } | null;
        systemLinkLabel?: (link: ChatSystemLink) => string | undefined;
    }) => (
        <div
            data-testid="chat-line"
            data-last-line-t={lastLine ? String(lastLine.message.t) : ""}
            data-board={goban?.game_id ?? ""}
        >
            {typeof line.message.m === "string"
                ? line.message.m
                : line.message.m.type === "system"
                  ? system_line_markup(
                        line.message.m.text ?? "",
                        line.message.m.links,
                        systemLinkLabel,
                    )
                  : line.message.m.type}
        </div>
    ),
}));

jest.mock("@/components/Chat/GameChatLine", () => ({
    __esModule: true,
    GameChatLine: () => <div data-testid="game-chat-line" />,
}));

jest.mock("@/components/TabCompleteInput", () => ({
    __esModule: true,
    TabCompleteInput: (props: React.ComponentProps<"input">) => <input {...props} />,
}));

jest.mock("@/components/Player", () => ({
    __esModule: true,
    Player: ({ user }: { user: { username?: string } }) => <span>{user.username}</span>,
}));

jest.mock("@/components/ChatUserList", () => ({
    __esModule: true,
    ChatUserList: ({ channel }: { channel: string }) => (
        <div className="ChatUserList" data-testid="user-list">
            {channel}
        </div>
    ),
    ChatUserCount: ({ onClick, active }: { onClick: () => void; active: boolean }) => (
        <button
            type="button"
            className="ChatUserCount"
            data-testid="user-toggle"
            data-active={active}
            onClick={onClick}
        />
    ),
}));

jest.mock("@/lib/chat_manager", () => ({
    __esModule: true,
    cachedChannelInformation: () => null,
    chat_manager: {
        join: jest.fn(() => mockRoomProxy),
    },
}));

jest.mock("@/lib/data", () => {
    const store = new Map<string, unknown>();
    return {
        __esModule: true,
        get: (key: string, fallback?: unknown) => (store.has(key) ? store.get(key) : fallback),
        set: (key: string, value: unknown) => store.set(key, value),
    };
});

jest.mock("@/lib/hooks", () => ({
    __esModule: true,
    useUser: () => mockChatUser,
}));

let mockHideRanks = false;
jest.mock("@/lib/preferences", () => ({
    usePreference: () => [mockHideRanks, jest.fn()],
}));

jest.mock("@/lib/translate", () => ({
    __esModule: true,
    _: (text: string) => text,
    interpolate: (template: string, values: Record<string, string | number> | number[]) =>
        Array.isArray(values)
            ? template.replace(/%s/g, () => String(values.shift()))
            : Object.entries(values).reduce(
                  (result, [key, value]) => result.replace(`{{${key}}}`, String(value)),
                  template,
              ),
    moment: (value: Date | number) => ({
        format: (pattern: string) => {
            const date = typeof value === "number" ? new Date(value) : value;
            if (pattern === "HH:mm") {
                return `${String(date.getHours()).padStart(2, "0")}:${String(
                    date.getMinutes(),
                ).padStart(2, "0")}`;
            }
            if (pattern === "YYYY-MM-DD") {
                return date.toISOString().slice(0, 10);
            }

            return "";
        },
    }),
    pgettext: (_context: string, text: string) => text,
}));

jest.mock("./kibitzVariationQuickList", () => ({
    __esModule: true,
    formatVariationBranchLabel: () => "Main branch",
    formatVariationLengthLabel: () => "18 moves",
}));

jest.mock("./KibitzChatPanel.css", () => ({}));
jest.mock("@/components/Chat/ChatLog.css", () => ({}));

function makeRoom(): KibitzRoomSummary {
    return {
        id: "room-1",
        channel: "kibitz-room-1",
        title: "Room 1",
        kind: "preset",
        viewer_count: 0,
    };
}

function makeItem(): KibitzStreamItem {
    return {
        id: "item-1",
        room_id: "room-1",
        type: "variation_posted",
        created_at: Date.UTC(2026, 4, 18, 12, 34, 0),
        author: {
            id: 10,
            username: "Alice",
            ranking: 1,
            professional: false,
            ui_class: "",
        },
        text: "",
        variation_id: "variation-1",
        source: "room-stream",
    };
}

function makeChatItem(
    id: string,
    source: "room-stream" | "game-chat",
    text: string,
): KibitzStreamItem {
    return {
        id,
        room_id: "room-1",
        type: "chat",
        created_at: Date.UTC(2026, 4, 18, 12, 35, 0),
        author: {
            id: 11,
            username: `${text} author`,
            ranking: 1,
            professional: false,
            ui_class: "",
        },
        text,
        source,
    };
}

function makeVariation(): KibitzVariationSummary {
    return {
        id: "variation-1",
        room_id: "room-1",
        game_id: 99,
        creator: {
            id: 10,
            username: "Alice",
            ranking: 1,
            professional: false,
            ui_class: "",
        },
        created_at: Date.UTC(2026, 4, 18, 12, 0, 0),
        viewer_count: 0,
        current_viewers: [],
        title: "Study line",
        move_count: 18,
    };
}

function baseProps() {
    return {
        room: makeRoom(),
        items: [] as KibitzStreamItem[],
        variations: [] as KibitzVariationSummary[],
        onOpenVariation: jest.fn(),
        gameController: null,
        variationColorIndexes: {} as Record<string, number>,
        showPeople: false,
    };
}

function render(ui: React.ReactElement) {
    return renderWithOptions(ui, { wrapper: MemoryRouter });
}

describe("KibitzChatPanel watched games", () => {
    const game: KibitzWatchedGame = {
        game_id: 42,
        board_size: "19x19",
        title: "Summer Cup Final",
        black: { id: 10, username: "Alice", ranking: 32, professional: false, ui_class: "" },
        white: { id: 20, username: "Bob", ranking: 31, professional: false, ui_class: "" },
    };
    const item: KibitzStreamItem = {
        id: "watched-game",
        room_id: "room-1",
        type: "system",
        created_at: Date.UTC(2026, 4, 18, 12, 34, 0),
        text: "Alice changed the watched game to Summer Cup Final. See the bracket",
        links: [
            { text: "Summer Cup Final", href: "/game/view/42?tab=analysis" },
            { text: "the bracket", href: "/tournament/12" },
        ],
    };

    test("updates the saved title in place when history metadata arrives", () => {
        const props = { ...baseProps(), items: [item], mode: "room" as const };
        const { container, rerender } = render(
            <KibitzChatPanel {...props} getHistoryGame={() => undefined} />,
        );
        expect(screen.getByRole("link", { name: game.title })).toHaveAttribute(
            "href",
            "/game/view/42?tab=analysis",
        );

        const log = container.querySelector<HTMLDivElement>(".chat-lines")!;
        Object.defineProperty(log, "scrollHeight", { value: 1000 });
        rerender(
            <KibitzChatPanel {...props} getHistoryGame={(id) => (id === 42 ? game : undefined)} />,
        );

        expect(
            screen.getByRole("link", { name: "Summer Cup Final: Alice [3d] vs Bob [2d]" }),
        ).toHaveAttribute("href", "/game/view/42?tab=analysis");
        expect(screen.getByRole("link", { name: "the bracket" })).toHaveAttribute(
            "href",
            "/tournament/12",
        );
        expect(screen.getByTestId("chat-line")).toHaveTextContent(
            "Alice changed the watched game to Summer Cup Final: Alice [3d] vs Bob [2d]. See the bracket",
        );
        expect(log.scrollTop).toBe(1000);
        expect(item.links?.[0].text).toBe("Summer Cup Final");
    });

    test("keeps the title and names when ranks are hidden", () => {
        mockHideRanks = true;
        try {
            render(
                <KibitzChatPanel
                    {...baseProps()}
                    items={[item]}
                    mode="room"
                    getHistoryGame={() => game}
                />,
            );
            expect(
                screen.getByRole("link", { name: "Summer Cup Final: Alice vs Bob" }),
            ).toBeInTheDocument();
        } finally {
            mockHideRanks = false;
        }
    });

    test("uses the structured game id on a linkless completion notice", () => {
        const completed = {
            ...item,
            text: "The watched game changed to Friendly Match",
            game_id: 42,
            links: undefined,
        };
        render(
            <KibitzChatPanel
                {...baseProps()}
                room={{ ...makeRoom(), current_game: { game_id: 42 } } as KibitzRoomSummary}
                items={[completed]}
                mode="room"
                getHistoryGame={() => game}
            />,
        );
        expect(screen.getByRole("link", { name: "Alice [3d] vs Bob [2d]" })).toHaveAttribute(
            "href",
            "/game/42",
        );
    });

    test.each([
        ["Summer Cup Final", false, "Summer Cup Final: Alice [3d] vs Bob [2d]"],
        ["Summer Cup Final", true, "Summer Cup Final: Alice vs Bob"],
        ["Friendly Match", false, "Alice [3d] vs Bob [2d]"],
        ["Friendly Match", true, "Alice vs Bob"],
    ])("aligns divider and notice labels for %s (hide ranks: %s)", (title, hideRanks, label) => {
        mockHideRanks = hideRanks;
        try {
            const notice = {
                ...item,
                text: `The watched game changed to ${title}`,
                links: [{ text: title, href: "/game/42" }],
            };
            const comment = {
                ...makeChatItem("comment", "room-stream", "Historical comment"),
                game_id: 42,
            };
            render(
                <KibitzChatPanel
                    {...baseProps()}
                    items={[notice, comment]}
                    mode="room"
                    getHistoryGame={() => ({ ...game, title })}
                />,
            );
            expect(
                screen
                    .getAllByRole("link", { name: label })
                    .map((link) => link.getAttribute("href")),
            ).toEqual(["/game/42", "/game/42"]);
        } finally {
            mockHideRanks = false;
        }
    });

    test.each([
        ["review", { ...item, links: [{ text: game.title, href: "/review/42" }] }],
        [
            "unrelated game link",
            {
                ...item,
                text: "Report this game",
                links: [{ text: "Report this game", href: "/game/42" }],
            },
        ],
        [
            "plain chat",
            {
                ...item,
                links: undefined,
                author: game.black,
                type: "chat" as const,
                text: "The watched game changed to Summer Cup Final",
                game_id: 42,
            },
        ],
    ])("keeps %s labels as saved", (_description, message) => {
        render(
            <KibitzChatPanel
                {...baseProps()}
                items={[message]}
                mode="room"
                getHistoryGame={() => game}
            />,
        );
        const line = screen.getByTestId("chat-line");
        expect(line).toHaveTextContent(message.text);
        expect(line).not.toHaveTextContent(/Alice \[3d\]/);
    });
});

describe("KibitzChatPanel variation posts", () => {
    test("styles room system messages separately from proposal results and conversation", () => {
        const props = baseProps();
        const now = Date.now();
        const items: KibitzStreamItem[] = [
            {
                id: "system",
                room_id: props.room.id,
                type: "system",
                created_at: now,
                text: "Game changed",
            },
            {
                id: "result",
                room_id: props.room.id,
                type: "proposal_result",
                created_at: now + 1,
                text: "Proposal result",
            },
            makeChatItem("person", "room-stream", "Hello room"),
        ];
        render(<KibitzChatPanel {...props} items={items} mode="room" />);
        expect(screen.getByText("Game changed").closest(".kibitz-chat-entry")).toHaveClass(
            "routine-system",
        );
        expect(screen.getByText("Proposal result").closest(".kibitz-chat-entry")).not.toHaveClass(
            "routine-system",
        );
        expect(screen.getByText("Hello room").closest(".kibitz-chat-entry")).not.toHaveClass(
            "routine-system",
        );
    });

    test("removes the pending warning on completion or cancellation without removing other history", () => {
        const props = baseProps();
        const warning: KibitzStreamItem = {
            id: "pending-switch",
            room_id: props.room.id,
            type: "system",
            game_id: 42,
            created_at: Date.now(),
            text: "This room will switch to a new game soon: Friendly Match",
        };
        const completed = {
            ...warning,
            id: "completed-switch",
            text: "The watched game changed to Friendly Match",
        };
        const items = [warning, completed];
        const pendingRoom: KibitzRoomSummary = {
            ...props.room,
            preset: {
                preset_key: "high-ranked-live",
                selection_status: "change_pending",
                pending_game_id: 42,
                change_effective_at: new Date(Date.now() + 30000).toISOString(),
            },
        };
        const { rerender } = render(
            <KibitzChatPanel {...props} room={pendingRoom} items={items} mode="room" />,
        );
        expect(screen.getByText(warning.text)).toBeInTheDocument();

        rerender(
            <KibitzChatPanel
                {...props}
                room={{
                    ...pendingRoom,
                    current_game: { game_id: 42 } as KibitzRoomSummary["current_game"],
                    preset: {
                        ...pendingRoom.preset!,
                        selection_status: "watching",
                        pending_game_id: null,
                        change_effective_at: null,
                    },
                }}
                items={items}
                mode="room"
            />,
        );
        expect(screen.queryByText(warning.text)).not.toBeInTheDocument();
        expect(screen.getByText(completed.text)).toBeInTheDocument();
        expect(items).toHaveLength(2);
    });

    beforeEach(() => {
        mockRoomProxy.channel.markAsRead.mockClear();
        mockRoomProxy.channel.send.mockClear();
        mockRoomProxy.on.mockClear();
        mockRoomProxy.off.mockClear();
        mockRoomProxy.part.mockClear();
    });

    it("renders the timestamp outside the variation button and keeps click handling intact", () => {
        const onOpenVariation = jest.fn();

        const { container } = render(
            <KibitzChatPanel
                room={makeRoom()}
                items={[
                    makeItem(),
                    makeChatItem("room-chat-1", "room-stream", "Room hello"),
                    makeChatItem("game-chat-1", "game-chat", "Game hello"),
                ]}
                variations={[makeVariation()]}
                onOpenVariation={onOpenVariation}
                gameController={null}
                variationColorIndexes={{}}
                showPeople={false}
            />,
        );

        const time = container.querySelector(".variation-post-time");
        expect(time).not.toBeNull();
        expect(time?.tagName).toBe("TIME");

        expect(screen.getByText("Game chat")).toBeInTheDocument();
        expect(screen.getByText("Kibitz chat")).toBeInTheDocument();

        const row = time?.closest(".variation-post-entry");
        expect(row).not.toBeNull();
        expect(row).toHaveAttribute("data-variation-id", "variation-1");

        const button = screen.getByRole("button", {
            name: "Variation: Study line",
        });
        expect(button).toHaveClass("variation-post");
        expect(button).not.toHaveTextContent(/\d{2}:\d{2}/);

        fireEvent.click(button);
        expect(onOpenVariation).toHaveBeenCalledWith("variation-1", true);
    });

    test("shows the people column when the panel is wide enough and it is enabled", () => {
        observedWidth = 600;
        const { container } = render(<KibitzChatPanel {...baseProps()} showPeople={true} />);
        expect(container.querySelector(".KibitzChatPanel-body .ChatUserList")).not.toBeNull();
    });

    test("hides the people column when it is switched off", () => {
        observedWidth = 600;
        const { container } = render(<KibitzChatPanel {...baseProps()} showPeople={false} />);
        expect(container.querySelector(".KibitzChatPanel-body .ChatUserList")).toBeNull();
    });

    test("keeps the column at the sidebar width a common laptop gives it", () => {
        // 400px is the automatic Kibitz sidebar on a 1366px screen, and 409px
        // on a 1600px one. The action tab is the only route to the people
        // list, so the threshold has to sit below that.
        observedWidth = 400;
        const { container } = render(<KibitzChatPanel {...baseProps()} showPeople={true} />);
        expect(container.querySelector(".KibitzChatPanel-body .ChatUserList")).not.toBeNull();
    });

    test("drops the column when the panel is too narrow to share", () => {
        observedWidth = 200;
        const { container } = render(<KibitzChatPanel {...baseProps()} showPeople={true} />);
        expect(container.querySelector(".KibitzChatPanel-body .ChatUserList")).toBeNull();
    });

    test("does not show the user count button in the composer any more", () => {
        observedWidth = 600;
        const { container } = render(<KibitzChatPanel {...baseProps()} showPeople={true} />);
        expect(container.querySelector(".KibitzChatPanel-composer .ChatUserCount")).toBeNull();
    });

    test("the composer placeholder reads the same in every room, not the room title", () => {
        render(<KibitzChatPanel {...baseProps()} />);
        expect(screen.getByPlaceholderText("Message kibitz")).toBeInTheDocument();
    });

    test("an external mode picks the chat and drops the tab strip", () => {
        const { container, rerender } = render(
            <KibitzChatPanel
                {...baseProps()}
                mode="game"
                items={[
                    makeChatItem("room-chat-1", "room-stream", "Room hello"),
                    makeChatItem("game-chat-1", "game-chat", "Game hello"),
                ]}
            />,
        );

        expect(container.querySelector(".KibitzChatPanel-tabs")).toBeNull();
        expect(screen.getByText("Game hello")).toBeInTheDocument();
        expect(screen.queryByText("Room hello")).toBeNull();

        rerender(
            <KibitzChatPanel
                {...baseProps()}
                mode="room"
                items={[
                    makeChatItem("room-chat-1", "room-stream", "Room hello"),
                    makeChatItem("game-chat-1", "game-chat", "Game hello"),
                ]}
            />,
        );

        expect(screen.getByText("Room hello")).toBeInTheDocument();
        expect(screen.queryByText("Game hello")).toBeNull();
    });

    test("reports the unread state of the chat the mode leaves off screen", () => {
        const onUnreadChange = jest.fn();
        render(
            <KibitzChatPanel
                {...baseProps()}
                mode="game"
                onUnreadChange={onUnreadChange}
                items={[makeChatItem("room-chat-1", "room-stream", "Room hello")]}
            />,
        );

        expect(onUnreadChange).toHaveBeenLastCalledWith({ room: true, game: false });
    });

    test("a hidden pane leaves its own chat unread until it is shown", () => {
        const onUnreadChange = jest.fn();
        const props = {
            ...baseProps(),
            mode: "room" as const,
            onUnreadChange,
            items: [makeChatItem("room-chat-1", "room-stream", "Room hello")],
        };
        const { rerender } = render(<KibitzChatPanel {...props} visible={false} />);
        expect(onUnreadChange).toHaveBeenLastCalledWith({ room: true, game: false });

        rerender(<KibitzChatPanel {...props} visible={true} />);
        expect(onUnreadChange).toHaveBeenLastCalledWith({ room: false, game: false });
    });

    test("renders room and game chat entries under their respective tabs", () => {
        render(
            <KibitzChatPanel
                {...baseProps()}
                items={[
                    makeChatItem("room-chat-1", "room-stream", "Room hello"),
                    makeChatItem("game-chat-1", "game-chat", "Game hello"),
                ]}
            />,
        );

        fireEvent.click(screen.getByText("Kibitz chat"));
        const roomEntry = screen.getByText("Room hello").closest(".kibitz-chat-entry");
        expect(roomEntry).not.toBeNull();
        expect(roomEntry?.querySelector("time")).not.toBeNull();

        fireEvent.click(screen.getByText("Game chat"));
        const gameEntry = screen.getByText("Game hello").closest(".kibitz-chat-entry");
        expect(gameEntry).not.toBeNull();
        expect(gameEntry?.querySelector("time")).not.toBeNull();
    });
});

describe("opening date separator", () => {
    // ChatLine draws a date by comparing the line with the one before it,
    // and unconditionally when there is none. The panel seeds that "previous
    // line" with the current time, so a first message sent today opens the
    // log without a date and an older one keeps it. ChatLine is mocked here,
    // so what this pins is the seed the panel hands it.
    test("the first line is given a previous line dated now", () => {
        const before = Math.floor(Date.now() / 1000);
        const { container } = render(
            <KibitzChatPanel
                {...baseProps()}
                mode="room"
                visible={true}
                items={[makeChatItem("only", "room-stream", "hello")]}
            />,
        );
        const after = Math.floor(Date.now() / 1000);
        const seeded = container.querySelector("[data-testid='chat-line']");
        const t = Number(seeded?.getAttribute("data-last-line-t"));
        expect(Number.isFinite(t)).toBe(true);
        expect(t).toBeGreaterThanOrEqual(before);
        expect(t).toBeLessThanOrEqual(after);
    });
});

describe("Kibitz game chat composer", () => {
    function gameProps() {
        const sendChat = jest.fn();
        return {
            ...baseProps(),
            room: { ...makeRoom(), current_game: { game_id: 42 } } as KibitzRoomSummary,
            gameController: {
                destroyed: false,
                goban: {
                    game_id: 42,
                    chat_log: [],
                    sendChat,
                    engine: { last_official_move: { move_number: 17 } },
                    on: jest.fn(),
                    off: jest.fn(),
                },
            } as unknown as import("@/lib/GobanController").GobanController,
        };
    }

    beforeEach(() => {
        Object.assign(mockChatUser, { anonymous: false, email_validated: true });
        mockRoomProxy.channel.send.mockClear();
    });
    afterEach(() => {
        Object.assign(mockChatUser, { anonymous: false, email_validated: true });
    });

    test("sends through the watched game connection, not the Kibitz room", () => {
        const props = gameProps();
        render(<KibitzChatPanel {...props} mode="game" />);
        const input = screen.getByLabelText("Game chat message");
        expect(input).toBeEnabled();
        fireEvent.change(input, { target: { value: "  Hello!  " } });
        fireEvent.keyPress(input, { key: "Enter", charCode: 13 });
        expect(sanitizeMessage).toHaveBeenCalledWith("  Hello!  ");
        expect(props.gameController.goban.sendChat).toHaveBeenCalledWith("Hello!", "main");
        expect(mockRoomProxy.channel.send).not.toHaveBeenCalled();
        expect(input).toHaveValue("");
    });

    test.each([
        { anonymous: true, email_validated: true },
        { anonymous: false, email_validated: false },
    ])("blocks sending for user permissions %j", (user) => {
        Object.assign(mockChatUser, user);
        const props = gameProps();
        render(<KibitzChatPanel {...props} mode="game" />);
        const input = screen.getByLabelText("Game chat message");
        expect(input).toBeDisabled();
        fireEvent.change(input, { target: { value: "Hello" } });
        fireEvent.keyPress(input, { key: "Enter", charCode: 13 });
        expect(props.gameController.goban.sendChat).not.toHaveBeenCalled();
    });

    test("does not send empty messages or send on Shift+Enter", () => {
        const props = gameProps();
        render(<KibitzChatPanel {...props} mode="game" />);
        const input = screen.getByLabelText("Game chat message");
        fireEvent.change(input, { target: { value: "   " } });
        fireEvent.keyPress(input, { key: "Enter", charCode: 13 });
        fireEvent.change(input, { target: { value: "Hello" } });
        fireEvent.keyPress(input, { key: "Enter", charCode: 13, shiftKey: true });
        expect(props.gameController.goban.sendChat).not.toHaveBeenCalled();
        expect(input).toHaveValue("Hello");
    });

    test("preserves the draft if the controller is destroyed before Enter", () => {
        const props = gameProps();
        render(<KibitzChatPanel {...props} mode="game" />);
        const input = screen.getByLabelText("Game chat message");
        fireEvent.change(input, { target: { value: "Hello" } });
        props.gameController.destroyed = true;
        fireEvent.keyPress(input, { key: "Enter", charCode: 13 });
        expect(props.gameController.goban.sendChat).not.toHaveBeenCalled();
        expect(input).toHaveValue("Hello");
    });

    test("disables the composer until a matching controller is available", () => {
        const props = gameProps();
        const { rerender } = render(
            <KibitzChatPanel {...props} mode="game" gameController={null} />,
        );
        expect(screen.getByLabelText("Game chat message")).toBeDisabled();
        rerender(
            <KibitzChatPanel
                {...props}
                mode="game"
                room={{
                    ...props.room,
                    current_game: { game_id: 99 } as KibitzRoomSummary["current_game"],
                }}
            />,
        );
        const input = screen.getByLabelText("Game chat message");
        expect(input).toBeDisabled();
        fireEvent.change(input, { target: { value: "Do not send to the old game" } });
        fireEvent.keyPress(input, { key: "Enter", charCode: 13 });
        expect(props.gameController.goban.sendChat).not.toHaveBeenCalled();
    });

    test("keeps room and game drafts separate and clears the game draft on a switch", () => {
        const props = gameProps();
        const { rerender } = render(<KibitzChatPanel {...props} />);
        fireEvent.click(screen.getByRole("tab", { name: /Kibitz chat/ }));
        fireEvent.change(screen.getByPlaceholderText("Message kibitz"), {
            target: { value: "Room draft" },
        });
        fireEvent.click(screen.getByRole("tab", { name: /Game chat/ }));
        const gameInput = screen.getByLabelText("Game chat message");
        expect(gameInput).toHaveValue("");
        fireEvent.change(gameInput, { target: { value: "Game draft" } });
        fireEvent.click(screen.getByRole("tab", { name: /Kibitz chat/ }));
        expect(screen.getByPlaceholderText("Message kibitz")).toHaveValue("Room draft");
        fireEvent.click(screen.getByRole("tab", { name: /Game chat/ }));
        expect(gameInput).toHaveValue("Game draft");
        rerender(
            <KibitzChatPanel
                {...props}
                room={{
                    ...props.room,
                    current_game: { game_id: 99 } as KibitzRoomSummary["current_game"],
                }}
            />,
        );
        expect(screen.getByLabelText("Game chat message")).toHaveValue("");
        expect(screen.getByPlaceholderText("Message kibitz")).toHaveValue("Room draft");
    });
});

describe("Kibitz room chat move references", () => {
    function propsWithGame() {
        return {
            ...baseProps(),
            mode: "room" as const,
            room: { ...makeRoom(), current_game: { game_id: 42 } } as KibitzRoomSummary,
            gameController: {
                destroyed: false,
                goban: {
                    game_id: 42,
                    chat_log: [],
                    engine: {
                        last_official_move: { move_number: 17 },
                        cur_move: { move_number: 3 },
                    },
                    on: jest.fn(),
                    off: jest.fn(),
                },
            } as unknown as import("@/lib/GobanController").GobanController,
            onOpenChatMove: jest.fn(),
        };
    }

    test("sends the live move rather than the position being viewed", () => {
        const props = propsWithGame();
        render(<KibitzChatPanel {...props} />);
        const input = screen.getByPlaceholderText("Message kibitz");
        fireEvent.change(input, { target: { value: "Hello" } });
        fireEvent.keyPress(input, { key: "Enter", charCode: 13 });
        expect(mockRoomProxy.channel.send).toHaveBeenLastCalledWith("Hello", {
            game_id: 42,
            move_number: 17,
        });
    });

    test.each([
        { viewed: 17, isVariation: false, context: undefined },
        { viewed: 3, isVariation: false, context: { game_id: 42, move_number: 3 } },
        {
            viewed: 3,
            isVariation: true,
            context: {
                game_id: 42,
                move_number: 3,
                variation: { from: 1, moves: "aabb", name: "Variation 3" },
            },
        },
    ])(
        "captures viewing context at send time ($viewed, $isVariation)",
        ({ viewed, isVariation, context }) => {
            const props = propsWithGame();
            const goban = props.gameController.goban;
            goban.engine.cur_move.move_number = viewed;
            goban.engine.getMoveDiff = () => ({ from: 1, moves: "aabb" });
            render(
                <KibitzChatPanel
                    {...props}
                    viewingBoard={{ goban, gameId: 42, isVariation, variationName: "Variation 3" }}
                />,
            );
            const input = screen.getByPlaceholderText("Message kibitz");
            fireEvent.change(input, { target: { value: "Hello" } });
            fireEvent.keyPress(input, { key: "Enter", charCode: 13 });
            const position = { game_id: 42, move_number: 17 };
            expect(mockRoomProxy.channel.send).toHaveBeenLastCalledWith(
                "Hello",
                position,
                ...(context ? [context] : []),
            );
        },
    );

    test("opens historical viewing context independently of the live separator", () => {
        const props = propsWithGame();
        const onOpenChatVariation = jest.fn();
        render(
            <KibitzChatPanel
                {...props}
                onOpenChatVariation={onOpenChatVariation}
                items={[
                    {
                        ...makeChatItem("main", "room-stream", "Earlier move"),
                        game_id: 42,
                        move_number: 12,
                        viewing_position: { game_id: 42, move_number: 3 },
                    },
                    {
                        ...makeChatItem("branch", "room-stream", "A variation"),
                        game_id: 42,
                        move_number: 12,
                        viewing_position: {
                            game_id: 42,
                            move_number: 3,
                            variation: { from: 1, moves: "aabb", name: "Variation 3" },
                        },
                    },
                ]}
            />,
        );
        expect(screen.getAllByRole("button", { name: "Move 12" })).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", { name: "(looking at move 3)" }));
        expect(props.onOpenChatMove).toHaveBeenCalledWith(42, 3);
        fireEvent.click(screen.getByRole("button", { name: "(looking at move 3 of Variation 3)" }));
        expect(onOpenChatVariation).toHaveBeenCalledWith(
            expect.objectContaining({ game_id: 42, analysis_from: 1, analysis_moves: "aabb" }),
        );
    });

    test("sends plain chat while the main board belongs to the previous game", () => {
        const props = propsWithGame();
        props.room = { ...props.room, current_game: { game_id: 43 } } as KibitzRoomSummary;
        render(<KibitzChatPanel {...props} />);
        const input = screen.getByPlaceholderText("Message kibitz");
        fireEvent.change(input, { target: { value: "Hello again" } });
        fireEvent.keyPress(input, { key: "Enter", charCode: 13 });
        expect(mockRoomProxy.channel.send).toHaveBeenLastCalledWith("Hello again", undefined);
    });

    test("groups same-position messages and makes old-game headings plain text", () => {
        const props = propsWithGame();
        const items = [
            { ...makeChatItem("a", "room-stream", "First"), game_id: 42, move_number: 12 },
            { ...makeChatItem("b", "room-stream", "Second"), game_id: 42, move_number: 12 },
            { ...makeChatItem("c", "room-stream", "Earlier game"), game_id: 41, move_number: 12 },
            makeChatItem("d", "room-stream", "Legacy message"),
        ];
        const { rerender } = render(<KibitzChatPanel {...props} items={items} />);
        expect(screen.getAllByRole("button", { name: "Move 12" })).toHaveLength(1);
        fireEvent.click(screen.getByRole("button", { name: "Move 12" }));
        expect(props.onOpenChatMove).toHaveBeenCalledWith(42, 12);
        expect(screen.getAllByText("Move 12")).toHaveLength(2);
        rerender(
            <KibitzChatPanel
                {...props}
                room={{ ...props.room, current_game: undefined }}
                items={items}
            />,
        );
        expect(screen.queryByRole("button", { name: "Move 12" })).not.toBeInTheDocument();
        expect(screen.getAllByText("Move 12")).toHaveLength(2);
    });

    test("opens moves of an earlier game in that game", () => {
        const props = propsWithGame();
        const onOpenChatVariation = jest.fn();
        render(
            <KibitzChatPanel
                {...props}
                onOpenChatVariation={onOpenChatVariation}
                items={[
                    {
                        ...makeChatItem("old", "room-stream", "Earlier game"),
                        game_id: 41,
                        move_number: 12,
                        viewing_position: { game_id: 41, move_number: 7 },
                    },
                ]}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "Move 12" }));
        expect(onOpenChatVariation).toHaveBeenLastCalledWith(
            expect.objectContaining({ game_id: 41, analysis_from: 12, analysis_moves: "" }),
        );
        fireEvent.click(screen.getByRole("button", { name: "(looking at move 7)" }));
        expect(onOpenChatVariation).toHaveBeenLastCalledWith(
            expect.objectContaining({ game_id: 41, analysis_from: 7, analysis_moves: "" }),
        );
        expect(props.onOpenChatMove).not.toHaveBeenCalled();
    });

    test("links each historical group at its first comment", () => {
        const props = propsWithGame();
        const oldGameId = 41;
        const firstOldComment = makeChatItem("b", "room-stream", "First old comment");
        const unknownPlayer = { ...firstOldComment.author!, username: "" };
        const oldGame: KibitzWatchedGame = {
            game_id: oldGameId,
            board_size: "19x19",
            title: "Recorded game",
            black: unknownPlayer,
            white: unknownPlayer,
        };
        const items = [
            {
                ...makeChatItem("a", "room-stream", "Early current game comment"),
                created_at: Date.UTC(2026, 4, 17, 12, 35, 0),
                game_id: 42,
            },
            { ...firstOldComment, game_id: oldGameId },
            {
                ...makeChatItem("c", "room-stream", "System notice about another game"),
                type: "system" as const,
                game_id: 40,
            },
            {
                ...makeItem(),
                id: "d",
                created_at: firstOldComment.created_at,
                game_id: 99,
            },
            { ...makeChatItem("e", "room-stream", "Second old comment"), game_id: oldGameId },
            { ...makeChatItem("f", "room-stream", "Another old game"), game_id: 39 },
            { ...makeChatItem("g", "room-stream", "Back to the first game"), game_id: oldGameId },
            makeChatItem("h", "room-stream", "Untagged comment"),
            { ...makeChatItem("i", "room-stream", "Same game after a break"), game_id: oldGameId },
            { ...makeChatItem("j", "room-stream", "Back to the current game"), game_id: 42 },
            { ...makeChatItem("k", "room-stream", "Another current game comment"), game_id: 42 },
        ];
        const { container } = render(
            <KibitzChatPanel
                {...props}
                room={{ ...props.room, kind: "user" }}
                getHistoryGame={(id) => (id === oldGameId ? oldGame : undefined)}
                items={items}
                variations={[makeVariation()]}
            />,
        );

        const links = screen.getAllByRole("link");
        expect(links.map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
            ["Recorded game", "/game/41"],
            ["Game #39", "/game/39"],
            ["Recorded game", "/game/41"],
            ["Recorded game", "/game/41"],
        ]);
        expect(links[0].closest(".kibitz-chat-game-divider")?.previousElementSibling).toHaveClass(
            "date",
        );
        expect(
            Array.from(
                container.querySelectorAll('.kibitz-chat-game-divider, [data-testid="chat-line"]'),
                (line) => line.textContent,
            ),
        ).toEqual([
            "Early current game comment",
            "Recorded game",
            "First old comment",
            "System notice about another game",
            "Second old comment",
            "Game #39",
            "Another old game",
            "Recorded game",
            "Back to the first game",
            "Untagged comment",
            "Recorded game",
            "Same game after a break",
            "Current game",
            "Back to the current game",
            "Another current game comment",
        ]);
    });

    test("leaves comments with no confirmed watched game ungrouped", () => {
        const props = propsWithGame();
        const items = [
            {
                ...makeChatItem("a", "room-stream", "Untagged history"),
                viewing_position: { game_id: 39, move_number: 3 },
            },
            { ...makeChatItem("b", "room-stream", "Invalid ID"), game_id: -1 },
            { ...makeChatItem("c", "room-stream", "Unsafe ID"), game_id: 2 ** 53 },
            { ...makeChatItem("d", "room-stream", "Current game comment"), game_id: 42 },
            { ...makeChatItem("e", "game-chat", "Ordinary game chat"), game_id: 30 },
        ];
        const { rerender } = render(<KibitzChatPanel {...props} items={items} />);

        expect(screen.queryByRole("link")).not.toBeInTheDocument();
        expect(screen.queryByText("Current game", { exact: true })).not.toBeInTheDocument();
        expect(screen.getByText("Untagged history")).toBeVisible();
        expect(screen.getByText("Invalid ID")).toBeVisible();
        expect(screen.getByText("Unsafe ID")).toBeVisible();
        rerender(<KibitzChatPanel {...props} items={items} mode="game" />);
        expect(screen.queryByRole("link")).not.toBeInTheDocument();
        expect(screen.getByText("Ordinary game chat")).toBeVisible();
    });

    test("keeps move zero and ignores malformed metadata", () => {
        const props = propsWithGame();
        render(
            <KibitzChatPanel
                {...props}
                items={[
                    {
                        ...makeChatItem("a", "room-stream", "Before the first move"),
                        game_id: 42,
                        move_number: 0,
                    },
                    {
                        ...makeChatItem("b", "room-stream", "Invalid move"),
                        game_id: 42,
                        move_number: -1,
                    },
                ]}
            />,
        );
        expect(screen.getByRole("button", { name: "Move 0" })).toBeInTheDocument();
        expect(screen.queryByText("Move -1")).not.toBeInTheDocument();
    });
    test("highlights coordinates only for messages belonging to the current game", () => {
        const props = propsWithGame();
        const items = [
            { ...makeChatItem("a", "room-stream", "Current A19"), game_id: 42, move_number: 12 },
            { ...makeChatItem("b", "room-stream", "Older S7"), game_id: 41, move_number: 12 },
            makeChatItem("c", "room-stream", "Unknown A19"),
        ];
        const { rerender } = render(<KibitzChatPanel {...props} items={items} />);
        expect(screen.getByText("Current A19")).toHaveAttribute("data-board", "42");
        expect(screen.getByText("Older S7")).toHaveAttribute("data-board", "");
        expect(screen.getByText("Unknown A19")).toHaveAttribute("data-board", "");
        rerender(<KibitzChatPanel {...props} items={items} coordinateGoban={null} />);
        expect(screen.getByText("Current A19")).toHaveAttribute("data-board", "");
        const variationBoard = { game_id: 0 } as import("goban").Goban;
        rerender(<KibitzChatPanel {...props} items={items} coordinateGoban={variationBoard} />);
        expect(screen.getByText("Current A19")).toHaveAttribute("data-board", "0");
    });
});

describe.each(["room", "game"] as const)("%s chat scrolling", (mode) => {
    let scrollHeight: number;
    let frames: FrameRequestCallback[];

    beforeEach(() => {
        scrollHeight = 1000;
        frames = [];
        jest.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(
            () => scrollHeight,
        );
        jest.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
        jest.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
            frames.push(callback);
            return frames.length;
        });
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    function flushFrames() {
        act(() => {
            const pending = frames;
            frames = [];
            pending.forEach((callback) => callback(0));
        });
    }

    function chatProps(roomId = "room-1", count = 2) {
        return {
            ...baseProps(),
            mode,
            room: { ...makeRoom(), id: roomId, channel: `kibitz-${roomId}` },
            items: Array.from({ length: count }, (_, index) => ({
                ...makeChatItem(
                    `${roomId}-${index}`,
                    mode === "room" ? "room-stream" : "game-chat",
                    `Message ${index}`,
                ),
                room_id: roomId,
            })),
        };
    }

    test("opens at the latest message when history arrives after mount", () => {
        const { container, rerender } = render(<KibitzChatPanel {...chatProps("room-1", 0)} />);
        rerender(<KibitzChatPanel {...chatProps()} />);
        flushFrames();
        expect(container.querySelector(".chat-lines")?.scrollTop).toBe(scrollHeight);
    });

    test("keeps following when a late scroll event lands after more history rendered", () => {
        const { container, rerender } = render(<KibitzChatPanel {...chatProps()} />);
        flushFrames();
        const log = container.querySelector<HTMLDivElement>(".chat-lines")!;
        expect(log.scrollTop).toBe(1000);
        scrollHeight = 1500;
        fireEvent.scroll(log, { target: { scrollTop: 1000 } });
        expect(log.scrollTop).toBe(1500);
        scrollHeight = 1800;
        rerender(<KibitzChatPanel {...chatProps("room-1", 3)} />);
        flushFrames();
        expect(log.scrollTop).toBe(1800);
    });

    test("keeps the reading position when messages arrive in the same room", () => {
        const { container, rerender } = render(<KibitzChatPanel {...chatProps()} />);
        flushFrames();
        const log = container.querySelector<HTMLDivElement>(".chat-lines")!;
        fireEvent.scroll(log, { target: { scrollTop: 100 } });
        scrollHeight = 1200;
        rerender(<KibitzChatPanel {...chatProps("room-1", 3)} />);
        flushFrames();
        expect(log.scrollTop).toBe(100);
    });

    if (mode === "room") {
        test("keeps following the latest comment when the room changes games", () => {
            const props = chatProps();
            const items = props.items.map((item) => ({ ...item, game_id: 42 }));
            const { container, rerender } = render(
                <KibitzChatPanel
                    {...props}
                    room={{ ...props.room, current_game: { game_id: 42 } } as KibitzRoomSummary}
                    items={items}
                />,
            );
            flushFrames();
            scrollHeight = 1200;
            rerender(
                <KibitzChatPanel
                    {...props}
                    room={{ ...props.room, current_game: { game_id: 43 } } as KibitzRoomSummary}
                    items={items}
                />,
            );
            flushFrames();
            expect(screen.getByRole("link", { name: "Game #42" })).toBeVisible();
            expect(container.querySelector(".chat-lines")?.scrollTop).toBe(scrollHeight);
        });
    }

    test("opens the new room at the latest message after reading older messages", () => {
        const { container, rerender } = render(<KibitzChatPanel {...chatProps()} />);
        flushFrames();
        fireEvent.scroll(container.querySelector(".chat-lines")!, { target: { scrollTop: 0 } });
        rerender(<KibitzChatPanel {...chatProps("room-2")} />);
        flushFrames();
        expect(container.querySelector(".chat-lines")?.scrollTop).toBe(scrollHeight);
    });

    test("scrolls a new room with the same history length even when already following", () => {
        const { container, rerender } = render(<KibitzChatPanel {...chatProps()} />);
        flushFrames();
        scrollHeight = 1500;
        rerender(<KibitzChatPanel {...chatProps("room-2")} />);
        flushFrames();
        expect(container.querySelector(".chat-lines")?.scrollTop).toBe(scrollHeight);
    });

    test("opens the new room at the latest message when a hidden pane becomes visible", () => {
        const { container, rerender } = render(<KibitzChatPanel {...chatProps()} />);
        flushFrames();
        fireEvent.scroll(container.querySelector(".chat-lines")!, { target: { scrollTop: 0 } });
        rerender(<KibitzChatPanel {...chatProps("room-2")} visible={false} />);
        rerender(<KibitzChatPanel {...chatProps("room-2")} visible={true} />);
        flushFrames();
        expect(container.querySelector(".chat-lines")?.scrollTop).toBe(scrollHeight);
    });

    test("follows delayed history in a new room after reading older messages", () => {
        const { container, rerender } = render(<KibitzChatPanel {...chatProps()} />);
        flushFrames();
        fireEvent.scroll(container.querySelector(".chat-lines")!, { target: { scrollTop: 0 } });
        rerender(<KibitzChatPanel {...chatProps("room-2", 0)} />);
        rerender(<KibitzChatPanel {...chatProps("room-2")} />);
        flushFrames();
        expect(container.querySelector(".chat-lines")?.scrollTop).toBe(scrollHeight);
    });
});

describe("room presence and read-state batching", () => {
    let frames: Map<number, FrameRequestCallback>;
    let nextFrame: number;
    beforeEach(() => {
        frames = new Map();
        nextFrame = 0;
        mockRoomProxy.on.mockClear();
        mockRoomProxy.channel.markAsRead.mockClear();
        jest.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
            frames.set(++nextFrame, callback);
            return nextFrame;
        });
        jest.spyOn(window, "cancelAnimationFrame").mockImplementation((id) => {
            frames.delete(id);
        });
    });
    afterEach(() => {
        jest.restoreAllMocks();
    });
    function flushFrames() {
        act(() => {
            const pending = [...frames.values()];
            frames.clear();
            pending.forEach((callback) => callback(0));
        });
    }
    test("updates read state once per replay burst instead of once per message", () => {
        const { unmount } = render(<KibitzChatPanel {...baseProps()} />);
        flushFrames();
        mockRoomProxy.channel.markAsRead.mockClear();
        const chat = mockRoomProxy.on.mock.calls.find(([event]) => event === "chat")![1];
        act(() => {
            for (let index = 0; index < 500; ++index) {
                chat();
            }
        });
        expect(mockRoomProxy.channel.markAsRead).not.toHaveBeenCalled();
        expect(frames.size).toBe(1);
        flushFrames();
        expect(mockRoomProxy.channel.markAsRead).toHaveBeenCalledTimes(1);
        unmount();
    });
    test("does not refresh or mark the previous room as read after switching rooms", () => {
        const { rerender, unmount } = render(<KibitzChatPanel {...baseProps()} />);
        flushFrames();
        const chat = mockRoomProxy.on.mock.calls.find(([event]) => event === "chat")![1];
        act(() => {
            chat();
        });
        rerender(
            <KibitzChatPanel
                {...baseProps()}
                room={{ ...makeRoom(), id: "next", channel: "kibitz-next" }}
            />,
        );
        mockRoomProxy.channel.markAsRead.mockClear();
        flushFrames();
        expect(mockRoomProxy.channel.markAsRead).not.toHaveBeenCalled();
        unmount();
    });
});

describe("empty preset room invitation", () => {
    beforeEach(() => {
        data.set("kibitz.chat_tab", "room");
    });

    const invitation = "Tip: you can start your own room for any game and invite others.";

    test("invites the only viewer of a preset room to start a room", () => {
        const onCreateRoom = jest.fn();
        render(
            <KibitzChatPanel
                {...baseProps()}
                room={{ ...makeRoom(), viewer_count: 1 }}
                onCreateRoom={onCreateRoom}
            />,
        );
        expect(screen.getByText(invitation)).toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", { name: "Create a room" }));
        expect(onCreateRoom).toHaveBeenCalledTimes(1);
    });

    test("shows the line without a button when the reader cannot create a room", () => {
        render(<KibitzChatPanel {...baseProps()} />);
        expect(screen.getByText(invitation)).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Create a room" })).toBeNull();
    });

    test.each([
        ["a preset room with other viewers", { viewer_count: 2 }],
        ["a room someone started", { kind: "user" as const, viewer_count: 1 }],
    ])("leaves out the invitation in %s", (_label, overrides) => {
        render(
            <KibitzChatPanel
                {...baseProps()}
                room={{ ...makeRoom(), ...overrides }}
                onCreateRoom={jest.fn()}
            />,
        );
        expect(screen.queryByText(invitation)).toBeNull();
    });

    test("is not shown on the game chat tab", () => {
        render(<KibitzChatPanel {...baseProps()} mode="game" onCreateRoom={jest.fn()} />);
        expect(screen.queryByText(invitation)).toBeNull();
    });
});

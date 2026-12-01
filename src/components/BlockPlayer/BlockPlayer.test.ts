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

// How the auto-block rule for new accounts reaches the client's block state: a
// player id at or above the published floor is blocked in every way by a user
// whose account carries the flag, until an explicit block row says otherwise.

import * as data from "@/lib/data";
import cached from "@/lib/cached";
import { put } from "@/lib/requests";
import {
    BlockState,
    chatUserClassName,
    getBlocks,
    player_is_ignored,
    setGameBlock,
    setIgnore,
} from "./BlockPlayer";

jest.mock("@/lib/requests", () => ({ put: jest.fn(() => Promise.resolve({})) }));
jest.mock("@/lib/ITC", () => ({
    __esModule: true,
    default: { send: jest.fn(), register: jest.fn() },
}));
jest.mock("@/lib/sockets", () => ({ socket: { on: jest.fn(), off: jest.fn(), send: jest.fn() } }));
jest.mock("@/lib/player_cache", () => ({ fetch: jest.fn(() => Promise.resolve({})) }));
jest.mock("@/lib/misc", () => ({ errorAlerter: jest.fn(), errorLogger: jest.fn() }));
jest.mock("@/lib/cached", () => ({ __esModule: true, default: { blocks: "cached.blocks" } }));

const FLOOR = 5000;

function signIn(auto_block_new_accounts: boolean) {
    data.set("user", {
        anonymous: false,
        id: 10,
        username: "target",
        auto_block_new_accounts,
    } as unknown as rest_api.UserConfig);
}

function explicitBlock(blocked: number, flags: Partial<BlockState>): BlockState {
    return Object.assign(new BlockState(blocked), flags);
}

function hideStyle(player_id: number): string | null | undefined {
    return document.getElementById(`ignore-style-${player_id}`)?.textContent;
}

beforeEach(() => {
    signIn(true);
    data.set("config.new_account_id_floor", FLOOR);
    data.set(cached.blocks, []);
    (put as jest.Mock).mockClear();
});

test("a new account is blocked in every way, automatically", () => {
    const block = getBlocks(FLOOR);
    expect(block).toMatchObject({
        block_chat: true,
        block_games: true,
        block_announcements: true,
        automatic: true,
    });
    expect(player_is_ignored(FLOOR)).toBe(true);
});

test("an account below the floor is not blocked", () => {
    expect(getBlocks(FLOOR - 1).block_games).toBe(false);
    expect(player_is_ignored(FLOOR - 1)).toBe(false);
});

test("the rule needs the flag and a known floor", () => {
    signIn(false);
    expect(getBlocks(FLOOR).block_chat).toBe(false);

    signIn(true);
    data.set("config.new_account_id_floor", undefined);
    expect(getBlocks(FLOOR).block_chat).toBe(false);
    expect(player_is_ignored(FLOOR)).toBe(false);
});

test("the user is never blocked from themselves", () => {
    data.set("config.new_account_id_floor", 1);
    expect(getBlocks(10).block_chat).toBe(false);
    expect(player_is_ignored(10)).toBe(false);
});

test("an explicit block row overrides the rule, whatever it says", () => {
    data.set(cached.blocks, [
        explicitBlock(FLOOR + 1, {
            block_chat: false,
            block_games: true,
            block_announcements: false,
        }),
    ]);

    expect(getBlocks(FLOOR + 1)).toMatchObject({
        block_chat: false,
        block_games: true,
        block_announcements: false,
        automatic: false,
    });
    expect(player_is_ignored(FLOOR + 1)).toBe(false);
});

test("a chat line from a new account registers the hide style when first seen", () => {
    expect(chatUserClassName(FLOOR + 10)).toBe(`chat-user-${FLOOR + 10}`);
    expect(hideStyle(FLOOR + 10)).toContain("display: none");

    expect(chatUserClassName(FLOOR - 10)).toBe(`chat-user-${FLOOR - 10}`);
    expect(hideStyle(FLOOR - 10)).toBeUndefined();
});

test("the hide style lifts once an explicit row allows chat", () => {
    chatUserClassName(FLOOR + 20);
    expect(hideStyle(FLOOR + 20)).toContain("display: none");

    data.set(cached.blocks, [explicitBlock(FLOOR + 20, { block_chat: false })]);
    expect(hideStyle(FLOOR + 20)).toContain("display: block");
});

test("the hide styles lift when the flag is turned off", () => {
    chatUserClassName(FLOOR + 30);
    expect(hideStyle(FLOOR + 30)).toContain("display: none");

    signIn(false);
    expect(hideStyle(FLOOR + 30)).toContain("display: block");
});

test("unticking one option of an automatic block writes the other two as explicit blocks", () => {
    setIgnore(FLOOR + 40, false);

    expect(put).toHaveBeenCalledWith(`players/${FLOOR + 40}/block`, {
        block_chat: 0,
        block_games: 1,
        block_announcements: 1,
    });
    expect(getBlocks(FLOOR + 40)).toMatchObject({
        block_chat: false,
        block_games: true,
        block_announcements: true,
        automatic: false,
    });
    expect(player_is_ignored(FLOOR + 40)).toBe(false);
});

test("a change to an explicit block sends only the changed option", () => {
    data.set(cached.blocks, [explicitBlock(7, { block_chat: true })]);
    setGameBlock(7, true);

    expect(put).toHaveBeenCalledWith("players/7/block", { block_games: 1 });
    expect(getBlocks(7)).toMatchObject({ block_chat: true, block_games: true });
});

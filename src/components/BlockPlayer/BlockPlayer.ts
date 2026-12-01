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

import { put } from "@/lib/requests";
import * as data from "@/lib/data";
import { errorAlerter, errorLogger } from "@/lib/misc";
import ITC from "@/lib/ITC";
import cached from "@/lib/cached";
import * as player_cache from "@/lib/player_cache";

export class BlockState {
    blocked: number; // player id
    username?: string;

    block_chat = false;
    block_games = false;
    block_announcements = false;
    /**
     * Not a block the player set: the auto-block rule for new accounts, which a
     * moderator turned on for their account. Writing any block for this player
     * replaces it with an explicit one.
     */
    automatic = false;

    constructor(blocked: number) {
        this.blocked = blocked;
    }
}

type BlockFlags = Pick<BlockState, "block_chat" | "block_games" | "block_announcements">;

const ignores: { [player_id: number | string]: boolean } = {};
// Players the auto-block rule hides from chat, registered as chat first shows each of them
const auto_ignores: { [player_id: number | string]: boolean } = {};
let block_states: { [player_id: number | string]: BlockState } = {};

/**
 * Whether the auto-block rule covers a player: the signed-in user's account
 * auto-blocks new accounts, and the player's id is at or above the floor the
 * server publishes for accounts newer than the site's threshold.
 */
function autoBlockApplies(player_id: number): boolean {
    const user = data.get("user");
    if (!user?.auto_block_new_accounts || user.id === player_id) {
        return false;
    }
    const floor = data.get("config.new_account_id_floor");
    return typeof floor === "number" && player_id >= floor;
}

function automaticBlock(player_id: number): BlockState {
    const state = new BlockState(player_id);
    state.block_chat = true;
    state.block_games = true;
    state.block_announcements = true;
    state.automatic = true;
    return state;
}

/**
 * Record one block change locally and send it to the server. An automatic
 * block is sent whole with the change applied, so it becomes an explicit block
 * that still carries the two options the player did not touch.
 */
function writeBlock(player_id: number, change: Partial<BlockFlags>) {
    const current = getBlocks(player_id);
    const next = Object.assign(new BlockState(player_id), current, change, { automatic: false });
    block_states[player_id] = next;

    const flags: Array<keyof BlockFlags> = current.automatic
        ? ["block_chat", "block_games", "block_announcements"]
        : (Object.keys(change) as Array<keyof BlockFlags>);
    const payload: { [flag: string]: 0 | 1 } = {};
    for (const flag of flags) {
        payload[flag] = next[flag] ? 1 : 0;
    }

    put(`players/${player_id}/block`, payload)
        .then(() => {
            ITC.send("update-blocks", true);
        })
        .catch(errorAlerter);
}

export function setIgnore(player_id: number, tf: boolean) {
    if (tf) {
        ignoreUser(player_id);
    } else {
        unIgnoreUser(player_id);
    }

    if (player_id > 0) {
        writeBlock(player_id, { block_chat: tf });
    }
}

export function setGameBlock(player_id: number, tf: boolean) {
    if (player_id > 0) {
        writeBlock(player_id, { block_games: tf });
    }
}

export function setAnnouncementBlock(player_id: number, tf: boolean) {
    if (player_id > 0) {
        writeBlock(player_id, { block_announcements: tf });
    }
}

/**
 * Get blocks statuses for a given user: their explicit block state if they
 * have one, otherwise an automatic block when the auto-block rule covers them.
 */
export function getBlocks(user_id: number): BlockState {
    if (user_id in block_states) {
        return block_states[user_id];
    }
    if (autoBlockApplies(user_id)) {
        return automaticBlock(user_id);
    }
    return new BlockState(user_id);
}

export function getAllBlocks(): BlockState[] {
    return Object.keys(block_states).map((k: number | string) => block_states[k]);
}

export function getAllBlocksWithUsernames(): Promise<BlockState[]> {
    const ret: BlockState[] = Object.keys(block_states).map((k) => block_states[k]);

    return Promise.all(
        ret
            .filter((bs) => bs.blocked)
            .map((bs) =>
                player_cache
                    .fetch(bs.blocked, ["username"])
                    .then((player) => (bs.username = player.username)),
            ),
    ).then(() => {
        ret.sort((a, b) => a.username?.localeCompare(b.username ?? "") ?? 0);
        return ret;
    });
}

export function player_is_ignored(user_id: number) {
    return user_id in ignores || (!(user_id in block_states) && autoBlockApplies(user_id));
}

/**
 * The class a chat line carries so the per-player hide style can find it. The
 * auto-block rule names no player until chat shows one, so a line from a
 * player it covers also registers that style.
 */
export function chatUserClassName(user_id: number): string {
    if (!(user_id in auto_ignores) && !(user_id in ignores) && player_is_ignored(user_id)) {
        auto_ignores[user_id] = true;
        createOrUpdateStyle(user_id, "none");
    }
    return `chat-user-${user_id}`;
}

function createOrUpdateStyle(uid: number, display: string) {
    const styleId = `ignore-style-${uid}`;
    let style = document.getElementById(styleId) as HTMLStyleElement;

    if (!style) {
        style = document.createElement("style");
        style.type = "text/css";
        style.id = styleId;
        document.head.appendChild(style);
    }

    style.textContent = `.chat-user-${uid} { display: ${display} !important; }`;
}

function ignoreUser(uid: number, dont_fetch = false) {
    if (dont_fetch) {
        ignores[uid] = true;
        createOrUpdateStyle(uid, "none");
    } else {
        player_cache
            .fetch(uid, ["ui_class"])
            .then((obj) => {
                if ((obj.ui_class?.indexOf("moderator") || 0) < 0) {
                    ignores[uid] = true;
                    createOrUpdateStyle(uid, "none");
                } else {
                    console.error("Can't ignore a moderator.");
                }
            })
            .catch(errorLogger);
    }
}

function unIgnoreUser(uid: number) {
    delete ignores[uid];
    delete auto_ignores[uid];
    createOrUpdateStyle(uid, "block");
}

data.watch(cached.blocks, (blocks: BlockState[]) => {
    try {
        if (!blocks) {
            return;
        }

        block_states = {};
        const new_ignores: { [player_id: number]: boolean } = {};
        for (const entry of blocks) {
            block_states[entry.blocked] = entry;
            if (entry.block_chat) {
                new_ignores[entry.blocked] = true;
            }
        }

        for (const uid in new_ignores) {
            if (!(uid in ignores)) {
                ignoreUser(Number(uid), true);
            }
        }
        for (const uid in ignores) {
            if (!(uid in new_ignores)) {
                unIgnoreUser(Number(uid));
            }
        }
        // An explicit block now speaks for a player the auto-block rule was hiding
        for (const uid in auto_ignores) {
            if (uid in block_states) {
                delete auto_ignores[uid];
                if (!(uid in new_ignores)) {
                    createOrUpdateStyle(Number(uid), "block");
                }
            }
        }
    } catch (e) {
        console.error("Failed to set blocks. Blocks was ", blocks);
        console.error(e);
        data.remove(cached.blocks);
    }
});

data.watch("user", (user) => {
    if (user?.auto_block_new_accounts) {
        return;
    }
    // The rule no longer applies to this user: the players it hid, and only those, come back
    for (const uid in auto_ignores) {
        delete auto_ignores[uid];
        createOrUpdateStyle(Number(uid), "block");
    }
});

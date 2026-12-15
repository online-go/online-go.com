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
import { _ } from "@/lib/translate";
import { post } from "@/lib/requests";
import { alert } from "@/lib/swal_config";
import { GobanEngineConfig } from "goban";
import { errorAlerter } from "@/lib/misc";
import { toast } from "@/lib/toast";

import { pgettext } from "@/lib/translate";

// Must match back-end MODERATOR_POWER definition
export enum MODERATOR_POWERS {
    NONE = 0,
    HANDLE_SCORE_CHEAT = 0b001,
    HANDLE_ESCAPING = 0b010,
    HANDLE_STALLING = 0b100,
    SUSPEND = 0b1000,
    ASSESS_AI_PLAY = 0b10000,
    SEE_REPORTED_USER_BANNED_STATUS = 0b100000,
    AI_DETECTOR = 0b1000000,
    HANDLE_SANDBAGGING = 0b10000000,
    HANDLE_MALICIOUS_REPORT = 0b100000000,
    MODERATE_PEER_REVIEW = 0b1000000000,
    HANDLE_ENDLESS_PUZZLES = 0b10000000000,
}

/** True when the user may moderate endless puzzles: a moderator, a superuser, or a holder of that power. */
export function canModerateEndlessPuzzles(user: rest_api.UserConfig): boolean {
    return (
        user.is_moderator ||
        user.is_superuser ||
        (user.moderator_powers & MODERATOR_POWERS.HANDLE_ENDLESS_PUZZLES) !== 0
    );
}

export const MOD_POWER_NAMES: { [key in MODERATOR_POWERS]: string } = {
    [MODERATOR_POWERS.NONE]: pgettext("... as in 'moderators powers: None'", "None"),
    [MODERATOR_POWERS.HANDLE_SCORE_CHEAT]: pgettext(
        "A label for a moderator power",
        "Handle Score Cheating Reports",
    ),
    [MODERATOR_POWERS.HANDLE_ESCAPING]: pgettext(
        "A label for a moderator power",
        "Handle Escaping Reports",
    ),
    [MODERATOR_POWERS.HANDLE_STALLING]: pgettext(
        "A label for a moderator power",
        "Handle Stalling Reports",
    ),
    [MODERATOR_POWERS.SUSPEND]: pgettext("A label for a moderator power", "Vote for Suspension"),
    [MODERATOR_POWERS.ASSESS_AI_PLAY]: pgettext(
        "A label for a moderator power, to assess gameplay for ai-like moves",
        "Assess AI Play",
    ),
    [MODERATOR_POWERS.SEE_REPORTED_USER_BANNED_STATUS]: pgettext(
        "A label for a moderator power",
        "See reported user's banned status",
    ),
    [MODERATOR_POWERS.AI_DETECTOR]: pgettext("A label for a moderator power", "AI Detection team"),
    [MODERATOR_POWERS.HANDLE_SANDBAGGING]: pgettext(
        "A label for a moderator power",
        "Handle Sandbagging Reports",
    ),
    [MODERATOR_POWERS.HANDLE_MALICIOUS_REPORT]: pgettext(
        "A label for a moderator power",
        "Handle Malicious Reports",
    ),
    [MODERATOR_POWERS.MODERATE_PEER_REVIEW]: pgettext(
        "A label for a moderator power",
        "Moderate Peer Review System",
    ),
    [MODERATOR_POWERS.HANDLE_ENDLESS_PUZZLES]: pgettext(
        "A label for a moderator power",
        "Handle endless puzzle reports",
    ),
};

export function doAnnul(
    engine: GobanEngineConfig,
    tf: boolean,
    onGameAnnulled: ((tf: boolean) => void) | null = null,
    init_prompt: string = "",
): void {
    let moderation_note: string | null = null;
    do {
        moderation_note = tf
            ? prompt(_("ANNULMENT - Moderator note:"), init_prompt)
            : prompt(_("Un-annulment - Moderator note:"), init_prompt);
        if (moderation_note == null) {
            return;
        }
        moderation_note = moderation_note
            .trim()
            .replace(/(black)\b/gi, `player ${engine.players?.black.id}`)
            .replace(/(white)\b/gi, `player ${engine.players?.white.id}`);
    } while (moderation_note === "");

    const annul_request: rest_api.moderation.AnnulList = {
        games: [engine.game_id as number],
        annul: tf,
        moderation_note: moderation_note,
    };

    post("moderation/annul", annul_request)
        .then((result: rest_api.moderation.AnnulResult) => {
            console.log("annul result", result);
            if (!result["failed"].length) {
                if (tf) {
                    toast(<div>Game has been annulled</div>, 2000);
                } else {
                    toast(<div>Game ranking has been restored</div>, 2000);
                }
                onGameAnnulled?.(tf);
            } else {
                void alert.fire({ text: _("Something went wrong, no action taken!") });
            }
        })
        .catch(errorAlerter);
}

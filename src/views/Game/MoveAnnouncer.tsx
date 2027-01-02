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
import { MoveTree } from "goban";

import { current_language, interpolate, npgettext, pgettext } from "@/lib/translate";
import * as preferences from "@/lib/preferences";
import { sfx } from "@/lib/sfx";
import { useGobanController } from "./goban_context";

function countCaptures(move: MoveTree): number {
    const before = move.parent?.state;
    if (!before) {
        return 0;
    }
    return move.player === 1
        ? move.state.black_prisoners - before.black_prisoners
        : move.state.white_prisoners - before.white_prisoners;
}

function describeMove(move: MoveTree, coordinates: string): string {
    const black = move.player === 1;

    if (move.x < 0) {
        return black
            ? pgettext("Read aloud when a player passes", "Black passes")
            : pgettext("Read aloud when a player passes", "White passes");
    }

    const played = interpolate(
        black
            ? pgettext("Read aloud when a stone is played, like Black D4", "Black {{coordinates}}")
            : pgettext("Read aloud when a stone is played, like White D4", "White {{coordinates}}"),
        { coordinates },
    );
    const captures = countCaptures(move);
    if (captures <= 0) {
        return played;
    }
    return (
        played +
        ", " +
        interpolate(
            npgettext(
                "Read aloud after a move that captures stones, like Black D4, 2 stones captured",
                "{{count}} stone captured",
                "{{count}} stones captured",
                captures,
            ),
            { count: captures },
        )
    );
}

function speak(text: string): void {
    if (!("speechSynthesis" in window)) {
        return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = current_language;
    utterance.volume = sfx.getVolume("master");
    window.speechSynthesis.speak(utterance);
}

/**
 * Tells the user about each move as it is played in a game. Screen readers read
 * the live region. The browser also speaks the move when the
 * "accessibility.speak-moves" preference is on.
 */
export function MoveAnnouncer(): React.ReactElement {
    const goban = useGobanController().goban;
    const [announcement, setAnnouncement] = React.useState({ id: 0, text: "" });

    React.useEffect(() => {
        // Null until the game has loaded
        let last_move_number: number | null = goban.engine.last_official_move.move_number || null;

        // The user can be looking at an earlier position when a move arrives,
        // so this doesn't use cur_move.
        const announce = (text: string) => {
            setAnnouncement((prev) => ({ id: prev.id + 1, text }));
            if (preferences.get("accessibility.speak-moves")) {
                speak(text);
            }
        };

        const announceLastMove = (missed: number = 0) => {
            const move = goban.engine.last_official_move;
            last_move_number = move.move_number;
            const text = describeMove(move, goban.engine.prettyCoordinates(move.x, move.y));
            const skipped =
                missed > 1
                    ? interpolate(
                          pgettext(
                              "Read aloud before the latest move after reconnecting",
                              "{{count}} moves played",
                          ),
                          { count: missed },
                      ) + ". "
                    : "";
            announce(skipped + text);
        };

        const announceUndo = () => {
            last_move_number = goban.engine.last_official_move.move_number;
            announce(pgettext("Read aloud when a move is taken back", "Move undone"));
        };

        const onMoveMade = () => announceLastMove();

        // The game loads again after a lost connection, without a "move-made"
        // event for the moves played in the meantime.
        const onLoad = () => {
            const move_number = goban.engine.last_official_move.move_number;
            if (last_move_number !== null && move_number > last_move_number) {
                announceLastMove(move_number - last_move_number);
            }
            last_move_number = move_number;
        };

        goban.on("move-made", onMoveMade);
        goban.on("load", onLoad);
        goban.on("audio-undo-granted", announceUndo);
        return () => {
            goban.off("move-made", onMoveMade);
            goban.off("load", onLoad);
            goban.off("audio-undo-granted", announceUndo);
            window.speechSynthesis?.cancel();
        };
    }, [goban]);

    return (
        <div className="sr-only" role="status" aria-live="polite">
            {/* The key makes screen readers read the same text twice in a row */}
            <span key={announcement.id}>{announcement.text}</span>
        </div>
    );
}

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
import { interpolate, npgettext, pgettext } from "@/lib/translate";
import type { KibitzRoomSummary } from "@/models/kibitz";
import { getKibitzRoomLockedTooltip } from "./kibitzAnalysisPolicyText";
import { KIBITZ_BUSY_ROOM_VIEWERS, type KibitzRoomActivity } from "./kibitzRoomActivity";
import "./KibitzRoomList.css";

interface KibitzRoomListProps {
    rooms: KibitzRoomSummary[];
    activeRoomId: string;
    onSelectRoom: (roomId: string) => void;
    onCreateRoom?: () => void;
    canOpenCreateRoomFlow: boolean;
    signInHref: string;
    blockedRoomIds?: Set<string>;
    roomActivity?: ReadonlyMap<string, KibitzRoomActivity>;
}

/**
 * The rooms of the Kibitz left aside, laid out like the chat page's channel
 * list: one line per room with the viewer count on the right and the active
 * room filled with the primary colour. An intro line and a "Create a room"
 * button share the first row, then come the rooms people started, then the
 * automatic (preset) rooms.
 */
export function KibitzRoomList({
    rooms,
    activeRoomId,
    onSelectRoom,
    onCreateRoom,
    canOpenCreateRoomFlow,
    signInHref,
    blockedRoomIds,
    roomActivity,
}: KibitzRoomListProps): React.ReactElement {
    const roomGroups = [
        {
            id: "other",
            label: pgettext("Heading above Kibitz rooms that people started", "Rooms"),
            rooms: rooms.filter((room) => room.kind !== "preset"),
        },
        {
            id: "preset",
            label: pgettext(
                "Heading above preset Kibitz rooms, which pick their game automatically",
                "Automatic rooms",
            ),
            rooms: rooms.filter((room) => room.kind === "preset"),
        },
    ].filter((group) => group.rooms.length > 0);

    return (
        <div className="KibitzRoomList">
            {onCreateRoom ? (
                <div className="KibitzRoomList-intro">
                    <p className="KibitzRoomList-introText">
                        {pgettext(
                            "Line at the top of the Kibitz room list",
                            "Choose a room to enter or start your own.",
                        )}
                    </p>
                    {canOpenCreateRoomFlow ? (
                        <button
                            type="button"
                            className="primary KibitzRoomList-createButton"
                            onClick={onCreateRoom}
                        >
                            <i className="fa fa-plus" aria-hidden="true" />{" "}
                            {pgettext(
                                "Button at the top of the Kibitz room list that creates a room",
                                "Create a room",
                            )}
                        </button>
                    ) : (
                        <a className="btn primary KibitzRoomList-createButton" href={signInHref}>
                            {pgettext(
                                "Button label for signing in before creating a Kibitz room",
                                "Sign in to create a room",
                            )}
                        </a>
                    )}
                </div>
            ) : null}
            <div className="KibitzRoomList-items">
                {roomGroups.map((group, groupIndex) => (
                    <section
                        className="KibitzRoomList-group"
                        aria-label={group.label}
                        key={group.id}
                    >
                        <h4 className="KibitzRoomList-groupHeading">
                            <span>{group.label}</span>
                            {groupIndex === 0 && (
                                <span
                                    className="KibitzRoomList-countHeading"
                                    role="img"
                                    aria-label={pgettext("Kibitz room count column", "Spectators")}
                                    title={pgettext("Kibitz room count column", "Spectators")}
                                >
                                    <i className="fa fa-user" aria-hidden="true" />
                                </span>
                            )}
                        </h4>
                        {group.rooms.map((room) => {
                            const isActive = room.id === activeRoomId;
                            const isBlocked = blockedRoomIds?.has(room.id) ?? false;
                            const description =
                                room.description ??
                                pgettext(
                                    "Fallback subtitle shown in the kibitz room list when no room description exists",
                                    "No room description",
                                );
                            const tooltip = isBlocked
                                ? getKibitzRoomLockedTooltip()
                                : room.kind === "preset"
                                  ? interpolate(
                                        pgettext(
                                            "Tooltip on a preset kibitz room: the Preset label and the room description",
                                            "Preset · {{description}}",
                                        ),
                                        { description },
                                    )
                                  : description;

                            const activity = roomActivity?.get(room.id);
                            const activityLabel =
                                activity === "new"
                                    ? pgettext("Kibitz room activity description", "New room")
                                    : activity === "busy"
                                      ? interpolate(
                                            pgettext(
                                                "Kibitz room activity description",
                                                "Passed {{count}} viewers",
                                            ),
                                            { count: KIBITZ_BUSY_ROOM_VIEWERS },
                                        )
                                      : null;

                            return (
                                <button
                                    key={room.id}
                                    type="button"
                                    className={
                                        "KibitzRoomList-item" +
                                        (isActive ? " active" : "") +
                                        (isBlocked ? " blocked" : "")
                                    }
                                    disabled={isBlocked}
                                    title={tooltip}
                                    aria-label={interpolate(
                                        npgettext(
                                            "Kibitz room name and spectator count",
                                            "{{room}}, {{count}} spectator",
                                            "{{room}}, {{count}} spectators",
                                            room.viewer_count,
                                        ),
                                        { room: room.title, count: room.viewer_count },
                                    )}
                                    aria-description={activityLabel ?? undefined}
                                    onClick={() => onSelectRoom(room.id)}
                                >
                                    <span className="room-title">
                                        {isBlocked ? (
                                            <i className="fa fa-lock" aria-hidden="true" />
                                        ) : null}
                                        {room.title}
                                    </span>
                                    <span
                                        className="room-viewer-count"
                                        title={interpolate(
                                            npgettext(
                                                "Tooltip for the viewer count shown in the kibitz room list",
                                                "{{count}} spectator",
                                                "{{count}} spectators",
                                                room.viewer_count,
                                            ),
                                            { count: room.viewer_count },
                                        )}
                                    >
                                        {activity ? (
                                            <span className="room-activity" aria-hidden="true">
                                                {activity === "new" ? (
                                                    pgettext(
                                                        "Short badge for a new Kibitz room",
                                                        "New",
                                                    )
                                                ) : (
                                                    <i className="fa fa-arrow-up" />
                                                )}
                                            </span>
                                        ) : null}
                                        {room.viewer_count}
                                    </span>
                                </button>
                            );
                        })}
                    </section>
                ))}
            </div>
        </div>
    );
}

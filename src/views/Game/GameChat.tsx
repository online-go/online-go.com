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

import * as data from "@/lib/data";
import { chatUserClassName } from "@/components/BlockPlayer";
import * as preferences from "@/lib/preferences";
import * as React from "react";
import { LineText } from "@/components/misc-ui";
import { sanitizeMessage } from "@/lib/misc";
import { Link } from "react-router-dom";
import { _, pgettext, interpolate, current_language, moment } from "@/lib/translate";
import { Player } from "@/components/Player";
import { profanity_filter } from "@/lib/profanity_filter";
import { GobanRenderer, Goban, protocol } from "goban";
import { ChatUserList, ChatUserCount } from "@/components/ChatUserList";
import { TabCompleteInput } from "@/components/TabCompleteInput";
import { chat_markup } from "@/components/Chat";
import { inGameModChannel } from "@/lib/chat_manager";
import { MoveTree } from "goban";
import { useGamePlayersLoaded, usePhase, useUserIsParticipant } from "./GameHooks";
import { useGobanController } from "./goban_context";
import { useGameKibitzRooms } from "./useGameKibitzRooms";
import { GameKibitzRooms } from "./GameKibitzRooms";
import "./GameChat.css";

export type ChatMode = "main" | "malkovich" | "moderator" | "hidden" | "personal";
interface GameChatProperties {
    channel: string;
    game_id?: number;
    review_id?: number;
    /** List the kibitz rooms showing this game or review under the user list.
     *  The Game page sets this for games, demo boards and reviews; the annul
     *  queue does not. */
    show_kibitz_rooms?: boolean;
}

interface ChatLine {
    chat_id: string;
    body:
        | string
        | protocol.GameChatAnalysisMessage
        | protocol.GameChatReviewMessage
        | protocol.GameChatTranslatedMessage;
    date: number;
    move_number?: number;
    from?: number;
    moves?: string;
    channel?: string;
    player_id: number;
    username?: string;
}

interface GameChatLineProperties {
    line: ChatLine;
    last_line: ChatLine;
    game_id?: number;
    review_id?: number;
}

export function GameChat(props: GameChatProperties): React.ReactElement {
    const user = data.get("user");
    const goban_controller = useGobanController();
    const goban = goban_controller.goban;
    const defaultChatMode = preferences.get("chat-mode") as ChatMode;
    const ref_chat_log = React.useRef<HTMLDivElement>(null);
    const scrolled_to_bottom = React.useRef(true);
    const [show_quick_chat, setShowQuickChat] = React.useState(false);
    const [selected_chat_log, setSelectedChatLog] = React.useState(
        goban_controller.selected_chat_log,
    );
    const [show_player_list, setShowPlayerList] = React.useState(false);

    const chat_log_hash = React.useRef<{ [k: string]: boolean }>({});
    const chat_lines = React.useRef<ChatLine[]>([]);
    const [, refresh] = React.useState<number>();
    const userIsPlayer = useUserIsParticipant(goban);
    const phase = usePhase(goban);
    const players_loaded = useGamePlayersLoaded(goban);
    // Mirrors the server's room access rule: a player may not enter a kibitz
    // room on their own game until it has finished. Until the players are
    // known nobody counts as a player, so wait for them before fetching. The
    // rule is about games in progress, so a review is never hidden.
    const kibitz_hidden =
        !props.review_id && (!players_loaded || (userIsPlayer && phase !== "finished"));
    const kibitz_rooms = useGameKibitzRooms(
        props.show_kibitz_rooms
            ? { game_id: props.game_id, review_id: props.review_id }
            : undefined,
        kibitz_hidden,
    );

    React.useEffect(() => {
        goban_controller.on("selected_chat_log", setSelectedChatLog);
        return () => {
            goban_controller.off("selected_chat_log", setSelectedChatLog);
        };
    }, [goban_controller]);

    React.useEffect(() => {
        const user = data.get("user");
        if (
            user.is_moderator &&
            !props.review_id &&
            props.game_id &&
            inGameModChannel(props.game_id)
        ) {
            // A moderator who joined anonymously stays out of the public chat.
            goban_controller.setSelectedChatLog("hidden");
        } else if (!userIsPlayer && !user.is_moderator) {
            goban_controller.setSelectedChatLog("main");
        } else {
            goban_controller.setSelectedChatLog(defaultChatMode);
        }
    }, [userIsPlayer, goban_controller]);

    React.useEffect(() => {
        if (!goban) {
            return;
        }

        scrolled_to_bottom.current = true;
        chat_log_hash.current = {};
        let chat_update_debounce: ReturnType<typeof setTimeout> | null = null;
        const debouncedChatUpdate = () => {
            if (chat_update_debounce) {
                return;
            }
            chat_update_debounce = setTimeout(() => {
                chat_update_debounce = null;
                refresh(Math.random());
            }, 1);
        };

        const onChat = (line: protocol.GameChatLine) => {
            if (!(line.chat_id in chat_log_hash.current)) {
                chat_log_hash.current[line.chat_id] = true;
                chat_lines.current.push(line);
                debouncedChatUpdate();
            }
        };

        const onChatRemove = (obj: { chat_ids: string[] }) => {
            for (const chat_id of obj.chat_ids) {
                for (let i = 0; i < chat_lines.current.length; ++i) {
                    if (chat_lines.current[i].chat_id === chat_id) {
                        chat_lines.current.splice(i, 1);
                        delete chat_log_hash.current[chat_id];
                        break;
                    } else {
                        console.log(chat_id, chat_lines.current[i]);
                    }
                }
            }
            debouncedChatUpdate();
        };

        const onChatReset = () => {
            chat_lines.current.length = 0;
            chat_log_hash.current = {};
            debouncedChatUpdate();
        };

        for (const line of goban.chat_log) {
            onChat(line);
        }

        goban.on("chat", onChat);
        goban.on("chat-remove", onChatRemove);
        goban.on("chat-reset", onChatReset);

        return () => {
            goban.off("chat", onChat);
            goban.off("chat-remove", onChatRemove);
            goban.off("chat-reset", onChatReset);
            chat_lines.current.length = 0;
            chat_log_hash.current = {};
        };
    }, [goban]);

    const channel = props.game_id ? `game-${props.game_id}` : `review-${props.review_id}`;

    React.useEffect(() => {
        const onAnonymousOverrideChange = () => {
            const in_game_mod_channel = inGameModChannel(
                (props.game_id || props.review_id) as number,
            );
            if (in_game_mod_channel) {
                goban_controller.setSelectedChatLog("hidden");
            } else {
                goban_controller.setSelectedChatLog(defaultChatMode);
            }
        };

        data.watch(
            `moderator.join-game-publicly.${channel}`,
            onAnonymousOverrideChange,
            true,
            true,
        );
        return () => {
            data.unwatch(`moderator.join-game-publicly.${channel}`, onAnonymousOverrideChange);
        };
    }, []);

    const onKeyPress = (event: React.KeyboardEvent<HTMLElement>): boolean | void => {
        if (!event.shiftKey && event.key === "Enter") {
            const input = event.target as HTMLTextAreaElement;
            if (input.className === "qc-option") {
                //saveEdit();
                console.warn("Quick chat editing not implemented");
                event.preventDefault();
            } else {
                goban.sendChat(sanitizeMessage(input.value), selected_chat_log);
                input.value = "";
                input.style.height = "auto";
                return false;
            }
        }
    };

    const updateScrollPosition = () => {
        const chat_log = ref_chat_log.current;
        if (!chat_log) {
            return;
        }

        // Because chat-log uses flex-direction: column-reverse to achieve
        // bottom-anchoring, the scroll direction is inverted: scrollTop is 0
        // when at the bottom, and becomes negative as the user scrolls up.
        // Therefore the "is at bottom" check changes from the normal
        //   scrollHeight - scrollTop - 10 < offsetHeight
        // to simply checking whether scrollTop is close to 0.
        const tf = chat_log.scrollTop > -10;

        if (tf !== scrolled_to_bottom.current) {
            scrolled_to_bottom.current = tf;
            chat_log.className = "chat-log " + (tf ? "autoscrolling" : "");
        }
        scrolled_to_bottom.current = chat_log.scrollTop > -10;
    };

    const autoscroll = () => {
        const chat_log = ref_chat_log.current;

        if (chat_log && scrolled_to_bottom.current) {
            chat_log.scrollTop = 0;
            setTimeout(() => {
                if (chat_log) {
                    chat_log.scrollTop = 0;
                }
            }, 100);
        }
    };

    const toggleChatLog = (isModerator: boolean) => {
        const new_chat_log = nextChatMode(selected_chat_log, isModerator);
        goban_controller.setSelectedChatLog(new_chat_log);
        setShowQuickChat(false);
    };

    const togglePlayerList = () => {
        setShowPlayerList(!show_player_list);
    };

    requestAnimationFrame(autoscroll);

    let last_line: ChatLine;
    return (
        <div className="GameChat">
            <div className={"log-player-container" + (show_player_list ? " show-player-list" : "")}>
                <div className="chat-log-container">
                    <div
                        ref={ref_chat_log}
                        className="chat-log autoscrolling"
                        onScroll={updateScrollPosition}
                    >
                        <div className="chat-log-spacer" />
                        <div className="chat-log-inner">
                            {chat_lines.current.map((line: ChatLine) => {
                                const ll = last_line;
                                last_line = line;
                                return (
                                    <GameChatLine
                                        key={line.chat_id}
                                        line={line}
                                        last_line={ll}
                                        game_id={props.game_id}
                                        review_id={props.review_id}
                                    />
                                );
                            })}
                        </div>
                    </div>
                </div>
                {(show_player_list || null) && (
                    <ChatUserList
                        channel={channel}
                        footer={<GameKibitzRooms rooms={kibitz_rooms} />}
                    />
                )}
            </div>
            {(show_quick_chat || null) && (
                <QuickChat
                    goban={goban}
                    selected_chat_log={selected_chat_log}
                    onSend={() => setShowQuickChat(false)}
                />
            )}
            <div className="chat-input-container input-group">
                {((userIsPlayer && data.get("user").email_validated) || null) && (
                    <ChatLogToggleButton
                        selected_chat_log={selected_chat_log}
                        toggleChatLog={toggleChatLog}
                        isUserModerator={false}
                    />
                )}
                {((!userIsPlayer && data.get("user").is_moderator) || null) && (
                    <ChatLogToggleButton
                        selected_chat_log={selected_chat_log}
                        toggleChatLog={toggleChatLog}
                        isUserModerator={true}
                    />
                )}
                <TabCompleteInput
                    className={`chat-input  ${selected_chat_log}`}
                    disabled={user.anonymous || !data.get("user").email_validated}
                    placeholder={
                        user.anonymous
                            ? _("Sign in to chat")
                            : !data.get("user").email_validated
                              ? _("Chat will be enabled once your email address has been validated")
                              : selected_chat_log === "malkovich"
                                ? pgettext(
                                      "Malkovich logs are only visible to the opponent after the game has ended",
                                      "Hidden from opponent during the game",
                                  )
                                : selected_chat_log === "personal"
                                  ? _("Visible only to you")
                                  : selected_chat_log === "moderator"
                                    ? "Message players as a moderator"
                                    : selected_chat_log === "hidden"
                                      ? "Visible only to moderators"
                                      : interpolate(
                                            pgettext(
                                                "This is the placeholder text for the chat input field in games, chat channels, and private messages",
                                                "Message {{who}}",
                                            ),
                                            { who: "..." },
                                        )
                    }
                    onKeyPress={onKeyPress}
                    onFocus={() => setShowQuickChat(false)}
                />
                {/* quick chat toggle */}
                {userIsPlayer &&
                user.email_validated &&
                props.game_id &&
                selected_chat_log === "main" ? (
                    <i
                        className={
                            "qc-toggle fa " + (show_quick_chat ? "fa-caret-down" : "fa-caret-up")
                        }
                        onClick={() => setShowQuickChat(!show_quick_chat)}
                    />
                ) : null}
                {/* ChatUserCount */}
                <ChatUserCount
                    onClick={togglePlayerList}
                    active={show_player_list}
                    channel={channel}
                    has_kibitz={kibitz_rooms.length > 0}
                    kibitz_viewers={kibitz_rooms.reduce(
                        (total, room) => total + (room.viewer_count ?? 0),
                        0,
                    )}
                />
            </div>
        </div>
    );
}

interface QuickChatProperties {
    selected_chat_log: ChatMode;
    goban: GobanRenderer;
    onSend: () => void;
}

export function QuickChat(props: QuickChatProperties): React.ReactElement {
    const [editing, setEditing] = React.useState<boolean>(false);
    const lc_phrases = localStorage.getItem("ogs.qc.messages");
    const phrases = React.useRef<string[]>(
        data.get(
            "quick-chat.phrases",
            (lc_phrases ? JSON.parse(lc_phrases) : null) || [
                _("Hi") + ".",
                _("Have fun") + ".",
                _("Sorry - misclick") + ".",
                _("Good game") + ".",
                _("Thanks for the game") + ".",
            ],
        ),
    );

    const editable_messages = React.useRef<HTMLLIElement[] | null>(null);

    const saveEdit = () => {
        editable_messages.current?.map((li, index) => {
            phrases.current[index] = li.innerText.trim();
        });
        data.set("quick-chat.phrases", phrases.current);
        finishEdit();
    };

    const finishEdit = () => {
        editable_messages.current = null;
        setEditing(false);
    };

    const sendQuickChat = (msg: string) => {
        props.goban.sendChat(msg, props.selected_chat_log);
        props.onSend();
    };

    const onKeyPress = (event: React.KeyboardEvent<HTMLElement>) => {
        if (event.key === "Enter") {
            const input = event.target as HTMLTextAreaElement;
            if (input.className === "qc-option") {
                saveEdit();
                event.preventDefault();
            }
        }
    };

    const lis = phrases.current.map((msg, index) => (
        <li
            className="qc-option"
            key={index}
            contentEditable={editing}
            onKeyPress={onKeyPress}
            ref={
                editing
                    ? (input) => {
                          editable_messages.current = index === 0 ? [] : editable_messages.current;
                          if (input) {
                              editable_messages.current!.push(input);
                          }
                      }
                    : null
            }
        >
            {editing ? (
                msg
            ) : (
                <a
                    onClick={() => {
                        sendQuickChat(msg);
                    }}
                >
                    {msg}
                </a>
            )}
        </li>
    ));

    return (
        <div className="qc-option-list-container">
            {editing ? (
                <span className="qc-edit">
                    <button
                        onClick={() => {
                            saveEdit();
                        }}
                        className="xs edit-button"
                    >
                        <i className={"fa fa-save"} /> {_("Save")}
                    </button>
                    <button onClick={finishEdit} className="xs edit-button">
                        <i className={"fa fa-times-circle"} /> {_("Cancel")}
                    </button>
                </span>
            ) : (
                <span className="qc-edit">
                    <button onClick={() => setEditing(true)} className="xs edit-button">
                        <i className={"fa fa-pencil"} /> {_("Edit")}
                    </button>
                </span>
            )}
            <ul>{lis}</ul>
        </div>
    );
}

export function GameChatLine(props: GameChatLineProperties): React.ReactElement {
    const line = props.line;
    const last_line = props.last_line;
    const ts = line.date ? new Date(line.date * 1000) : null;
    let third_person = "";
    if (typeof line.body === "string" && line.body.substr(0, 4) === "/me ") {
        third_person = line.body.substr(0, 4) === "/me " ? "third-person" : "";
        line.body = line.body.substr(4);
    }
    let show_date: React.ReactElement | null = null;
    let move_number: React.ReactElement | null = null;
    const goban_controller = useGobanController();
    const goban = goban_controller.goban;

    if (!last_line || (line.date && last_line.date)) {
        if (line.date) {
            if (
                !last_line ||
                moment(new Date(line.date * 1000)).format("YYYY-MM-DD") !==
                    moment(new Date(last_line.date * 1000)).format("YYYY-MM-DD")
            ) {
                show_date = (
                    <div className="date">{moment(new Date(line.date * 1000)).format("LL")}</div>
                );
            }
        }
    }

    if (
        !last_line ||
        line.move_number !== last_line.move_number ||
        line.from !== last_line.from ||
        line.moves !== last_line.moves
    ) {
        const jumpToMove = () => {
            goban_controller.stopEstimatingScore();
            const line = props.line;

            // In a demo/review, line.move_number is never set. For lines that
            // link to a specific move, line.from is set, and line.moves is an
            // empty string (which is falsy).
            if ((line.from ?? -1) >= 0 && "moves" in line) {
                goban.engine.followPath(line.from as number, line.moves as string);
                goban.syncReviewMove();
                goban.drawPenMarks(goban.engine.cur_move.pen_marks);
                goban.redraw();
                //last_move_number[type] = line.from;
                //last_moves[type] = line.moves;
            } else if ("move_number" in line) {
                if (!goban.isAnalysisDisabled()) {
                    goban.setMode("analyze");
                }

                goban.engine.followPath(line.move_number as number, "");
                goban.redraw();

                if (goban.isAnalysisDisabled()) {
                    goban.updatePlayerToMoveTitle();
                }

                goban.emit("update");
            }
        };

        // line.move_number is not set in review/demo gobans. The move number
        // is only available in line.from, and line.moves is an empty string if
        // there's no variation.
        move_number = (
            <LineText className="move-number" onClick={jumpToMove}>
                Move{" "}
                {"move_number" in (line as any)
                    ? line.move_number
                    : "moves" in line
                      ? line.from + (line.moves?.length ? " + " + line.moves.length / 2 : "")
                      : ""}
            </LineText>
        );
    }

    let chat_id = props.review_id ? "r." + props.review_id : "g." + props.game_id;
    chat_id += "." + line.channel + "." + line.chat_id;

    return (
        <div className={`chat-line-container`} data-chat-id={chat_id}>
            {move_number}
            {show_date}
            <div
                className={`chat-line ${line.channel} ${third_person} ${chatUserClassName(line.player_id)}`}
            >
                {ts && (
                    <span className="timestamp">
                        [{ts.getHours() + ":" + (ts.getMinutes() < 10 ? "0" : "") + ts.getMinutes()}
                        ]{" "}
                    </span>
                )}
                {(line.player_id || null) && (
                    <Player user={line} flare disableCacheUpdate tabIndex={-1} />
                )}
                <span className="body">
                    {third_person ? " " : ": "}
                    <MarkupChatLine line={line} />
                </span>
            </div>
        </div>
    );
}

function parsePosition(position: string, goban: Goban) {
    if (!goban || !position) {
        return {
            i: -1,
            j: -1,
        };
    }

    let i = "abcdefghjklmnopqrstuvwxyz".indexOf(position[0].toLowerCase());
    let j = ((goban && goban.height) || 19) - parseInt(position.substring(1));
    if (j < 0 || i < 0) {
        i = -1;
        j = -1;
    }
    if (i >= ((goban && goban.width) || 19) || j >= ((goban && goban.height) || 19)) {
        i = -1;
        j = -1;
    }
    return { i: i, j: j };
}

let orig_move: MoveTree | null = null;
let stashed_pen_marks: any = null; //goban.pen_marks;
//let orig_marks: unknown[] | null = null;

const position_split_regex = /((?<=^|\s)\b[a-zA-Z][0-9]{1,2}\b[,.!?]*(?=\s|$))/m;
const position_pattern_regex = /(?<=^|\s)\b([a-zA-Z][0-9]{1,2})\b([,.!?]*)(?=\s|$)/m;

function MarkupChatLine({ line }: { line: ChatLine }): React.ReactElement {
    const body = line.body;
    const goban_controller = useGobanController();
    const goban = goban_controller.goban;

    const highlight_position = (event: React.MouseEvent<HTMLSpanElement>) => {
        const position = event.currentTarget.dataset.position || "";
        const pos = parsePosition(position, goban);
        if (pos.i >= 0) {
            goban.getMarks(pos.i, pos.j).chat_triangle = true;
            goban.drawSquare(pos.i, pos.j);
        }
    };
    function unhighlight_position(event: React.MouseEvent<HTMLSpanElement>) {
        const position = event.currentTarget.dataset.position || "";
        const pos = parsePosition(position, goban);
        if (pos.i >= 0) {
            goban.getMarks(pos.i, pos.j).chat_triangle = false;
            goban.drawSquare(pos.i, pos.j);
        }
    }

    if (typeof body === "string") {
        return (
            <React.Fragment>
                {chat_markup(body, [
                    {
                        split: position_split_regex,
                        pattern: position_pattern_regex,
                        replacement: (m, idx) => {
                            const pos = m[1];
                            if (parsePosition(pos, goban).i < 0) {
                                return <span key={idx}>{m[1]}</span>;
                            }
                            return (
                                <React.Fragment key={idx}>
                                    <span
                                        className={m[2] ? "position tight-right" : "position"}
                                        data-position={m[1]}
                                        onMouseEnter={highlight_position}
                                        onMouseLeave={unhighlight_position}
                                    >
                                        {m[1]}
                                    </span>
                                    {(m[2] || null) && (
                                        <span className="position-trailing">{m[2]}</span>
                                    )}
                                </React.Fragment>
                            );
                        },
                    },
                ])}
            </React.Fragment>
        );
    } else {
        try {
            switch (body.type) {
                case "translated":
                    return <span>{getTranslatedMessageText(body)}</span>;

                case "analysis": {
                    if (!preferences.get("variations-in-chat-enabled")) {
                        return (
                            <span>
                                {_("Variation") +
                                    ": " +
                                    (body.name ? profanity_filter(body.name) : "<error>")}
                            </span>
                        );
                    }

                    const v = parseInt("" + (body.name ? body.name.replace(/^[^0-9]*/, "") : 0));
                    if (v) {
                        goban_controller.last_variation_number = Math.max(
                            v,
                            goban_controller.last_variation_number,
                        );
                    }

                    const onLeave = () => {
                        if (goban_controller.in_pushed_analysis) {
                            goban_controller.setInPushedAnalysis(false);
                            delete goban_controller.onPushAnalysisLeft;
                            goban.engine.cur_move.popStashedMarks();
                            goban.engine.jumpTo(orig_move);
                            if (orig_move) {
                                orig_move.popStashedMarks();
                            }
                            goban.pen_marks = stashed_pen_marks as any;
                            if (goban.pen_marks.length === 0) {
                                goban.disablePen();
                            }
                            goban.redraw();
                        }
                    };

                    const onEnter = () => {
                        goban_controller.setInPushedAnalysis(true);
                        goban_controller.onPushAnalysisLeft = onLeave;

                        const turn =
                            "branch_move" in body
                                ? (body.branch_move ?? -1) - 1
                                : body.from; /* branch_move exists in old games, and was +1 from our current counting */
                        const moves = body.moves;

                        orig_move = goban.engine.cur_move;
                        if (orig_move) {
                            orig_move.stashMarks();
                        }
                        if (moves || moves === "") {
                            goban.engine.followPath(parseInt(turn as any), moves);
                        }

                        if (body.marks) {
                            goban.engine.cur_move.stashMarks();
                            goban.setMarks(body.marks);
                        }

                        stashed_pen_marks = goban.pen_marks;
                        if (body.pen_marks) {
                            goban.pen_marks = ([] as any[]).concat(body.pen_marks);
                        } else {
                            goban.pen_marks = [];
                        }

                        goban.redraw();
                    };

                    const onClick = () => {
                        goban_controller.stopEstimatingScore();
                        onLeave();
                        goban.setMode("analyze");
                        onEnter();
                        goban_controller.setInPushedAnalysis(false);
                        goban.updateTitleAndStonePlacement();
                        goban.syncReviewMove();
                        goban.redraw();
                    };

                    return (
                        <span
                            className="variation"
                            onMouseEnter={onEnter}
                            onMouseLeave={onLeave}
                            onClick={onClick}
                        >
                            {_("Variation") +
                                ": " +
                                (body.name ? profanity_filter(body.name) : "<error>")}
                        </span>
                    );
                }
                case "review":
                    return (
                        <Link to={`/review/${body.review_id}`}>
                            {interpolate(_("Review: ##{{id}}"), { id: body.review_id })}
                        </Link>
                    );
                default:
                    return <span>[error loading chat line]</span>;
            }
        } catch (e) {
            console.log(e);
            return <span>[error loading chat line]</span>;
        }
    }
}

// Returns next chat mode if user clicks on chat-input-chat-log-toggle button.
function nextChatMode(current: ChatMode, isModerator: boolean): ChatMode {
    if (!isModerator) {
        switch (current) {
            case "main":
                return "malkovich";
            case "malkovich":
                return "personal";
            default:
                return "main";
        }
    }
    switch (current) {
        case "main":
            return "moderator";
        case "hidden":
            return "main";
        default:
            return "hidden";
    }
}

// Returns text that appears in chat-input-chat-log-toggle button.
function chatModeTranslation(chatMode: ChatMode, isModerator: boolean): string {
    if (!isModerator) {
        switch (chatMode) {
            case "malkovich":
                return _("Malkovich");
            case "hidden":
                return _("Hidden");
            case "personal":
                return _("Personal");
            default:
                return _("Chat");
        }
    }
    switch (chatMode) {
        case "moderator":
            return _("Moderator");
        case "hidden":
            return _("Hidden");
        default:
            return _("Chat");
    }
}

interface ChatLogToggleButtonProperties {
    selected_chat_log: ChatMode;
    toggleChatLog: (isModerator: boolean) => void;
    isUserModerator: boolean; // NOTE Should be false if moderator is playing
}

function ChatLogToggleButton(props: ChatLogToggleButtonProperties): React.ReactElement {
    const { selected_chat_log, toggleChatLog, isUserModerator } = props;
    return (
        <button
            className={`chat-input-chat-log-toggle sm ${selected_chat_log}`}
            onClick={() => toggleChatLog(isUserModerator)}
        >
            {chatModeTranslation(selected_chat_log, isUserModerator)}{" "}
            <i
                className={"fa " + (selected_chat_log === "main" ? "fa-caret-down" : "fa-caret-up")}
            />
        </button>
    );
}

function getTranslatedMessageText(msg: protocol.GameChatTranslatedMessage): string {
    if (current_language in msg) {
        return msg[current_language];
    }

    if ("en" in msg) {
        return msg.en;
    }

    for (const key in msg as any) {
        if (key !== "type") {
            return `${msg[key]}`;
        }
    }

    return "<error: translated chat body is missing>";
}

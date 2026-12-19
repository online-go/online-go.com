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
import * as data from "@/lib/data";
import * as ReactDOM from "react-dom/client";
import * as player_cache from "@/lib/player_cache";
import { Card } from "@/components/material";
import { _, interpolate, pgettext } from "@/lib/translate";
import { checklistSatisfied, type ChecklistItemId } from "@/lib/report_checklist";
import { getChecklist } from "@/lib/report_checklist_items";
import { useReportChecklist } from "@/lib/useReportChecklist";
import { useReportedGame } from "@/lib/useReportedGame";
import { isSandbaggingReportType, sandbaggingReportType } from "@/lib/sandbagging_report_type";
import { ReportChecklist } from "./ReportChecklist";
import { ReportChecklistBlocker } from "./ReportChecklistBlocker";
import { StallingKindSelector } from "./StallingKindSelector";
import { composeStallingNote, type StallingKind } from "@/lib/stalling_kinds";
import { PlayerIcon } from "@/components/PlayerIcon";
import { post } from "@/lib/requests";
import { alert } from "@/lib/swal_config";
import { player_is_ignored, setIgnore } from "@/components/BlockPlayer";
import { useUser } from "@/lib/hooks";
import { get } from "@/lib/requests";
import { toast } from "@/lib/toast";
import { getPrintableError } from "@/lib/misc";
import "./Report.css";

export type ReportType =
    | "all" // not a type, just useful for the enumeration
    // These need to match those defined in the IncidentReport model on the back end
    | "stalling"
    | "inappropriate_content"
    | "score_cheating"
    | "harassment"
    | "ai_use"
    | "assess_ai_play"
    | "sandbagging" // legacy: nothing files this any more, kept for old reports
    | "sandbagging_assessment" // sandbagging where the accused did not lose the reported game; for moderators
    | "thrown_game" // sandbagging where the accused lost the reported game; for CMs
    | "escaping"
    | "appeal"
    | "other"
    | "warning" // for moderators only
    | "troll" // system generated, for moderators only
    | "malicious_report"
    | "endless_puzzle";

export interface ReportDescription {
    type: ReportType;
    title: string;
    description: string;
    moderator_only?: boolean;
    cm_only?: boolean; // visible only to CMs (any non-zero moderator_powers)
    not_reportable?: boolean;
}

export interface ReportedConversation {
    username: string;
    content: Array<string>;
}

export interface EndlessPuzzleReportMove {
    x: number;
    y: number;
    color: "black" | "white";
}

export interface EndlessPuzzleReportContext {
    attempt_id: number;
    revision: number;
    transform: {
        transpose: boolean;
        flip_x: boolean;
        flip_y: boolean;
        swap_colors: boolean;
    };
    viewed_moves?: EndlessPuzzleReportMove[];
}

function puzzleAttachment(context?: EndlessPuzzleReportContext): string {
    if (!context) {
        return pgettext(
            "Report an endless puzzle",
            "This report includes only the puzzle code and your note. You can describe the position below.",
        );
    }
    if (!context.viewed_moves) {
        return pgettext(
            "Report an endless puzzle",
            "This report includes the puzzle version and board orientation. No moves are attached. You can describe the line below.",
        );
    }
    return context.viewed_moves.length === 0
        ? pgettext("Report an endless puzzle", "This report includes the starting position.")
        : pgettext(
              "Report an endless puzzle",
              "This report includes the moves shown when you opened it.",
          );
}

interface ReportProperties {
    report_id?: number;
    reported_user_id?: number;
    reported_game_id?: number;
    reported_review_id?: number;
    /** The puzzle code that opens the reported endless puzzle. */
    reported_endless_puzzle_code?: string;
    endless_puzzle_context?: EndlessPuzzleReportContext;
    report_type?: ReportType;
    reported_conversation?: ReportedConversation;
    onClose?: () => void;
}

export const report_categories: ReportDescription[] = [
    {
        type: "escaping",
        title: pgettext("Report user for escaping from the game", "Stopped Playing"),
        description: pgettext(
            "Report user for not finishing the game properly",
            "User left the game or stopped playing without concluding it properly.",
        ),
    },
    {
        type: "score_cheating",
        title: pgettext("Report user for score cheating", "Score Cheating"),
        description: pgettext(
            "Report user for score cheating",
            "User is attempting to cheat in the stone removal phase, or the game has been mis-scored.",
        ),
    },
    {
        type: "stalling",
        title: pgettext("Report user for stalling in a game", "Playing Stalling Moves"),
        description: pgettext(
            "Report user for stalling in a game",
            "User is playing time wasting moves, or passing and resuming needlessly, delaying completion of the game.",
        ),
    },
    {
        type: "thrown_game",
        title: pgettext("Report user for throwing a game", "Thrown Game"),
        description: pgettext(
            "Report user for throwing a game",
            "User intentionally lost the game.  Users who do this repeatedly are suspended.",
        ),
    },
    {
        type: "malicious_report",
        title: pgettext(
            "A report type CMs file against users whose own reports look malicious",
            "Malicious Report",
        ),
        description: pgettext(
            "Description of the malicious-report type",
            "The accused player filed a report deemed to be malicious. File this from the source report's detail view.",
        ),
        cm_only: true,
    },
    {
        // Offered as "Sandbagging": the type name is the moderators' word for it.
        type: "sandbagging_assessment",
        title: pgettext("Report user for sandbagging", "Sandbagging"),
        description: pgettext(
            "Report user for sandbagging",
            "User is playing far below their real strength, or deliberately losing games to lower their rank.",
        ),
    },
    {
        type: "inappropriate_content",
        title: pgettext("Report user for inappropriate content", "Inappropriate Content"),
        description: pgettext(
            "Report user for inappropriate content",
            "User is posting inappropriate content.",
        ),
    },
    {
        type: "harassment",
        title: pgettext("Report user for harassment", "Harassment"),
        description: pgettext("Report user for harassment", "User is harassing other users."),
    },
    {
        type: "ai_use",
        title: pgettext("Report user for AI use", "AI Use"),
        description: pgettext(
            "Report user for AI use",
            "Use this if you are quite certain that AI is being used.  Please don't report unless you have convincing evidence.  Please make sure you provide the evidence in the report.",
        ),
    },
    {
        type: "assess_ai_play",
        title: pgettext("Assess AI play", "Assess AI play"),
        description: pgettext("Assess AI play", "Assess AI play"),
        not_reportable: true, // Reports of this type result from the AI detector process, not from a player
    },
    {
        type: "endless_puzzle",
        title: pgettext("Report an endless puzzle", "Broken Puzzle"),
        description: pgettext(
            "Report an endless puzzle",
            "The puzzle is wrong, unclear or does not have a single correct answer. Please describe the problem in the text box below.",
        ),
    },
    {
        type: "other",
        title: pgettext("User is reporting something else", "Other"),
        description: pgettext(
            "User is reporting something else",
            "Please describe in detail the issue in the text box below.",
        ),
    },
    {
        type: "warning",
        title: pgettext("An option for moderators only, to warn players", "Warn"),
        description: pgettext(
            "An option for moderators only, to warn players",
            "Type the warning text below",
        ),
        moderator_only: true,
    },
    {
        type: "troll",
        title: pgettext(
            "An option for moderators only, alert moderators to troll accounts",
            "Troll",
        ),
        description: pgettext(
            "Moderators can record information about suspect accounts",
            "Put any information below",
        ),
        moderator_only: true,
    },
];

export function Report(props: ReportProperties): React.ReactElement {
    const {
        reported_user_id,
        onClose,
        reported_conversation,
        reported_game_id,
        reported_review_id,
        reported_endless_puzzle_code,
        endless_puzzle_context,
    } = props;
    const attachmentId = React.useId();

    const [username, set_username] = React.useState<string>(
        player_cache.lookup(reported_user_id)?.username || "",
    );
    const [report_type, set_report_type] = React.useState(props.report_type || "");
    const [game_id, _set_game_id] = React.useState(reported_game_id);
    const [review_id, _set_review_id] = React.useState(reported_review_id);
    const [note, set_note] = React.useState("");
    const [stalling_kind, set_stalling_kind] = React.useState<StallingKind | "">("");
    const [submitting, set_submitting] = React.useState(false);
    const [source_report_type, set_source_report_type] = React.useState<string | null>(null);
    // Source-report URL snapshot for malicious_report's back-link, set in the
    // mount effect below from the report-detail path at dialog-open time so SPA
    // navigation between opening the dialog and submitting can't change which
    // report the malicious_report is filed against.
    const source_report_url_ref = React.useRef<string | null>(null);

    const user = useUser();

    const { fetchGamedata, reported_game } = useReportedGame(game_id);

    const has_moderator_powers = (user.moderator_powers ?? 0) > 0;
    // A sandbagging complaint is filed as Thrown Game when the accused lost the
    // finished game and as Sandbagging in every other case. Neither is offered until
    // the game data has arrived, so a choice cannot be swapped under the reporter.
    const sandbagging_type =
        reported_game.state === "pending"
            ? undefined
            : sandbaggingReportType(
                  reported_game.state === "ready" ? reported_game.gamedata : undefined,
                  reported_user_id,
              );
    const available_categories = report_categories
        .filter((x) => !x.not_reportable)
        .filter((x) => user.is_moderator || !x.moderator_only)
        .filter((x) => has_moderator_powers || !x.cm_only)
        // malicious_report is offered only while viewing a score-cheating report
        .filter((x) => x.type !== "malicious_report" || source_report_type === "score_cheating")
        // endless_puzzle is offered only when a puzzle is being reported, and a puzzle
        // with no player is reported only as a puzzle
        .filter((x) =>
            reported_endless_puzzle_code === undefined
                ? x.type !== "endless_puzzle"
                : x.type === "endless_puzzle" || !!reported_user_id,
        )
        .filter((x) => !isSandbaggingReportType(x.type) || x.type === sandbagging_type);

    // A type the dialog does not offer counts as no selection, whether a caller
    // preset it or the game data has not arrived yet: it has no option in the
    // dropdown, and nothing may be filed under it. Once the game data is in, the
    // stale value is cleared so the dropdown and the state agree.
    const category = available_categories.find((x) => x.type === report_type);

    React.useEffect(() => {
        if (report_type && !category && reported_game.state !== "pending") {
            set_report_type("");
        }
    }, [report_type, category, reported_game.state]);

    const [attestations, set_attestations] = React.useState<Record<ChecklistItemId, boolean>>({});

    // Memoised because useReportChecklist restarts its async evaluation whenever the
    // items array identity changes. A fresh array each render would loop forever.
    const checklist_items = React.useMemo(() => getChecklist(report_type), [report_type]);

    const checklist = useReportChecklist({
        items: checklist_items,
        game_id,
        review_id,
        reported_user_id,
        note,
        stalling_kind: stalling_kind || undefined,
        attestations,
        fetchGamedata,
    });

    const blocker = checklist.find((r) => r.state === "blocked");

    // Attestations and the stall-kind selection belong to the report type, so a
    // type change clears them.
    React.useEffect(() => {
        set_attestations({});
        set_stalling_kind("");
    }, [report_type]);

    function toggleAttestation(id: ChecklistItemId) {
        set_attestations((prev) => ({ ...prev, [id]: !prev[id] }));
    }

    React.useEffect(() => {
        const fetching_user_id = reported_user_id;
        if (!fetching_user_id) {
            return;
        }

        player_cache
            .fetch(fetching_user_id, ["username"])
            .then((player) => {
                if (fetching_user_id === reported_user_id && player.username) {
                    set_username(player.username);
                }
            })
            .catch(() => 0);
    }, [reported_user_id]);

    // When the Report dialog is opened on a report-detail page, fetch that
    // source report's type once. It gates whether the malicious_report option
    // is offered (score-cheating only) and provides the malicious_report
    // back-link URL.
    React.useEffect(() => {
        const match = window.location.pathname.match(/^\/reports-center\/all\/(\d+)/);
        if (!match) {
            set_source_report_type(null);
            source_report_url_ref.current = null;
            return;
        }
        const source_id = match[1];
        source_report_url_ref.current = `/reports-center/all/${source_id}`;
        get(`moderation/incident/${source_id}`)
            .then((report: { report_type?: string }) =>
                set_source_report_type(report?.report_type ?? null),
            )
            .catch(() => set_source_report_type(null));
    }, []);

    function close() {
        if (onClose) {
            onClose();
        }
    }

    function canSubmit() {
        // The category guard must come first: checklistSatisfied is vacuously true for
        // the empty list, so without it an unselected report type would enable the button.
        if (!category) {
            return false;
        }

        if (submitting) {
            return false;
        }

        if (!reported_user_id && category.type !== "endless_puzzle") {
            return false;
        }

        return checklistSatisfied(checklist);
    }

    function createReport() {
        if (!canSubmit()) {
            return;
        }

        set_submitting(true);

        // These report types block the reported user as a side effect. The
        // reporter is told about the block only when this report applied it.
        let newly_blocked = false;
        if (
            (report_type === "inappropriate_content" || report_type === "harassment") &&
            reported_user_id
        ) {
            newly_blocked = !player_is_ignored(reported_user_id);
            setIgnore(reported_user_id, true);
        }

        const payload: { [k: string]: unknown } = {
            note:
                report_type === "stalling" && stalling_kind
                    ? composeStallingNote(stalling_kind, note)
                    : note,
            report_type,
            reported_conversation,
            reported_user_id: reported_user_id,
            reported_game_id: game_id,
            reported_review_id: review_id,
            reported_endless_puzzle_code,
        };
        if (report_type === "endless_puzzle" && endless_puzzle_context) {
            payload.endless_puzzle_context = endless_puzzle_context;
        }
        if (report_type === "malicious_report" && source_report_url_ref.current) {
            payload.url = source_report_url_ref.current;
        }
        post("moderation/incident", payload)
            .then(() => {
                set_submitting(false);
                onClose?.();
                void alert.fire({ text: _("Thanks for the report!") }).then(() => {
                    if (newly_blocked) {
                        toast(
                            <div>
                                {interpolate(
                                    _(
                                        "We've blocked {{username}} for you. You can undo this from their player card.",
                                    ),
                                    { username: username || _("the reported user") },
                                )}
                            </div>,
                            10000,
                        );
                    }
                });
            })
            .catch((err) => {
                set_submitting(false);
                if (report_type !== "endless_puzzle") {
                    onClose?.();
                }
                const server_error = getPrintableError(err);
                const message = server_error
                    ? `${_("There was an error submitting your report")}: ${server_error}`
                    : _("There was an error submitting your report");
                void alert.fire({ text: message });
            });
    }

    function canWarn() {
        if (note.length < 20) {
            return false;
        }
        return true;
    }

    function sendWarning() {
        if (!canWarn()) {
            return;
        }

        set_submitting(true);

        post("moderation/warn", { user_id: reported_user_id, text: note })
            .then(() => {
                set_submitting(false);
                onClose?.();
                void alert.fire("Warning sent");
            })
            .catch((err) => {
                set_submitting(false);
                onClose?.();
                const server_error = getPrintableError(err);
                const message = server_error
                    ? `${_("There was an error submitting the warning!")}: ${server_error}`
                    : _("There was an error submitting the warning!");
                void alert.fire({ text: message });
            });
    }

    return (
        <Card className="Report">
            <h2>{_("Request Moderator Assistance")}</h2>
            <div className="reported-details">
                <h3>
                    {(reported_user_id || null) && (
                        <>
                            <PlayerIcon id={reported_user_id} size={64} />
                            {_("Player")}: {username}
                        </>
                    )}
                    {(reported_endless_puzzle_code || null) && (
                        <div>
                            {pgettext("Label of the reported endless puzzle", "Puzzle")}:{" "}
                            {reported_endless_puzzle_code}
                        </div>
                    )}
                    {(game_id || null) && (
                        <div>
                            {_("Game")}: {game_id}
                        </div>
                    )}
                    {(review_id || null) && (
                        <div>
                            {_("Review")}: {review_id}
                        </div>
                    )}
                </h3>
            </div>
            <div></div>
            <div className="type-picker">
                <select
                    value={report_type}
                    onChange={(ev) => set_report_type(ev.target.value)}
                    className={report_type === "" ? "required" : ""}
                >
                    <option value="">
                        {pgettext(
                            "User is reporting a problematic player or game",
                            "What are you reporting?",
                        )}
                    </option>
                    {available_categories.map((r) => (
                        <option key={r.type} value={r.type}>
                            {r.title}
                        </option>
                    ))}
                </select>
                <div className="report-category-description">
                    {category?.description}
                    {category?.type === "endless_puzzle" && (
                        <div id={attachmentId}>{puzzleAttachment(endless_puzzle_context)}</div>
                    )}
                </div>
            </div>
            {blocker ? (
                <ReportChecklistBlocker result={blocker} />
            ) : category ? (
                <div className="details">
                    {category.type === "stalling" && (
                        <StallingKindSelector value={stalling_kind} onChange={set_stalling_kind} />
                    )}
                    <textarea
                        className="notes"
                        aria-describedby={
                            category.type === "endless_puzzle" ? attachmentId : undefined
                        }
                        value={note}
                        onChange={(ev) => set_note(ev.target.value)}
                        placeholder={
                            category.type !== "stalling"
                                ? _(
                                      "Please provide any relevant details about the problem you are reporting.",
                                  )
                                : stalling_kind === "other"
                                  ? pgettext(
                                        "Placeholder of the explanation field when 'something else' is selected in the stalling report form",
                                        "Please explain how the other player stalled.",
                                    )
                                  : pgettext(
                                        "Placeholder of the optional free-text field in the stalling report form",
                                        "Is there any other information you would like us to know? (optional)",
                                    )
                        }
                    />
                    <ReportChecklist results={checklist} onToggle={toggleAttestation} />
                </div>
            ) : null}
            {(reported_conversation || null) && (
                <div className="reported-conversation">
                    {reported_conversation?.content.map((line, idx) => (
                        <div key={idx}>{line}</div>
                    ))}
                </div>
            )}
            <div className="buttons">
                <button className="default" onClick={close}>
                    {_("Close")}
                </button>
                {category && category.type === "warning" ? (
                    <button className="primary" onClick={sendWarning} disabled={!canWarn()}>
                        {_("Warn User")}
                    </button>
                ) : (
                    <button className="primary" onClick={createReport} disabled={!canSubmit()}>
                        {category?.type === "endless_puzzle"
                            ? pgettext("Button to report an endless puzzle", "Report Puzzle")
                            : _("Report User")}
                    </button>
                )}
            </div>
        </Card>
    );
}

export function openReport(report: ReportProperties): void {
    const user = data.get("user");
    const container = document.createElement("DIV");
    const game_id = parseInt(
        document.location.pathname.match(/game\/(view\/)?([0-9]+)/)?.[2] || "0",
    );
    const review_id = parseInt(
        document.location.pathname.match(/(review|demo\/view)\/([0-9]+)/)?.[2] || "0",
    );

    if (game_id && !("reported_game_id" in report)) {
        report["reported_game_id"] = game_id;
    }
    if (review_id && !("reported_review_id" in report)) {
        report["reported_review_id"] = review_id;
    }

    // Don't open the report creation dialog if they have already reported this game.
    // Instead, open the incident report list to show them their current report, which they can edit.
    // (arguably we might let them report the "other" player as well as the already reported one,
    //  but that's a bit more complicated and not worth the effort for now.)
    const already_reported = data.get("reported-games", []) as number[];

    if (report.reported_game_id && already_reported.includes(report.reported_game_id)) {
        if (!user.is_moderator && !user.moderator_powers) {
            toast(<div>{_("You have already reported this game.")}</div>);
            data.set("ui-state.show_incident_list", true);
            return;
        } else {
            toast(<div>{_("Note: You have already reported this game!")}</div>);
        }
    }

    function onClose() {
        //ReactDOM.unmountComponentAtNode(container);
        root.unmount();
        document.body.removeChild(container);
        if (report.onClose) {
            report.onClose();
        }
    }

    container.className = "Report-container-container";
    document.body.append(container);
    const root = ReactDOM.createRoot(container);

    root.render(
        <React.StrictMode>
            <div
                className="Report-container"
                onClick={(ev) => {
                    if ((ev.target as HTMLElement).className === "Report-container") {
                        onClose();
                    }
                }}
            >
                <Report {...report} onClose={onClose} />
            </div>
        </React.StrictMode>,
    );
}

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
import * as DynamicHelp from "react-dynamic-help";
import { Collapsible } from "@/components/Collapsible/Collapsible";
import { format_message } from "@/components/Errcode";
import * as data from "@/lib/data";
import { useUser } from "@/lib/hooks";
import type { MessageId } from "@/lib/messages";
import { errorAlerter, ignore } from "@/lib/misc";
import { _, interpolate, moment, pgettext } from "@/lib/translate";
import { fetchReviewFeedbackStatus, markReviewSeen, sendFeedback } from "@/views/PeerReview/api";
import { RatingGuidelines } from "@/views/PeerReview/RatingGuidelines";
import { StarRating } from "@/views/PeerReview/StarRating";
import type { ReviewFeedbackStatus } from "@/views/PeerReview/types";
import "./PeerReviewFeedbackPanel.css";

/** Whether the requester has sent their feedback. */
function feedbackSent(status: ReviewFeedbackStatus): boolean {
    const fb = status.feedback;
    return fb !== null && fb.sent && !fb.none_provided;
}

/** Whether the window closed with nothing sent: the deadline has passed, or the cron has lodged "none provided". */
function windowClosed(status: ReviewFeedbackStatus): boolean {
    const fb = status.feedback;
    if (fb !== null) {
        return fb.none_provided;
    }
    return (
        status.feedback_due_at !== null && new Date(status.feedback_due_at).getTime() <= Date.now()
    );
}

/** Errors that mean the server's state moved on; the panel refetches and shows it. */
const STALE_ERRCODES = new Set(["peer_review_feedback_sent", "peer_review_feedback_closed"]);

function errcodeOf(err: unknown): string | undefined {
    const json = (err as { responseJSON?: { errcode?: string } } | null)?.responseJSON;
    return json?.errcode;
}

function draftKey(requestId: number): `peer-review-feedback-draft.${number}` {
    return `peer-review-feedback-draft.${requestId}`;
}

interface PeerReviewFeedbackPanelProps {
    reviewId: number;
}

/** On a peer review: the requester rates it here and sends once; the reviewer reads the rating here. Nothing for anyone else. */
export function PeerReviewFeedbackPanel({
    reviewId,
}: PeerReviewFeedbackPanelProps): React.ReactElement | null {
    const [status, setStatus] = React.useState<ReviewFeedbackStatus | null>(null);
    const [score, setScore] = React.useState<number | null>(null);
    const [text, setText] = React.useState("");
    const [busy, setBusy] = React.useState(false);
    const touched = React.useRef(false);
    const anonymous = useUser().anonymous;
    const { registerTargetItem, triggerFlow } = React.useContext(DynamicHelp.Api);
    const { ref: panelRef } = registerTargetItem("peer-review-feedback-panel");
    const introShown = React.useRef(false);

    const apply = React.useCallback((s: ReviewFeedbackStatus) => {
        setStatus(s);
        if (s.role !== "requester") {
            return;
        }
        if (feedbackSent(s) || windowClosed(s)) {
            data.remove(draftKey(s.request_id));
        }
        if (s.feedback) {
            setScore(s.feedback.score);
            setText(s.feedback.text);
        } else if (!windowClosed(s)) {
            const draft = data.get(draftKey(s.request_id));
            if (draft) {
                setScore(draft.score);
                setText(draft.text);
            }
        }
    }, []);

    React.useEffect(() => {
        if (anonymous) {
            return;
        }
        let cancelled = false;
        fetchReviewFeedbackStatus(reviewId)
            .then((s) => {
                if (cancelled) {
                    return;
                }
                if (s.state !== "submitted") {
                    setStatus(null);
                    return;
                }
                if (s.role === "requester" && s.review_seen_at === null && !touched.current) {
                    touched.current = true;
                    markReviewSeen(s.request_id).then(apply).catch(ignore);
                }
                apply(s);
            })
            .catch(ignore);
        return () => {
            cancelled = true;
        };
    }, [reviewId, apply, anonymous]);

    React.useEffect(() => {
        if (
            status?.role === "requester" &&
            status.state === "submitted" &&
            !feedbackSent(status) &&
            !windowClosed(status) &&
            !introShown.current
        ) {
            introShown.current = true;
            triggerFlow("peer-review-feedback-intro");
        }
    }, [status, triggerFlow]);

    if (anonymous || !status || status.state !== "submitted") {
        return null;
    }

    if (status.role === "reviewer") {
        const fb = status.feedback;
        return (
            <div className="PeerReviewFeedbackPanel reviewer">
                <h4>
                    {pgettext(
                        "Heading over the requester's rating of a peer review",
                        "Requester feedback",
                    )}
                </h4>
                {!fb ? (
                    <p>{_("Awaiting feedback")}</p>
                ) : fb.none_provided ? (
                    <p>{_("No feedback given")}</p>
                ) : (
                    <>
                        <StarRating value={fb.score} readOnly />
                        {fb.text && <p className="text">{fb.text}</p>}
                    </>
                )}
            </div>
        );
    }

    const fb = status.feedback;
    const guidelines = (className?: string) => (
        <Collapsible
            className={className}
            summary={pgettext(
                "Toggle for the peer review rating guidelines",
                "Expand here to see the rating guidelines",
            )}
        >
            <RatingGuidelines />
        </Collapsible>
    );

    if (fb && feedbackSent(status)) {
        return (
            <div className="PeerReviewFeedbackPanel requester" ref={panelRef}>
                <h4>
                    {pgettext(
                        "Heading over a requester's own sent rating of a peer review",
                        "Your feedback",
                    )}
                </h4>
                <StarRating value={fb.score} readOnly />
                {guidelines("muted")}
                {fb.text && <p className="text">{fb.text}</p>}
                <p className="state">{_("Sent to reviewer")}</p>
            </div>
        );
    }

    const closed = windowClosed(status);
    const updateDraft = (nextScore: number | null, nextText: string) => {
        setScore(nextScore);
        setText(nextText);
        data.set(draftKey(status.request_id), { score: nextScore, text: nextText });
    };
    const send = () => {
        if (busy || score === null) {
            return;
        }
        setBusy(true);
        sendFeedback(status.request_id, score, text)
            .then(apply)
            .catch((err: unknown) => {
                errorAlerter(err);
                const code = errcodeOf(err);
                if (code && STALE_ERRCODES.has(code)) {
                    fetchReviewFeedbackStatus(reviewId).then(apply).catch(ignore);
                }
            })
            .finally(() => setBusy(false));
    };
    return (
        <div className="PeerReviewFeedbackPanel requester" ref={panelRef}>
            <h4>
                {pgettext(
                    "Heading over the form where a requester rates a peer review",
                    "Rate this review",
                )}
            </h4>
            {!closed && guidelines()}
            <StarRating
                value={closed ? null : score}
                onChange={closed ? undefined : (n) => updateDraft(n, text)}
                readOnly={closed}
            />
            {closed ? (
                <p className="state">{_("The feedback window has closed")}</p>
            ) : (
                <>
                    <textarea
                        value={text}
                        maxLength={status.max_chars}
                        onChange={(e) => updateDraft(score, e.target.value)}
                        placeholder={_(
                            "Feedback or questions for the reviewer (only they will see this)",
                        )}
                    />
                    <div className="row">
                        <span className="count">
                            {interpolate(_("{{used}} / {{max}}"), {
                                used: text.length,
                                max: status.max_chars,
                            })}
                        </span>
                        {status.feedback_due_at && (
                            <span className="due">
                                {interpolate(_("Feedback closes {{when}}"), {
                                    when: moment(status.feedback_due_at).fromNow(),
                                })}
                            </span>
                        )}
                        <button
                            className="primary"
                            disabled={busy || score === null}
                            onClick={send}
                        >
                            {pgettext(
                                "Send a peer review rating to the reviewer",
                                "Send to reviewer",
                            )}
                        </button>
                    </div>
                    <p className="note">{_("You cannot change your feedback after sending.")}</p>
                </>
            )}
            {status.feedback_due_at === null && (
                <p className="state">
                    {format_message({ message_id: "peer_review_feedback_not_open" as MessageId })}
                </p>
            )}
        </div>
    );
}

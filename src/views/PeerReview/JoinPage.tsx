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
import { Collapsible } from "@/components/Collapsible/Collapsible";
import { useUser } from "@/lib/hooks";
import { errorAlerter, ignore } from "@/lib/misc";
import { browserHistory } from "@/lib/ogsHistory";
import { alert } from "@/lib/swal_config";
import { _, interpolate, llm_pgettext, npgettext, pgettext } from "@/lib/translate";
import { AvailabilityNotice } from "./AvailabilityNotice";
import { fetchMyProfile, joinPool, patchProfile } from "./api";
import { HonorificTable } from "./HonorificTable";
import { PeerReviewIntro } from "./PeerReviewIntro";
import { RankTable } from "./RankTable";
import { RatingGuidelines } from "./RatingGuidelines";
import { usePeerReviewRules } from "./usePeerReviewRules";
import type { PeerReviewerProfile } from "./types";
import "./JoinPage.css";

/** The peer review guide and the agree-and-join button; profile controls once joined. */
export function JoinPage(): React.ReactElement {
    const user = useUser();
    const [profile, setProfile] = React.useState<PeerReviewerProfile | null>(null);
    const [loaded, setLoaded] = React.useState(false);
    const { rules } = usePeerReviewRules();

    React.useEffect(() => {
        window.document.title = _("Become a peer reviewer");
        if (user.anonymous) {
            setLoaded(true);
            return;
        }
        let cancelled = false;
        fetchMyProfile()
            .then((p) => {
                if (!cancelled) {
                    setProfile(p);
                }
            })
            .catch(() => {
                // 404 means the player has not joined yet.
            })
            .finally(() => {
                if (!cancelled) {
                    setLoaded(true);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [user.id, user.anonymous]);

    const join = () => {
        joinPool()
            .then((p) => {
                setProfile(p);
                browserHistory.push("/peer-review/mine");
            })
            .catch(errorAlerter);
    };
    const leave = () => {
        alert
            .fire({ text: _("Leave the peer reviewer pool?"), showCancelButton: true })
            .then(({ value: accept }) => {
                if (accept) {
                    patchProfile({ active: false }).then(setProfile).catch(errorAlerter);
                }
            })
            .catch(ignore);
    };

    const joinControls = user.anonymous ? (
        <p>{_("Sign in to join the reviewer pool.")}</p>
    ) : !loaded ? null : profile && profile.active ? (
        <div className="joined">
            <p>{_("You are a peer reviewer.")}</p>
            <button className="primary" onClick={() => browserHistory.push("/peer-review/mine")}>
                {pgettext("Button to open the reviewer's own queue", "Open my queue")}
            </button>
            <button className="reject" onClick={leave}>
                {pgettext("Button to leave the peer reviewer pool", "Leave the pool")}
            </button>
        </div>
    ) : profile ? (
        <button className="primary" onClick={join}>
            {pgettext("Button to rejoin the peer reviewer pool", "Rejoin the pool")}
        </button>
    ) : (
        <button className="primary" onClick={join}>
            {pgettext(
                "Button that accepts the guidelines and joins the pool",
                "I agree, join the pool",
            )}
        </button>
    );

    const guide = "Peer review guide, a DO or DON'T for volunteer reviewers";
    // The copy's numbers stand in until the live values arrive.
    const claimHours = rules ? rules.claim_hours : 48;
    const graceHours = rules ? rules.grace_hours : 24;
    const couldNotLoad = pgettext(
        "Shown in place of a peer review table when the server values could not be loaded",
        "The current values could not be loaded.",
    );

    return (
        <div className="JoinPage container">
            <h2>{_("Become a peer reviewer")}</h2>
            <AvailabilityNotice />
            <PeerReviewIntro />
            <h3>
                {pgettext(
                    "Heading on the become a peer reviewer page",
                    "Becoming a Peer Reviewer is easy:",
                )}
            </h3>
            <ol>
                <li>
                    {pgettext(
                        "Step in becoming a peer reviewer",
                        "Read through the Peer Review Guide below",
                    )}
                </li>
                <li>
                    {pgettext(
                        "Step in becoming a peer reviewer",
                        "Click the Join button at the bottom",
                    )}
                </li>
            </ol>

            <h3>{pgettext("Heading on the become a peer reviewer page", "Peer review guide")}</h3>
            <h4>{pgettext("Section heading in the peer review guide", "1. Rank differential")}</h4>
            <p>
                {llm_pgettext(
                    "Peer review guide paragraph",
                    "OGS Peer Reviews are organized so that there is a practical rank differential between Reviewer and Requester. In our model that means a smaller difference for high ranked players, and a larger one for lower ranks. Please take a look at the chart below.",
                )}
            </p>
            <Collapsible
                summary={pgettext(
                    "Toggle for the peer review rank table",
                    "Expand to see the rank table",
                )}
            >
                {rules ? <RankTable rules={rules} /> : <p>{couldNotLoad}</p>}
            </Collapsible>

            <h4>{pgettext("Section heading in the peer review guide", "2. Peer review guide")}</h4>
            <p>
                {llm_pgettext(
                    "Peer review guide paragraph",
                    "We recognize that each Reviewer will bring their own voice and experience to the process. However, we also want to encourage Reviewers to follow a few suggestions so that Requesters can expect a consistent experience, and foster an atmosphere where everyone treats each other with respect. As such, we present this Guide as a list of DOs and DON'Ts.",
                )}
            </p>
            <Collapsible
                summary={pgettext(
                    "Toggle for the peer review DOs and DON'Ts",
                    "Expand here to see the DOs and DON'Ts",
                )}
            >
                <h5>{pgettext("Heading over the things a peer reviewer should do", "DO")}</h5>
                <p>
                    {llm_pgettext(
                        guide,
                        "Please include alternate variations with commentary for each review. Take the time to explain WHY each variation works better within the flow of that game.",
                    )}
                </p>
                <p>
                    {interpolate(
                        npgettext(
                            "Peer review guide, a DO for volunteer reviewers; {{hours}} is a number of hours",
                            "Please complete each review within {{hours}} hour.",
                            "Please complete each review within {{hours}} hours.",
                            claimHours,
                        ),
                        { hours: claimHours },
                    )}{" "}
                    {pgettext(
                        "Peer review guide, a DO for volunteer reviewers",
                        "The site will show you a clock on your My queue tab.",
                    )}{" "}
                    {interpolate(
                        npgettext(
                            "Peer review guide, a DO for volunteer reviewers; {{grace}} is a number of hours",
                            "If you go over the limit, you will have {{grace}} hour before your review times out and returns to the queue.",
                            "If you go over the limit, you will have {{grace}} hours before your review times out and returns to the queue.",
                            graceHours,
                        ),
                        { grace: graceHours },
                    )}
                </p>
                <p>
                    {llm_pgettext(
                        guide,
                        "If there is a rank differential, please try to make your comments and variations appropriate to the Requester's level.",
                    )}
                </p>
                <p>
                    {llm_pgettext(
                        guide,
                        "When appropriate, please offer encouragement to the Requester. Rather than only focusing on mistakes, offer positive reinforcement for smart choices or clever gambits.",
                    )}
                </p>
                <p>
                    {llm_pgettext(
                        guide,
                        "Please use the Go AI tool of your choice to help you analyze the game and prepare your review, or generate variations (examples: KataGo, KaTrain, Leela, et al).",
                    )}
                </p>
                <p>
                    {llm_pgettext(
                        guide,
                        "Please feel free to use online machine translation if you'd like to accommodate a Request in a language different from yours.",
                    )}
                </p>
                <h5>
                    {pgettext("Heading over the things a peer reviewer should not do", "DON'T")}
                </h5>
                <p>
                    {llm_pgettext(
                        guide,
                        "Please Don't ask ChatGPT to write your review for you. Please use your own words and ideas rather than copy / pasting text from an LLM or other language based AI tool.",
                    )}
                </p>
                <p>
                    {llm_pgettext(
                        guide,
                        "Please Don't wing it. Take the time to consider how you'd like to approach each Review from start to finish rather than making it up as you go along.",
                    )}
                </p>
                <p>
                    {llm_pgettext(
                        guide,
                        "Please Don't take on a Review if you don't have the time or energy to complete it. Our goal is to be respectful of everyone's time.",
                    )}
                </p>
                <p>
                    {llm_pgettext(
                        guide,
                        'Please Don\'t be rude or discouraging. Be cautious with statements like "this was a terrible move" etc. It is never appropriate to tell someone that they should give up. Our goal is to help each other up the mountain, not push each other down.',
                    )}
                </p>
            </Collapsible>

            <h3>{_("Become a peer reviewer")}</h3>
            <p>
                {llm_pgettext(
                    "On the become a peer reviewer page, above the join button",
                    "When you are ready, please click the Join button below. You will then be taken to your own queue tab, where you can pick the range of games you want to review, and then see the current requests.",
                )}
            </p>
            {joinControls}

            <Collapsible
                summary={pgettext(
                    "Toggle for the peer review rating and honorific explanation",
                    "Expand here to learn about the review rating and honorific system",
                )}
            >
                <h4>
                    {pgettext(
                        "Heading in the peer review guide",
                        "Reviewer feedback and rank system",
                    )}
                </h4>
                <p>
                    {llm_pgettext(
                        "Peer review guide paragraph",
                        "When a Requester reads their Review, they can provide two forms of feedback:",
                    )}
                </p>
                <ul>
                    <li>
                        {pgettext(
                            "One of the two forms of peer review feedback",
                            "A rating on a 5 to 1 scale with 5 being highest (required)",
                        )}
                    </li>
                    <li>
                        {pgettext(
                            "One of the two forms of peer review feedback",
                            "A comment field (optional)",
                        )}
                    </li>
                </ul>
                <p>
                    {pgettext(
                        "Peer review guide, above the rating guidelines",
                        "These are the rating guidelines provided to requesters:",
                    )}
                </p>
                <RatingGuidelines />
                <p>
                    {llm_pgettext(
                        "Peer review guide paragraph",
                        "The Reviewer Rank is the average based on the sum of all their scores divided by the number of completed Reviews.",
                    )}
                </p>
                <p>
                    {llm_pgettext(
                        "Peer review guide paragraph",
                        "The Reviewer Honorific is a reflection of each individual's commitment to the Peer Review process over time.",
                    )}
                </p>
                <p>
                    {pgettext(
                        "Peer review guide, above the honorific table",
                        "The honorifics are awarded in the following manner:",
                    )}
                </p>
                {rules ? <HonorificTable rows={rules.honorific_table} /> : <p>{couldNotLoad}</p>}
            </Collapsible>
        </div>
    );
}

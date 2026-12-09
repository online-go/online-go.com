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
import { Link } from "react-router-dom";
import { Collapsible } from "@/components/Collapsible/Collapsible";
import { useUser } from "@/lib/hooks";
import { longRankString } from "@/lib/rank_utils";
import { _, interpolate, llm_pgettext, npgettext, pgettext } from "@/lib/translate";
import { AvailabilityNotice } from "./AvailabilityNotice";
import { PeerReviewIntro } from "./PeerReviewIntro";
import { usePeerReviewRules } from "./usePeerReviewRules";
import "./RequestInfoPage.css";

/** Explains how to request a peer review, with the eligibility criteria in a pulldown. */
export function RequestInfoPage(): React.ReactElement {
    const user = useUser();
    const { rules } = usePeerReviewRules();
    React.useEffect(() => {
        window.document.title = _("Request a peer review");
    }, []);

    const step1 = pgettext("Step in requesting a peer review", "Go to your OGS Profile Page");
    const notified = pgettext(
        "On the request a peer review page",
        "You will receive a site notification when your review is claimed, and another when it is complete.",
    );
    // Placeholder: the feature owner has the 9x9 rank floor "to be determined"; the live value replaces it.
    const rank9x9 = rules ? longRankString(rules.min_rank_for_9x9) : "B kyu";

    return (
        <div className="RequestInfoPage container">
            <h2>{_("Request a peer review")}</h2>
            <AvailabilityNotice />
            <PeerReviewIntro />
            <h3>
                {pgettext(
                    "Heading on the request a peer review page",
                    "Requesting a Peer Review is easy:",
                )}
            </h3>
            <ol>
                <li>
                    {user.anonymous ? step1 : <Link to={`/user/view/${user.id}`}>{step1}</Link>}
                </li>
                <li>
                    {pgettext("Step in requesting a peer review", "Scroll to your Game History")}
                </li>
                <li>
                    {pgettext(
                        "Step in requesting a peer review",
                        "Click the Name of the Game you want Reviewed",
                    )}
                </li>
                <li>
                    {pgettext(
                        "Step in requesting a peer review",
                        "Click the button on the right side of the page that says Request Peer Review",
                    )}
                </li>
            </ol>
            <p>
                {rules
                    ? interpolate(
                          npgettext(
                              "On the request a peer review page; {{days}} is a number of days",
                              "You can request one review every day.",
                              "You can request one review every {{days}} days.",
                              rules.cooldown_days,
                          ),
                          { days: rules.cooldown_days },
                      )
                    : pgettext(
                          "On the request a peer review page",
                          "You can request one review at a time.",
                      )}{" "}
                {notified}
            </p>
            <p>
                {pgettext(
                    "Sentence fragment before a link to the peer review queue",
                    "Take a look at the",
                )}{" "}
                <Link to="/peer-review">
                    {pgettext("Link text to the peer review queue", "Peer Review Queue")}
                </Link>{" "}
                {pgettext(
                    "Sentence fragment after a link to the peer review queue",
                    "for current wait times.",
                )}
            </p>
            <Collapsible
                summary={pgettext(
                    "Toggle for the peer review eligibility criteria",
                    "Expand here for more information",
                )}
            >
                <p>
                    {pgettext(
                        "On the request a peer review page",
                        "In order to request a peer review, your game must meet the following criteria:",
                    )}
                </p>
                <ul>
                    <li>
                        {/* Placeholder: the feature owner has the completion percentage "to be determined". */}
                        {llm_pgettext(
                            "Eligibility criterion for a peer review. Keep the placeholder A% as it is.",
                            "Be A% complete. We want to give our reviewers enough moves to work with.",
                        )}
                    </li>
                    {(!rules || rules.rank_restrictions) && (
                        <li>
                            {interpolate(
                                pgettext(
                                    "Eligibility criterion for a peer review; {{rank}} is a rank such as 9 Kyu",
                                    "Reviews of 9x9 games are available for {{rank}} and above.",
                                ),
                                { rank: rank9x9 },
                            )}{" "}
                            {pgettext(
                                "Sentence fragment before a link to the puzzles page",
                                "If you are a beginner trying to improve at 9x9, please try some",
                            )}{" "}
                            <Link to="/puzzles">
                                {pgettext(
                                    "Link text to the puzzles page",
                                    "Life and Death Puzzles",
                                )}
                            </Link>{" "}
                            {pgettext(
                                "Sentence fragment after a link to the puzzles page",
                                "so you can learn how to make Life and find your Vital Point.",
                            )}
                        </li>
                    )}
                    <li>
                        {pgettext(
                            "Eligibility criterion for a peer review",
                            "Be played on a 9x9, 13x13 or 19x19 board, against a human, and not be a private game.",
                        )}
                    </li>
                    <li>
                        {pgettext(
                            "Eligibility criterion for a peer review",
                            "Be your only request waiting: you can have one request in the queue at a time.",
                        )}
                    </li>
                </ul>
            </Collapsible>
        </div>
    );
}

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

import React from "react";

import { HelpFlow, HelpItem } from "react-dynamic-help";

import { llm_pgettext, pgettext } from "@/lib/translate";

/**
 * Shown once to a requester the first time they open a completed peer review:
 * why their feedback matters and what it consists of.
 */
export function PeerReviewFeedbackIntro(): React.ReactElement {
    return (
        <HelpFlow
            id="peer-review-feedback-intro"
            showInitially={false}
            description={pgettext("Name of a dynamic help flow", "Peer Review Feedback Intro")}
        >
            <HelpItem target="peer-review-feedback-panel" position={"top-center"}>
                <div>
                    {llm_pgettext(
                        "Help text shown to a player who has just received a peer review of their game, part 1",
                        "Once you have received your completed Review, we ask that you take the time to provide feedback to the Reviewer, as this will create their reputation in the system over time.",
                    )}
                </div>
            </HelpItem>
            <HelpItem target="peer-review-feedback-panel" position={"top-center"}>
                <div>
                    {llm_pgettext(
                        "Help text shown to a player who has just received a peer review of their game, part 2",
                        "This feedback comes in two forms: a rating on a 5 to 1 scale with 5 being highest (required), and a comment only your reviewer will see (optional).",
                    )}
                </div>
            </HelpItem>
            <HelpItem target="peer-review-feedback-panel" position={"top-center"}>
                <div>
                    {llm_pgettext(
                        "Help text shown to a player who has just received a peer review of their game, part 3",
                        'Not sure what the numbers mean? Open "Expand here to see the rating guidelines" above the stars.',
                    )}
                </div>
            </HelpItem>
            <HelpItem target="peer-review-feedback-panel" position={"top-center"}>
                <div>
                    {llm_pgettext(
                        "Help text shown to a player who has just received a peer review of their game, part 4",
                        "When you are done, click Send to reviewer. You cannot change your feedback after that.",
                    )}
                </div>
            </HelpItem>
        </HelpFlow>
    );
}

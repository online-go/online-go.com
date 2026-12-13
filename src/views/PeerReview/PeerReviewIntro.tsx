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
import { llm_pgettext } from "@/lib/translate";
import "./PeerReviewIntro.css";

const CONTEXT =
    "Introduction paragraph on the peer review request and join pages. A peer review is a game review done by a volunteer human player for another player.";

/** The six paragraphs introducing the peer review feature, shared by the Request and Join pages. */
export function PeerReviewIntro(): React.ReactElement {
    return (
        <div className="PeerReviewIntro">
            <p>
                {llm_pgettext(
                    CONTEXT,
                    "OGS users can now request a free game Review from volunteer Reviewers on the site.",
                )}
            </p>
            <p>
                {llm_pgettext(
                    CONTEXT,
                    "The purpose of this feature is to foster a culture of reviews, encourage skill growth, mentoring, and camaraderie among the users.",
                )}
            </p>
            <p>
                {llm_pgettext(
                    CONTEXT,
                    "On the board, we are adversaries. But outside of the game we are all learning at our own pace, and many players find that reviewing together is mutually rewarding for both.",
                )}
            </p>
            <p>
                {llm_pgettext(
                    CONTEXT,
                    "A higher ranked player often finds they understand certain concepts better by explaining them to another.",
                )}
            </p>
            <p>
                {llm_pgettext(
                    CONTEXT,
                    "A lower ranked player is able to learn new ideas from someone they can relate to because they're only a few steps apart on the learning curve.",
                )}
            </p>
            <p>
                {llm_pgettext(
                    CONTEXT,
                    "We hope that helping each other in this way creates mutual benefit and increases a feeling of community among players.",
                )}
            </p>
        </div>
    );
}

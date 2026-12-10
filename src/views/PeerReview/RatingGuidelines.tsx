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
import { llm_pgettext, pgettext } from "@/lib/translate";
import "./RatingGuidelines.css";

const CONTEXT =
    "Guideline for one value of the 1 to 5 rating a player gives a peer review of their game. The Requester asked for the review; the Reviewer wrote it.";

/** The 5 to 1 rating guidelines, shown to reviewers on the Join page and to requesters on the rating panel. */
export function RatingGuidelines(): React.ReactElement {
    const items: Array<[string, string]> = [
        [
            pgettext("Peer review rating label", "5 Excellent"),
            llm_pgettext(
                CONTEXT,
                "The Review was extremely helpful and allowed the Requester to learn new skills, or get past stuck points. The Review included 5 or more variations, had a good flow across the Stages of the Game, and the variations and comments were easy to understand.",
            ),
        ],
        [
            pgettext("Peer review rating label", "4 Great"),
            llm_pgettext(
                CONTEXT,
                "The Review was very helpful. While some of the variations and comments left the Requester slightly confused, the Reviewer made a great effort to explain the variations.",
            ),
        ],
        [
            pgettext("Peer review rating label", "3 Average"),
            llm_pgettext(
                CONTEXT,
                "The Review was moderately helpful. Though the Reviewer put effort into the review, many of the variations and comments left the Requester confused, and the guidance was difficult for the Requester to apply because of the relative rank differential.",
            ),
        ],
        [
            pgettext("Peer review rating label", "2 Poor"),
            llm_pgettext(
                CONTEXT,
                "The Review was not very helpful because it showed minimal effort from the Reviewer. There were fewer than 5 variations, and the comments did a poor job of explaining why those options worked better, or how to apply those strategies to the broader game.",
            ),
        ],
        [
            pgettext("Peer review rating label", "1 Inappropriate or Offensive"),
            llm_pgettext(
                CONTEXT,
                "The Review was rude, discouraging, or made statements that were inappropriate or offensive. Any ratings of 1 are reviewed by a Moderator.",
            ),
        ],
    ];
    return (
        <ol className="RatingGuidelines" reversed>
            {items.map(([label, text]) => (
                <li key={label}>
                    <strong>{label}</strong>: {text}
                </li>
            ))}
        </ol>
    );
}

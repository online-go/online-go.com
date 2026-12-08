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
import { longRankString } from "@/lib/rank_utils";
import { interpolate, pgettext } from "@/lib/translate";
import type { PeerReviewRules } from "./types";
import "./RankTable.css";

/** 25 Kyu: the weakest requester rank any reviewer can see. */
const WEAKEST_REQUESTER_BUCKET = 5;

interface RankTableProps {
    rules: PeerReviewRules;
}

/** Reviewer rank against the strongest requester they may see, from the live rank table. */
export function RankTable({ rules }: RankTableProps): React.ReactElement {
    if (!rules.rank_restrictions) {
        return (
            <p className="RankTable unrestricted">
                {pgettext(
                    "Shown in place of the peer review rank table when rank restrictions are off",
                    "Rank restrictions are switched off at the moment, so every reviewer currently sees the whole range of requests.",
                )}
            </p>
        );
    }

    const rows = Object.entries(rules.rank_table)
        .map(([reviewer, requester]) => ({ reviewer: Number(reviewer), requester }))
        .filter((row) => row.reviewer >= rules.min_reviewer_rank)
        .sort((a, b) => b.reviewer - a.reviewer);
    const top = rows[0];
    const bottom = rows[rows.length - 1];
    const weakest = longRankString(WEAKEST_REQUESTER_BUCKET);

    return (
        <div className="RankTable">
            <table>
                <thead>
                    <tr>
                        <th>
                            {pgettext("Peer review rank table column heading", "Reviewer rank")}
                        </th>
                        <th>
                            {pgettext(
                                "Peer review rank table column heading",
                                "Strongest requester they may see",
                            )}
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row) => (
                        <tr key={row.reviewer}>
                            <td>{longRankString(row.reviewer)}</td>
                            <td>{longRankString(row.requester)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {top && bottom && (
                <p className="example">
                    {interpolate(
                        pgettext(
                            "Example sentence under the peer review rank table; the ranks are filled in from the table",
                            "So, for example, a {{top}} reviewer can review games from players in the {{top_max}} to {{weakest}} range. A {{bottom}} reviewer will be able to review games from {{bottom_max}} to {{weakest}} players. Each reviewer can narrow the range of games they see on their own queue tab.",
                        ),
                        {
                            top: longRankString(top.reviewer),
                            top_max: longRankString(top.requester),
                            bottom: longRankString(bottom.reviewer),
                            bottom_max: longRankString(bottom.requester),
                            weakest,
                        },
                    )}
                </p>
            )}
        </div>
    );
}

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
import type { HonorificBand, HonorificRow } from "./types";
import "./HonorificTable.css";

/** Rank buckets of the outreach bands, mirroring the server's definitions. */
const DDK = { min: 5, max: 20 };
const SDK = { min: 21, max: 29 };

/** "Professional", "Any rank", or the band as a weakest-to-strongest rank range. */
export function bandLabel(band: HonorificBand): string {
    if (band === "pro") {
        return pgettext("Peer review honorific band", "Professional");
    }
    if (band === null) {
        return pgettext("Peer review honorific band", "Any rank");
    }
    return interpolate(pgettext("A range of ranks, weakest first", "{{weak}} to {{strong}}"), {
        weak: longRankString(band.min),
        strong: longRankString(band.max),
    });
}

/** The outreach condition of an honorific row, or "none". */
export function outreachLabel(outreach: HonorificRow["outreach"]): string {
    if (!outreach) {
        return pgettext("No outreach condition on a peer review honorific", "none");
    }
    const bounds = outreach.band === "ddk" ? DDK : SDK;
    return interpolate(
        pgettext(
            "Outreach condition on a peer review honorific",
            "{{share}}% of reviews from {{weak}} to {{strong}} requesters",
        ),
        {
            share: outreach.share,
            weak: longRankString(bounds.min),
            strong: longRankString(bounds.max),
        },
    );
}

interface HonorificTableProps {
    rows: HonorificRow[];
}

/** The honorifics and the conditions for each, from the live honorific table, in table order. */
export function HonorificTable({ rows }: HonorificTableProps): React.ReactElement {
    const none = pgettext("No minimum score on a peer review honorific", "none");
    return (
        <div className="HonorificTable">
            <table>
                <thead>
                    <tr>
                        <th>
                            {pgettext("Peer review honorific table column heading", "Honorific")}
                        </th>
                        <th>
                            {pgettext(
                                "Peer review honorific table column heading",
                                "Reviewer rank",
                            )}
                        </th>
                        <th>{pgettext("Peer review honorific table column heading", "Reviews")}</th>
                        <th>{pgettext("Peer review honorific table column heading", "Score")}</th>
                        <th>
                            {pgettext("Peer review honorific table column heading", "Outreach")}
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {rows.map((row) => (
                        <tr key={row.name}>
                            <td>{row.name}</td>
                            <td>{bandLabel(row.band)}</td>
                            <td>{row.min_reviews}</td>
                            <td>{row.min_score === null ? none : row.min_score.toFixed(1)}</td>
                            <td>{outreachLabel(row.outreach)}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

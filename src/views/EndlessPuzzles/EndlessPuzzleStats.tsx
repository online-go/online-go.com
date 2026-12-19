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
import { interpolate, npgettext, pgettext } from "@/lib/translate";
import { usePreference } from "@/lib/preferences";
import { EndlessStats } from "@/lib/endless_puzzles";
import { EndlessPuzzleBonuses } from "./EndlessPuzzleBonuses";
import { ChangeAnimation, useChangeAnimation } from "./useChangeAnimation";
import { EndlessStatsChange } from "./usePlayerStats";
import "./EndlessPuzzleStats.css";

interface EndlessPuzzleStatsProps {
    stats: EndlessStats;
    rating: number;
    deviation: number;
    /** Set from a rated result until the next puzzle; null shows the numbers with no change. */
    change: EndlessStatsChange | null;
}

function deltaLabel(delta: number, { stage }: ChangeAnimation): React.ReactElement | null {
    if (delta === 0) {
        return null;
    }
    return (
        <span
            className={
                "delta " + (delta > 0 ? "up" : "down") + (stage === "appear" ? " appearing" : "")
            }
        >
            {delta > 0 ? `+${delta}` : `−${-delta}`}
        </span>
    );
}

/** The rated solves in a row, when there is a run. It changes when the numbers start to count. */
function streakLabel(
    run: number,
    change: EndlessStatsChange | null,
    { stage }: ChangeAnimation,
): React.ReactElement | null {
    const runBefore = change?.runBefore ?? run;
    const leaving = stage === "count" && run === 0;
    const shown = stage === "appear" || leaving ? runBefore : run;
    if (shown < 1) {
        return null;
    }
    const entering = stage === "count" && runBefore === 0;
    const multiplier = stage === "appear" ? null : (change?.multiplier ?? null);
    let label = interpolate(
        npgettext(
            "Endless puzzles: rated solves in a row",
            "%s solve in a row",
            "%s solves in a row",
            shown,
        ),
        [shown],
    );
    if (multiplier !== null) {
        label = interpolate(
            pgettext(
                "Endless puzzles: the solves in a row, and the points the streak bonus paid for each",
                "{{solves}}, {{points}} bonus points for each",
            ),
            { solves: label, points: multiplier },
        );
    }
    return (
        <span
            className={"streak" + (leaving ? " leaving" : entering ? " appearing" : "")}
            title={label}
            aria-label={label}
        >
            <i className="fa fa-fire" aria-hidden="true" />
            {shown}
            {multiplier !== null && <span className="multiplier">×{multiplier}</span>}
        </span>
    );
}

/**
 * The player's points, streak and puzzle rating. After a rated result the change appears next to
 * each number, then the numbers count to their new values. The changes stay until the next puzzle.
 */
export function EndlessPuzzleStats({
    stats,
    rating,
    deviation,
    change,
}: EndlessPuzzleStatsProps): React.ReactElement {
    const [expanded, setExpanded] = usePreference("endless-puzzles.stats-expanded");
    const points = change?.points ?? null;
    const ratingAnimation = useChangeAnimation(change?.startedAt ?? null);
    const pointsAnimation = useChangeAnimation(points?.startedAt ?? null);

    const ratingChange = change?.rating ?? 0;
    const shownRating = Math.round(rating - ratingChange * (1 - ratingAnimation.progress));
    const shownPoints = Math.round(
        stats.points - (points?.counting ?? 0) * (1 - pointsAnimation.progress),
    ).toLocaleString();
    const ratingDelta = deltaLabel(ratingChange, ratingAnimation);
    const pointsDelta = deltaLabel(points?.earned ?? 0, pointsAnimation);
    const streak = streakLabel(stats.run, change, ratingAnimation);
    const ratingLabel = pgettext("Endless puzzles: the puzzle rating", "Puzzle Rating");
    const pointsLabel = pgettext("Endless puzzles: the points total", "Points");

    return (
        <div className="EndlessPuzzleStats-container">
            <EndlessPuzzleBonuses points={points} expanded={expanded} />
            <button
                type="button"
                className={"EndlessPuzzleStats" + (expanded ? " expanded" : "")}
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
            >
                {expanded ? (
                    <>
                        <span className="line">
                            <span className="label">{pointsLabel}</span>
                            <span className="value">
                                {pointsDelta}
                                {shownPoints}
                            </span>
                        </span>
                        <span className="line">
                            <span className="label">{ratingLabel}</span>
                            <span className="value">
                                {ratingDelta}
                                {interpolate(
                                    pgettext(
                                        "Endless puzzles: rating and its uncertainty, in rating points",
                                        "%s ± %s",
                                    ),
                                    [shownRating, Math.round(deviation)],
                                )}
                            </span>
                        </span>
                        <span className="line">
                            <span className="label">
                                {pgettext("Endless puzzles: rated solves in a row", "Streak")}
                            </span>
                            <span className="value">{streak ?? 0}</span>
                        </span>
                    </>
                ) : (
                    <span className="line">
                        <span className="points" title={pointsLabel}>
                            {shownPoints}
                            {pointsDelta}
                            {streak}
                        </span>
                        <span className="rating" title={ratingLabel}>
                            {ratingDelta}
                            <i className="fa fa-line-chart" aria-hidden="true" />
                            {shownRating}
                        </span>
                    </span>
                )}
            </button>
        </div>
    );
}

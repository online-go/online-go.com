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
import { EndlessBonus, EndlessStats } from "@/lib/endless_puzzles";
import { EndlessPuzzleBonuses } from "./EndlessPuzzleBonuses";
import { APPEAR_MS, ChangeAnimation, useChangeAnimation } from "./useChangeAnimation";
import "./EndlessPuzzleStats.css";

/** The points earned on the puzzle shown. The times are `performance.now()` times. */
interface PointsChange {
    /** All the points earned on the puzzle so far. */
    earned: number;
    /** The points that the total counts up by: those of the last award. */
    counting: number;
    startedAt: number;
    /** The bonuses in `earned`, and when each came. */
    bonuses: Array<EndlessBonus & { at: number }>;
}

/** The changes of the last rated result, for the stats row to show. */
export interface EndlessStatsChange {
    /** Points come with the result, and again with a retry or stars. */
    points: PointsChange;
    rating: number;
    /** The rated solves in a row before the result. */
    runBefore: number;
    /** What the streak bonus paid for each solve in the streak; null when it paid none. */
    multiplier: number | null;
    /** When the result came, as a `performance.now()` time. New for each result. */
    startedAt: number;
}

interface EndlessPuzzleStatsProps {
    stats: EndlessStats;
    rating: number;
    deviation: number;
    /** Set from a rated result until the next puzzle; null shows the numbers with no change. */
    change: EndlessStatsChange | null;
}

/** The number to show for a value that changed by `delta`, at this point of the animation. */
function animatedValue(value: number, delta: number, animation: ChangeAnimation): number {
    switch (animation.stage) {
        case "appear":
            return value - delta;
        case "count":
            return value - delta + delta * animation.progress;
        default:
            return value;
    }
}

function deltaLabel(delta: number, animation: ChangeAnimation): React.ReactElement | null {
    if (animation.stage === "idle" || delta === 0) {
        return null;
    }
    return (
        <span
            className={
                "delta " +
                (delta > 0 ? "up" : "down") +
                (animation.stage === "appear" ? " appearing" : "")
            }
        >
            {delta > 0 ? `+${delta}` : `−${-delta}`}
        </span>
    );
}

/**
 * The flame and the rated solves in a row, when there is a run. With a change, the run
 * changes when the numbers start to count: it shows, goes up, or goes away.
 */
function streakLabel(
    run: number,
    change: EndlessStatsChange | null,
    animation: ChangeAnimation,
): React.ReactElement | null {
    let shown = run;
    let effect = "";
    if (change && animation.stage === "appear") {
        shown = change.runBefore;
    } else if (change && animation.stage === "count") {
        if (run === 0) {
            shown = change.runBefore;
            effect = " leaving";
        } else if (change.runBefore === 0) {
            effect = " appearing";
        }
    }
    if (shown < 1) {
        return null;
    }
    const multiplier = animation.stage === "appear" ? null : (change?.multiplier ?? null);
    const solves = interpolate(
        npgettext(
            "Endless puzzles: rated solves in a row",
            "%s solve in a row",
            "%s solves in a row",
            shown,
        ),
        [shown],
    );
    const label =
        multiplier === null
            ? solves
            : interpolate(
                  pgettext(
                      "Endless puzzles: the solves in a row, and the points the streak bonus paid for each",
                      "{{solves}}, {{points}} bonus points for each",
                  ),
                  { solves, points: multiplier },
              );
    return (
        <span className={"streak" + effect} title={label} aria-label={label}>
            <i className="fa fa-fire" aria-hidden="true" />
            {shown}
            {multiplier !== null && <span className="multiplier">×{multiplier}</span>}
        </span>
    );
}

/**
 * The player's points and puzzle rating, in one row at the bottom of the panel, with the
 * streak next to the points. A click shows each on its own line, with a label. After a rated
 * result the change appears next to each number, then the numbers count to their new values.
 * The bonuses appear above the row with the change in the points, and a click on them shows
 * the points breakdown. Points earned later on the
 * same puzzle add to that change, and only the points count again. The changes stay until the
 * next puzzle.
 */
export function EndlessPuzzleStats({
    stats,
    rating,
    deviation,
    change,
}: EndlessPuzzleStatsProps): React.ReactElement {
    const [expanded, setExpanded] = usePreference("endless-puzzles.stats-expanded");
    const animation = useChangeAnimation(change?.startedAt ?? null);
    const pointsChange = change?.points;
    const pointsAnimation = useChangeAnimation(pointsChange?.startedAt ?? null);
    const pointsDelta = Math.round(pointsChange?.earned ?? 0);
    const ratingDelta = Math.round(change?.rating ?? 0);
    const pointsValue = Math.round(
        animatedValue(stats.points, pointsChange?.counting ?? 0, pointsAnimation),
    );
    const shownPoints = pointsValue.toLocaleString();
    const shownRating = Math.round(animatedValue(rating, ratingDelta, animation));
    const streak = streakLabel(stats.run, change, animation);
    const ratingLabel = pgettext("Endless puzzles: the puzzle rating", "Puzzle Rating");

    const earnedBonuses = pointsChange?.bonuses ?? [];
    // Each bonus appears when it comes, also while the points already count. The animation of
    // the newest one renders the steps for all, and is done at once with reduced motion.
    const newest = earnedBonuses[earnedBonuses.length - 1];
    const entrance = useChangeAnimation(newest?.at ?? null);
    const bonuses = earnedBonuses.map((bonus) => ({
        ...bonus,
        appearing: entrance.stage === "appear" && performance.now() - bonus.at < APPEAR_MS,
    }));

    return (
        <div className="EndlessPuzzleStats-container">
            <EndlessPuzzleBonuses
                bonuses={bonuses}
                total={pointsChange?.earned ?? 0}
                expanded={expanded}
            />
            <button
                type="button"
                className={"EndlessPuzzleStats" + (expanded ? " expanded" : "")}
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
            >
                {expanded ? (
                    <>
                        <span className="line">
                            <span className="label">
                                {pgettext("Endless puzzles: the points total", "Points")}
                            </span>
                            <span className="value">
                                {deltaLabel(pointsDelta, pointsAnimation)}
                                {shownPoints}
                            </span>
                        </span>
                        <span className="line">
                            <span className="label">{ratingLabel}</span>
                            <span className="value">
                                {deltaLabel(ratingDelta, animation)}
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
                        <span
                            className="points"
                            title={pgettext("Endless puzzles: the points total", "Points")}
                        >
                            {shownPoints}
                            {deltaLabel(pointsDelta, pointsAnimation)}
                            {streak}
                        </span>
                        <span className="rating" title={ratingLabel}>
                            {deltaLabel(ratingDelta, animation)}
                            <i className="fa fa-line-chart" aria-hidden="true" />
                            {shownRating}
                        </span>
                    </span>
                )}
            </button>
        </div>
    );
}

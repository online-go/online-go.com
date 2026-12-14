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
import { DAILY_BONUS_SOLVES, EndlessStats } from "@/lib/endless_puzzles";
import { ChangeAnimation, useChangeAnimation } from "./useChangeAnimation";
import "./EndlessPuzzleStats.css";

/** The changes of the last rated result, for the stats row to show. */
export interface EndlessStatsChange {
    points: number;
    rating: number;
    /** The rated solves in a row before the result. */
    runBefore: number;
    /** When the result came, as a `performance.now()` time. New for each result. */
    startedAt: number;
}

interface EndlessPuzzleStatsProps {
    /** Null when signed out. */
    stats: EndlessStats | null;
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
        } else if (run > change.runBefore) {
            effect = " bump";
        }
    }
    if (shown < 1) {
        return null;
    }
    const label = interpolate(
        npgettext(
            "Endless puzzles: rated solves in a row",
            "%s solve in a row",
            "%s solves in a row",
            shown,
        ),
        [shown],
    );
    return (
        <span className={"streak" + effect} title={label} aria-label={label}>
            <i className="fa fa-fire" aria-hidden="true" />
            {shown}
        </span>
    );
}

/**
 * The player's points and puzzle rating, in one row at the bottom of the panel. A click
 * shows the run and the daily bonus too. After a rated result the change appears next to
 * each number, then the numbers count to their new values. The change stays until the next
 * puzzle.
 */
export function EndlessPuzzleStats({
    stats,
    rating,
    deviation,
    change,
}: EndlessPuzzleStatsProps): React.ReactElement {
    const [expanded, setExpanded] = usePreference("endless-puzzles.stats-expanded");
    const animation = useChangeAnimation(change?.startedAt ?? null);
    const pointsDelta = Math.round(change?.points ?? 0);
    const ratingDelta = Math.round(change?.rating ?? 0);
    const pointsValue = Math.round(animatedValue(stats?.points ?? 0, pointsDelta, animation));
    const shownPoints = pointsValue.toLocaleString();
    const shownRating = Math.round(animatedValue(rating, ratingDelta, animation));
    const streak = stats && streakLabel(stats.run, change, animation);

    const pointsText = stats
        ? interpolate(
              npgettext(
                  "Endless puzzles: the player's points total",
                  "%s point",
                  "%s points",
                  pointsValue,
              ),
              [shownPoints],
          )
        : pgettext(
              "Endless puzzles: shown to signed-out players in place of points",
              "Sign in to earn points",
          );

    return (
        <button
            type="button"
            className={"EndlessPuzzleStats" + (expanded ? " expanded" : "")}
            aria-expanded={expanded}
            onClick={() => setExpanded(!expanded)}
        >
            {expanded ? (
                <>
                    {stats && (
                        <span className="line">
                            <span className="label">
                                {pgettext("Endless puzzles: the points total", "Points")}
                            </span>
                            <span className="value">
                                {deltaLabel(pointsDelta, animation)}
                                {shownPoints}
                                {streak}
                            </span>
                        </span>
                    )}
                    <span className="line">
                        <span className="label">
                            {pgettext("Endless puzzles: the puzzle rating", "Rating")}
                        </span>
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
                    {stats && (
                        <span className="line">
                            {interpolate(
                                pgettext(
                                    "Endless puzzles: rated solves in a row, and the best run",
                                    "%s in a row · best %s",
                                ),
                                [stats.run, stats.best_run],
                            )}
                        </span>
                    )}
                    {stats && (
                        <span className="line">
                            {stats.daily_solves >= DAILY_BONUS_SOLVES
                                ? pgettext(
                                      "Endless puzzles: the daily bonus is earned for today",
                                      "Daily bonus: done",
                                  )
                                : interpolate(
                                      pgettext(
                                          "Endless puzzles: rated solves today, of those the daily bonus needs",
                                          "Daily bonus: %s of %s",
                                      ),
                                      [stats.daily_solves, DAILY_BONUS_SOLVES],
                                  )}
                        </span>
                    )}
                </>
            ) : (
                <span className="line">
                    <span className="points">
                        {pointsText}
                        {deltaLabel(pointsDelta, animation)}
                        {streak}
                    </span>
                    <span className="rating">
                        {deltaLabel(ratingDelta, animation)}
                        {shownRating}
                    </span>
                </span>
            )}
        </button>
    );
}

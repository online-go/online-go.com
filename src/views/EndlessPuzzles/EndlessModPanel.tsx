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
import { interpolate, moment, pgettext } from "@/lib/translate";
import { errorAlerter } from "@/lib/misc";
import { rank_deviation, rank_to_rating, rankString } from "@/lib/rank_utils";
import {
    EndlessModerationDetail,
    EndlessPuzzleState,
    EndlessRetireReason,
    fetchNextPuzzleId,
    retirePuzzle,
} from "@/lib/endless_puzzles";
import { Resizable } from "@/components/Resizable";
import { Toggle } from "@/components/Toggle";
import "./EndlessModPanel.css";

interface EndlessModPanelProps {
    puzzleId: number;
    /** Null until the moderation detail for `puzzleId` is in. */
    detail: EndlessModerationDetail | null;
    canGoBack: boolean;
    /** True while a puzzle is loading. */
    busy: boolean;
    /** Opens a puzzle in review mode. */
    onOpen: (puzzleId: number) => void;
    onBack: () => void;
    /** Called with the detail the server sends back after an action. */
    onDetail: (detail: EndlessModerationDetail) => void;
    treeShown: boolean;
    onToggleTree: (shown: boolean) => void;
    moveTreeRef: (container: Resizable | null) => void;
}

function stateLabel(state: EndlessPuzzleState): string {
    switch (state) {
        case "calibrating":
            return pgettext("State of an endless puzzle", "Calibrating");
        case "active":
            return pgettext("State of an endless puzzle", "Active");
        case "reverifying":
            return pgettext("State of an endless puzzle", "Reverifying");
        case "retired":
            return pgettext("State of an endless puzzle", "Retired");
    }
}

/** The moderator tools for the puzzle on the board of the endless puzzles page. */
export function EndlessModPanel({
    puzzleId,
    detail,
    canGoBack,
    busy,
    onOpen,
    onBack,
    onDetail,
    treeShown,
    onToggleTree,
    moveTreeRef,
}: EndlessModPanelProps): React.ReactElement {
    const [idText, setIdText] = React.useState("");
    const [noMore, setNoMore] = React.useState(false);
    const [working, setWorking] = React.useState(false);

    React.useEffect(() => {
        setNoMore(false);
    }, [puzzleId]);

    const open = (ev: React.FormEvent) => {
        ev.preventDefault();
        const id = Number(idText);
        if (Number.isInteger(id) && id > 0) {
            onOpen(id);
        }
    };

    const next = () => {
        setWorking(true);
        fetchNextPuzzleId(puzzleId)
            .then((id) => {
                if (id === null) {
                    setNoMore(true);
                } else {
                    onOpen(id);
                }
            })
            .catch(errorAlerter)
            .finally(() => setWorking(false));
    };

    const retire = (reason: EndlessRetireReason) => {
        setWorking(true);
        retirePuzzle(puzzleId, reason)
            .then(onDetail)
            .catch(errorAlerter)
            .finally(() => setWorking(false));
    };

    const stats = detail?.id === puzzleId ? detail : null;
    const retireDisabled = !stats || stats.state === "retired" || working;

    return (
        <div className="EndlessModPanel">
            <div className="puzzle-number">
                {interpolate(
                    pgettext("Endless puzzles moderator panel: the puzzle id", "Puzzle #{{id}}"),
                    { id: puzzleId },
                )}
                {stats && <span className="state">{stateLabel(stats.state)}</span>}
            </div>

            <form className="open-puzzle" onSubmit={open}>
                <input
                    type="number"
                    min={1}
                    value={idText}
                    onChange={(ev) => setIdText(ev.target.value)}
                    placeholder={pgettext(
                        "Endless puzzles moderator panel: field for a puzzle id",
                        "Puzzle number",
                    )}
                    aria-label={pgettext(
                        "Endless puzzles moderator panel: field for a puzzle id",
                        "Puzzle number",
                    )}
                />
                <button type="submit" disabled={busy || !idText}>
                    {pgettext("Endless puzzles moderator panel: open a puzzle by id", "Open")}
                </button>
            </form>

            <div className="nav">
                <button onClick={onBack} disabled={!canGoBack || busy}>
                    {pgettext(
                        "Endless puzzles moderator panel: open the puzzle seen before",
                        "Back",
                    )}
                </button>
                <button onClick={next} disabled={busy || working}>
                    {pgettext(
                        "Endless puzzles moderator panel: open the puzzle with the next id",
                        "Next",
                    )}
                </button>
            </div>
            {noMore && (
                <div className="no-more">
                    {pgettext(
                        "Endless puzzles moderator panel: no puzzle has a higher id",
                        "No more puzzles",
                    )}
                </div>
            )}

            <div className="retire">
                <button
                    className="reject"
                    onClick={() => retire("trivial")}
                    disabled={retireDisabled}
                >
                    {pgettext(
                        "Endless puzzles moderator panel: retire the puzzle as too easy",
                        "Retire: trivial",
                    )}
                </button>
                <button
                    className="reject"
                    onClick={() => retire("wrong")}
                    disabled={retireDisabled}
                >
                    {pgettext(
                        "Endless puzzles moderator panel: retire the puzzle as incorrect",
                        "Retire: wrong",
                    )}
                </button>
            </div>

            <label className="tree-toggle">
                <Toggle checked={treeShown} onChange={onToggleTree} />
                {pgettext("Endless puzzles moderator panel: show the move tree", "Move tree")}
            </label>
            {treeShown && <Resizable className="move-tree" ref={moveTreeRef} />}

            {stats && (
                <dl className="stats">
                    <dt>{pgettext("Label of the rating of an endless puzzle", "Rank")}</dt>
                    <dd>
                        {interpolate(
                            pgettext(
                                "Rank and uncertainty in ranks of an endless puzzle",
                                "{{rank}} ± {{deviation}}",
                            ),
                            {
                                rank: rankString(stats.rank, true),
                                deviation: rank_deviation(
                                    rank_to_rating(stats.rank),
                                    stats.deviation,
                                ).toFixed(1),
                            },
                        )}
                    </dd>
                    <dt>{pgettext("Label of an endless puzzle field", "Attempts")}</dt>
                    <dd>{stats.attempts}</dd>
                    <dt>{pgettext("Label of an endless puzzle field", "Rated attempts")}</dt>
                    <dd>{stats.rated_attempts}</dd>
                    <dt>{pgettext("Label of an endless puzzle field", "Solves")}</dt>
                    <dd>{stats.solves}</dd>
                    <dt>{pgettext("Label of an endless puzzle field", "Solve rate")}</dt>
                    <dd>
                        {stats.attempts > 0
                            ? `${Math.round((100 * stats.solves) / stats.attempts)}%`
                            : "-"}
                    </dd>
                    <dt>{pgettext("Label of an endless puzzle field", "Stars")}</dt>
                    <dd>
                        {stats.stars_average === null
                            ? "-"
                            : interpolate(
                                  pgettext(
                                      "Average star rating of an endless puzzle, and how many players rated it",
                                      "{{average}} ({{count}})",
                                  ),
                                  {
                                      average: stats.stars_average.toFixed(1),
                                      count: stats.stars_count,
                                  },
                              )}
                    </dd>
                    <dt>{pgettext("Label of an endless puzzle field", "Open reports")}</dt>
                    <dd>{stats.open_reports}</dd>
                    <dt>{pgettext("Label of an endless puzzle field", "Created")}</dt>
                    <dd>{moment(stats.created).format("YYYY-MM-DD")}</dd>
                </dl>
            )}

            <Link className="full-page" to={`/moderator/endless-puzzles/${puzzleId}`}>
                {pgettext(
                    "Endless puzzles moderator panel: link to the moderator page of the puzzle",
                    "Moderator page",
                )}
            </Link>
        </div>
    );
}

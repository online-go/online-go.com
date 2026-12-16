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
import { _, pgettext } from "@/lib/translate";
import { DIFFICULTIES, difficultyLabel, EndlessDifficulty } from "@/lib/endless_puzzles";
import "./EndlessPuzzlesStatusPage.css";

interface EndlessPuzzlesStatusPageProps {
    /**
     * Why no puzzle is shown. `empty`: no puzzle can be served. `missing`: there is no puzzle
     * with the key of the link. `error`: the puzzle could not be loaded. `sign-in`: a signed-out
     * visitor has done the free puzzles.
     */
    status: "loading" | "empty" | "missing" | "error" | "sign-in";
    difficulty: EndlessDifficulty;
    onDifficultyChange: (difficulty: EndlessDifficulty) => void;
    /** False for signed-out visitors, whose puzzles do not depend on the difficulty. */
    showDifficulty: boolean;
    /** True while a puzzle is loading. */
    busy: boolean;
    /** Loads the next puzzle. */
    onLoad: () => void;
}

function message(status: Exclude<EndlessPuzzlesStatusPageProps["status"], "loading">): string {
    switch (status) {
        case "empty":
            return pgettext(
                "Endless puzzles: no puzzle can be served",
                "No puzzles available right now",
            );
        case "missing":
            return pgettext(
                "Endless puzzles: a link to a puzzle that does not exist",
                "This puzzle does not exist.",
            );
        case "error":
            return pgettext("Endless puzzles: loading failed", "The puzzle could not be loaded.");
        case "sign-in":
            return pgettext(
                "Endless puzzles: the end of the puzzles for signed-out visitors",
                "You have done the free puzzles. Sign in or create an account to get more puzzles at your strength.",
            );
    }
}

/**
 * The endless puzzle page while no puzzle is shown: blank while loading, else why not. At the
 * end of the free puzzles, it links to the sign-in and register pages, which come back here.
 */
export function EndlessPuzzlesStatusPage({
    status,
    difficulty,
    onDifficultyChange,
    showDifficulty,
    busy,
    onLoad,
}: EndlessPuzzlesStatusPageProps): React.ReactElement {
    if (status === "loading") {
        return <div className="EndlessPuzzlesStatusPage" />;
    }
    const backToPuzzles = (
        <Link to="/puzzles">{pgettext("Link to the puzzle list", "Back to puzzles")}</Link>
    );
    if (status === "sign-in") {
        return (
            <div className="EndlessPuzzlesStatusPage">
                <h2>{pgettext("Page title", "Endless puzzles")}</h2>
                <p>{message(status)}</p>
                <div className="actions">
                    <Link className="btn primary" to="/sign-in#/puzzles/endless">
                        {pgettext("This is the text on a `login` button", "Sign In")}
                    </Link>
                    <Link className="btn" to="/register#/puzzles/endless">
                        {pgettext("Sign up for an account", "Register")}
                    </Link>
                    {backToPuzzles}
                </div>
            </div>
        );
    }
    return (
        <div className="EndlessPuzzlesStatusPage">
            <h2>{pgettext("Page title", "Endless puzzles")}</h2>
            <p>{message(status)}</p>
            {showDifficulty && (
                <label className="difficulty">
                    {pgettext("Endless puzzle difficulty setting", "Difficulty")}{" "}
                    <select
                        value={difficulty}
                        onChange={(ev) => onDifficultyChange(ev.target.value as EndlessDifficulty)}
                    >
                        {DIFFICULTIES.map((d) => (
                            <option key={d} value={d}>
                                {difficultyLabel(d)}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            <div className="actions">
                <button onClick={onLoad} disabled={busy}>
                    {status === "missing"
                        ? _("Next")
                        : pgettext("Endless puzzles: load a puzzle again", "Try again")}
                </button>
                {backToPuzzles}
            </div>
        </div>
    );
}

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
import { useUser } from "@/lib/hooks";
import * as preferences from "@/lib/preferences";
import { _, pgettext } from "@/lib/translate";
import { DIFFICULTIES, difficultyLabel, EndlessDifficulty } from "@/lib/endless_puzzles";
import { EndlessPuzzlesLoading } from "./EndlessPuzzlesLoading";
import "./EndlessPuzzlesStatusPage.css";

/**
 * Why no puzzle is shown. `empty`: no puzzle can be served. `missing`: there is no puzzle
 * with the key of the link. `error`: the puzzle could not be loaded. `sign-in`: a signed-out
 * visitor has done the signed-out puzzles.
 */
export type NoPuzzleStatus = "loading" | "empty" | "missing" | "error" | "sign-in";

interface EndlessPuzzlesStatusPageProps {
    status: NoPuzzleStatus;
    /** True while a puzzle is loading. */
    busy: boolean;
    onLoad: () => void;
}

function message(status: Exclude<NoPuzzleStatus, "loading">): string {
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
                "Sign in or create an account to get more puzzles at your strength.",
            );
    }
}

/**
 * Shows the loading indicator or explains why no puzzle is available.
 * The sign-in and registration links bring the player back here.
 */
export function EndlessPuzzlesStatusPage({
    status,
    busy,
    onLoad,
}: EndlessPuzzlesStatusPageProps): React.ReactElement {
    const user = useUser();
    const [difficulty, setDifficulty] = preferences.usePreference("endless-puzzles.difficulty");
    if (status === "loading") {
        return <EndlessPuzzlesLoading />;
    }
    return (
        <div className="EndlessPuzzlesStatusPage">
            <h2>{pgettext("Page title", "Endless puzzles")}</h2>
            <p>{message(status)}</p>
            {!user.anonymous && status !== "sign-in" && (
                <label>
                    {pgettext("Endless puzzle difficulty setting", "Difficulty")}{" "}
                    <select
                        value={difficulty}
                        onChange={(ev) => {
                            setDifficulty(ev.target.value as EndlessDifficulty);
                            onLoad();
                        }}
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
                {status === "sign-in" ? (
                    <>
                        <Link className="btn primary" to="/sign-in#/puzzles/endless">
                            {pgettext("This is the text on a `login` button", "Sign In")}
                        </Link>
                        <Link className="btn" to="/register#/puzzles/endless">
                            {pgettext("Sign up for an account", "Register")}
                        </Link>
                    </>
                ) : (
                    <button onClick={onLoad} disabled={busy}>
                        {status === "missing"
                            ? _("Next")
                            : pgettext("Endless puzzles: load a puzzle again", "Try again")}
                    </button>
                )}
                <Link to="/puzzles">{pgettext("Link to the puzzle list", "Back to puzzles")}</Link>
            </div>
        </div>
    );
}

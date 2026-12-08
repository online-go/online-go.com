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
import {
    decodeMoves,
    encodeMoves,
    GobanBounds,
    GobanRendererConfig,
    MoveTree,
    PlayerColor,
    PuzzleConfig,
} from "goban";
import { interpolate, pgettext } from "@/lib/translate";
import { dup, errorAlerter } from "@/lib/misc";
import * as preferences from "@/lib/preferences";
import { rank_deviation, rankString, rating_to_rank } from "@/lib/rank_utils";
import { sfx } from "@/lib/sfx";
import { toast } from "@/lib/toast";
import { GobanController } from "@/lib/GobanController";
import { GobanView } from "@/components/GobanView";
import {
    DIFFICULTIES,
    difficultyLabel,
    EndlessBoard,
    EndlessDifficulty,
    EndlessPuzzle,
    fetchNext,
    finishAttempt,
    ResultResponse,
    splitContent,
} from "@/lib/endless_puzzles";
import { PuzzleTransform, TransformSettings } from "@/views/Puzzle/PuzzleTransform";
import { EndlessPuzzleGoal } from "./EndlessPuzzleGoal";
import { EndlessPuzzleResult } from "./EndlessPuzzleResult";
import "./EndlessPuzzles.css";

/** The attempt in progress. */
interface Current {
    puzzle: EndlessPuzzle;
    /** Null for anonymous players. */
    attemptId: number | null;
    transform: TransformSettings;
    /** The puzzle, marks and crop as shown, with the transform applied. */
    board: EndlessBoard;
    /** Set once the result has been sent; play after that is not rated. */
    finished: boolean;
}

/** The player's puzzle rank, and its uncertainty in ranks. */
interface Standing {
    rank: number;
    deviation: number;
}

type Phase = "loading" | "empty" | "error" | "playing" | "submitting" | "finished";

function randomTransform(): TransformSettings {
    const position = preferences.get("puzzle.randomize.transform");
    const color = preferences.get("puzzle.randomize.color");
    return new TransformSettings(
        color && Math.random() > 0.5,
        position && Math.random() > 0.5,
        position && Math.random() > 0.5,
        position && Math.random() > 0.5,
    );
}

function transformPacked(
    transform: PuzzleTransform,
    puzzle: PuzzleConfig,
    moves: string,
    width: number,
    height: number,
): string {
    return encodeMoves(
        transform.transformCoordinates(puzzle, decodeMoves(moves, width, height), width, height),
    );
}

/** Maps the served crop onto the board as shown. */
function transformBounds(
    transform: PuzzleTransform,
    puzzle: PuzzleConfig,
    bounds: GobanBounds,
    width: number,
    height: number,
): GobanBounds {
    const a = { x: bounds.left, y: bounds.top };
    const b = { x: bounds.right, y: bounds.bottom };
    transform.transformCoordinate(puzzle, a, width, height);
    transform.transformCoordinate(puzzle, b, width, height);
    return {
        left: Math.min(a.x, b.x),
        right: Math.max(a.x, b.x),
        top: Math.min(a.y, b.y),
        bottom: Math.max(a.y, b.y),
    };
}

function colorOnScreen(current: Current): PlayerColor {
    const served = current.puzzle.content.initial_player;
    if (!current.transform.transform_color) {
        return served;
    }
    return served === "black" ? "white" : "black";
}

/** The served puzzle, its marks and its crop, as shown with the transform applied. */
function transformedBoard(puzzle: EndlessPuzzle, settings: TransformSettings): EndlessBoard {
    const { width, height } = puzzle.content;
    const board = splitContent(puzzle.content);
    const transform = new PuzzleTransform(settings);
    transform.transformPuzzle(board.puzzle);
    const marks: EndlessBoard["marks"] = {};
    for (const [mark, moves] of Object.entries(board.marks)) {
        marks[mark as keyof EndlessBoard["marks"]] = transformPacked(
            transform,
            board.puzzle,
            moves,
            width,
            height,
        );
    }
    return {
        puzzle: board.puzzle,
        marks,
        bounds:
            board.bounds && transformBounds(transform, board.puzzle, board.bounds, width, height),
    };
}

function gobanConfig(board: EndlessBoard, board_div: HTMLDivElement): GobanRendererConfig {
    const label_position = preferences.get("label-positioning-puzzles");
    return {
        draw_top_labels: label_position === "all" || label_position.indexOf("top") >= 0,
        draw_left_labels: label_position === "all" || label_position.indexOf("left") >= 0,
        draw_right_labels: label_position === "all" || label_position.indexOf("right") >= 0,
        draw_bottom_labels: label_position === "all" || label_position.indexOf("bottom") >= 0,
        player_id: 0,
        server_socket: undefined,
        square_size: 4,
        puzzle_player_move_mode: "free",
        ...dup(board.puzzle),
        board_div,
        interactive: true,
        mode: "puzzle",
        puzzle_opponent_move_mode: "automatic",
        getPuzzlePlacementSetting: () => ({ mode: "play" }),
        bounds: preferences.get("puzzle.zoom") ? board.bounds : undefined,
        marks: { ...board.marks },
    };
}

function toStanding(rating: number, deviation: number): Standing {
    return { rank: rating_to_rank(rating), deviation: rank_deviation(rating, deviation) };
}

function createGobanDiv(): HTMLDivElement {
    const div = document.createElement("div");
    div.className = "Goban";
    return div;
}

export function EndlessPuzzles(): React.ReactElement {
    const [difficulty, setDifficulty] = preferences.usePreference("endless-puzzles.difficulty");
    const [phase, setPhase] = React.useState<Phase>("loading");
    const [current, setCurrent] = React.useState<Current | null>(null);
    const [result, setResult] = React.useState<ResultResponse | null>(null);
    const [standing, setStanding] = React.useState<Standing | null>(null);
    const [loadingNext, setLoadingNext] = React.useState(false);
    const [hintsOn, setHintsOn] = React.useState(false);
    const [feedback, setFeedback] = React.useState<"correct" | "wrong" | null>(null);
    const [, forceRender] = React.useReducer((x: number) => x + 1, 0);

    const gobanDivRef = React.useRef<HTMLDivElement | null>(null);
    if (!gobanDivRef.current) {
        gobanDivRef.current = createGobanDiv();
    }
    const controllerRef = React.useRef<GobanController | null>(null);
    const currentRef = React.useRef<Current | null>(null);
    /** Bumped by every load and on unmount, so that late responses are dropped. */
    const loadTokenRef = React.useRef(0);
    const lastMoveNumberRef = React.useRef(0);
    const loadNextRef = React.useRef<() => void>(() => undefined);

    const destroyBoard = React.useCallback(() => {
        controllerRef.current?.destroy();
        controllerRef.current = null;
    }, []);

    const finish = React.useCallback((solved: boolean, hintUsed: boolean) => {
        const cur = currentRef.current;
        const goban = controllerRef.current?.goban;
        if (!cur || cur.finished || !goban) {
            return;
        }
        cur.finished = true;
        setPhase("submitting");
        const token = loadTokenRef.current;
        finishAttempt({
            attemptId: cur.attemptId,
            puzzle: cur.puzzle,
            moves: goban.engine.cur_move.getMoveStringToThisPoint(),
            transform: cur.transform,
            solved,
            hintUsed,
        })
            .then((response) => {
                if (token !== loadTokenRef.current) {
                    return;
                }
                if (response.outcome === "void") {
                    toast(
                        <div>
                            {pgettext(
                                "Endless puzzles: the puzzle changed while the player solved it",
                                "This puzzle was changed or removed, so it does not count. Here is a new one.",
                            )}
                        </div>,
                        5000,
                    );
                    loadNextRef.current();
                    return;
                }
                setResult(response);
                setPhase("finished");
            })
            .catch((err: unknown) => {
                if (token !== loadTokenRef.current) {
                    return;
                }
                errorAlerter(err);
                setResult(null);
                setPhase("finished");
            });
    }, []);

    const removeHints = React.useCallback(() => {
        const goban = controllerRef.current?.goban;
        if (goban) {
            goban.engine.cur_move.branches.forEach((branch) =>
                goban.deleteCustomMark(branch.x, branch.y, "hint", true),
            );
        }
        setHintsOn(false);
    }, []);

    const onUpdate = React.useCallback(() => {
        removeHints();
        forceRender();
    }, [removeHints]);

    const onCorrectAnswer = React.useCallback(() => {
        if (preferences.get("puzzle.sound")) {
            sfx.play("tutorial-pass");
        }
        if (currentRef.current?.finished) {
            setFeedback("correct");
        } else {
            finish(true, false);
        }
    }, [finish]);

    const onWrongAnswer = React.useCallback(() => {
        if (preferences.get("puzzle.sound")) {
            sfx.play("tutorial-fail");
        }
        if (currentRef.current?.finished) {
            setFeedback("wrong");
        } else {
            finish(false, false);
        }
    }, [finish]);

    const onCurMove = React.useCallback((move: MoveTree) => {
        if (move.move_number < lastMoveNumberRef.current) {
            setFeedback(null);
        }
        lastMoveNumberRef.current = move.move_number;

        // goban keeps marks per move, so the group marks are put on every move shown.
        const goban = controllerRef.current?.goban;
        const cur = currentRef.current;
        if (goban && cur) {
            const { width, height } = cur.puzzle.content;
            for (const mark of ["triangle", "square"] as const) {
                for (const { x, y } of decodeMoves(cur.board.marks[mark] ?? "", width, height)) {
                    goban.setCustomMark(x, y, mark, true);
                }
            }
        }
    }, []);

    const buildBoard = React.useCallback(
        (cur: Current) => {
            destroyBoard();
            const div = gobanDivRef.current!;
            while (div.firstChild) {
                div.removeChild(div.firstChild);
            }
            const controller = new GobanController(gobanConfig(cur.board, div));
            controllerRef.current = controller;
            const goban = controller.goban;
            goban.setMode("puzzle");
            goban.on("update", onUpdate);
            goban.on("puzzle-correct-answer", onCorrectAnswer);
            goban.on("puzzle-wrong-answer", onWrongAnswer);
            lastMoveNumberRef.current = goban.engine.cur_move.move_number;
            goban.on("cur_move", onCurMove);
        },
        [destroyBoard, onUpdate, onCorrectAnswer, onWrongAnswer, onCurMove],
    );

    const loadNext = React.useCallback(() => {
        const token = ++loadTokenRef.current;
        setLoadingNext(true);
        fetchNext(preferences.get("endless-puzzles.difficulty"))
            .then((response) => {
                if (token !== loadTokenRef.current) {
                    return;
                }
                setLoadingNext(false);
                setResult(null);
                setHintsOn(false);
                setFeedback(null);
                if (!response.puzzle) {
                    destroyBoard();
                    currentRef.current = null;
                    setCurrent(null);
                    setPhase("empty");
                    return;
                }
                const transform = randomTransform();
                const cur: Current = {
                    puzzle: response.puzzle,
                    attemptId: response.attempt_id,
                    transform,
                    board: transformedBoard(response.puzzle, transform),
                    finished: false,
                };
                currentRef.current = cur;
                buildBoard(cur);
                setCurrent(cur);
                setPhase("playing");
                setStanding(toStanding(response.rating, response.deviation));
            })
            .catch((err: unknown) => {
                if (token !== loadTokenRef.current) {
                    return;
                }
                setLoadingNext(false);
                errorAlerter(err);
                if (!currentRef.current) {
                    setPhase("error");
                } else {
                    // After a void result the old board is still up; offer Next again.
                    setPhase((p) => (p === "submitting" ? "finished" : p));
                }
            });
    }, [buildBoard, destroyBoard]);
    loadNextRef.current = loadNext;

    React.useEffect(() => {
        window.document.title = pgettext("Page title", "Endless puzzles");
        loadNext();
        return () => {
            loadTokenRef.current++;
            destroyBoard();
        };
    }, [loadNext, destroyBoard]);

    const showHint = React.useCallback(() => {
        const goban = controllerRef.current?.goban;
        if (!goban) {
            return;
        }
        if (hintsOn) {
            removeHints();
            return;
        }
        if (goban.engine.cur_move.correct_answer) {
            return;
        }
        goban.engine.cur_move.findBranchesWithCorrectAnswer().forEach((branch) => {
            goban.setCustomMark(branch.x, branch.y, "hint", true);
        });
        setHintsOn(true);
        finish(false, true);
    }, [hintsOn, removeHints, finish]);

    const resetBoard = React.useCallback(() => {
        if (currentRef.current) {
            buildBoard(currentRef.current);
            setHintsOn(false);
            setFeedback(null);
        }
    }, [buildBoard]);

    const changeDifficulty = (ev: React.ChangeEvent<HTMLSelectElement>) => {
        setDifficulty(ev.target.value as EndlessDifficulty);
        if (phase === "empty" || phase === "error") {
            loadNext();
        }
    };

    const difficultySelect = (
        <label className="difficulty">
            {pgettext("Endless puzzle difficulty setting", "Difficulty")}{" "}
            <select value={difficulty} onChange={changeDifficulty}>
                {DIFFICULTIES.map((d) => (
                    <option key={d} value={d}>
                        {difficultyLabel(d)}
                    </option>
                ))}
            </select>
        </label>
    );

    const controller = controllerRef.current;

    if (phase === "empty" || phase === "error" || !controller || !current) {
        if (phase === "loading") {
            return <div className="EndlessPuzzles-page" />;
        }
        return (
            <div className="EndlessPuzzles-page">
                <h2>{pgettext("Page title", "Endless puzzles")}</h2>
                <p>
                    {phase === "empty"
                        ? pgettext(
                              "Endless puzzles: no puzzle can be served",
                              "No puzzles available right now",
                          )
                        : pgettext(
                              "Endless puzzles: loading failed",
                              "The puzzle could not be loaded.",
                          )}
                </p>
                {difficultySelect}
                <div className="actions">
                    <button onClick={loadNext} disabled={loadingNext}>
                        {pgettext("Endless puzzles: load a puzzle again", "Try again")}
                    </button>
                    <Link to="/puzzles">
                        {pgettext("Link to the puzzle list", "Back to puzzles")}
                    </Link>
                </div>
            </div>
        );
    }

    const finished = phase === "finished";

    return (
        <GobanView controller={controller} className="EndlessPuzzles" hideSlider={!finished}>
            <GobanView.Tab id="endless-puzzle-controls" type="always">
                <div className="endless-puzzle-top">
                    <EndlessPuzzleGoal
                        goal={current.puzzle.content.goal}
                        color={colorOnScreen(current)}
                    />
                    {phase === "submitting" && (
                        <div className="submitting">
                            {pgettext(
                                "Endless puzzles: the result is being sent",
                                "Recording your result...",
                            )}
                        </div>
                    )}
                    {finished && (
                        <EndlessPuzzleResult
                            key={current.puzzle.id}
                            result={result}
                            attemptId={current.attemptId}
                            puzzleId={current.puzzle.id}
                            loadingNext={loadingNext}
                            onNext={loadNext}
                        />
                    )}
                    {finished && feedback && (
                        <div className={"feedback " + feedback}>
                            {feedback === "correct"
                                ? pgettext("Endless puzzles: an unrated try was right", "Correct")
                                : pgettext(
                                      "Endless puzzles: an unrated try was wrong",
                                      "Incorrect",
                                  )}
                        </div>
                    )}
                </div>
                <div className="endless-puzzle-bottom">
                    {!finished && standing && (
                        <div className="standing">
                            {interpolate(
                                pgettext(
                                    "Endless puzzles: rank and uncertainty in ranks",
                                    "Your puzzle rank: %s ± %s",
                                ),
                                [rankString(standing.rank, true), standing.deviation.toFixed(1)],
                            )}
                        </div>
                    )}
                    {difficultySelect}
                </div>
            </GobanView.Tab>

            <GobanView.Tab
                id="endless-puzzle-hint"
                icon="lightbulb-o"
                type="action"
                align="center"
                title={
                    finished
                        ? pgettext("Receive a puzzle hint", "Hint")
                        : pgettext(
                              "Receive an endless puzzle hint, which counts as not solved",
                              "Hint (counts as not solved)",
                          )
                }
                active={hintsOn}
                onClick={showHint}
            />

            {finished && (
                <GobanView.Tab
                    id="endless-puzzle-reset"
                    icon="refresh"
                    type="action"
                    align="right"
                    title={pgettext("Reset the puzzle to its starting position", "Reset")}
                    onClick={resetBoard}
                />
            )}
        </GobanView>
    );
}

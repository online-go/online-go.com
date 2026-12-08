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
import { rank_deviation, rank_to_rating, rankString, rating_to_rank } from "@/lib/rank_utils";
import { sfx } from "@/lib/sfx";
import { toast } from "@/lib/toast";
import { GobanController } from "@/lib/GobanController";
import { GobanView } from "@/components/GobanView";
import {
    EndlessDifficulty,
    EndlessPuzzle,
    EndlessPuzzleContent,
    fetchNext,
    finishAttempt,
    getAnonymousRating,
    MoveTransform,
    ResultResponse,
} from "@/lib/endless_puzzles";
import { PuzzleTransform, TransformSettings } from "@/views/Puzzle/PuzzleTransform";
import { EndlessPuzzleGoal } from "./EndlessPuzzleGoal";
import { EndlessPuzzleResult } from "./EndlessPuzzleResult";
import "./EndlessPuzzles.css";

interface BoardTransform extends MoveTransform {
    swapColors: boolean;
}

interface Current {
    puzzle: EndlessPuzzle;
    /** Null for anonymous players. */
    attemptId: number | null | undefined;
    transform: BoardTransform;
}

/** The player's puzzle rank, and its uncertainty in ranks when it is known. */
interface Standing {
    rank: number;
    deviation?: number;
}

type Phase = "loading" | "empty" | "error" | "playing" | "submitting" | "finished";

function randomTransform(): BoardTransform {
    const position = preferences.get("puzzle.randomize.transform");
    const color = preferences.get("puzzle.randomize.color");
    return {
        transpose: position && Math.random() > 0.5,
        flipH: position && Math.random() > 0.5,
        flipV: position && Math.random() > 0.5,
        swapColors: color && Math.random() > 0.5,
    };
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
    const served = current.puzzle.content.initial_player ?? "black";
    if (!current.transform.swapColors) {
        return served;
    }
    return served === "black" ? "white" : "black";
}

function gobanConfig(current: Current, board_div: HTMLDivElement): GobanRendererConfig {
    const content: EndlessPuzzleContent = dup(current.puzzle.content);
    const {
        goal: _goal,
        target,
        rival: _rival,
        bounds,
        region: _region,
        last_move,
        ...served
    } = content;
    served.initial_player = served.initial_player ?? "black";
    served.initial_state = served.initial_state ?? { black: "", white: "" };
    const width = served.width ?? 19;
    const height = served.height ?? 19;

    const { transpose, flipH, flipV, swapColors } = current.transform;
    const transform = new PuzzleTransform(
        new TransformSettings(swapColors, flipH, transpose, flipV),
    );
    transform.transformPuzzle(served);

    const marks: { [mark: string]: string } = {};
    if (target) {
        marks.triangle = transformPacked(transform, served, target, width, height);
    }
    if (last_move) {
        marks.circle = transformPacked(transform, served, last_move, width, height);
    }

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
        ...served,
        board_div,
        interactive: true,
        mode: "puzzle",
        puzzle_opponent_move_mode: "automatic",
        getPuzzlePlacementSetting: () => ({ mode: "play" }),
        bounds:
            bounds && preferences.get("puzzle.zoom")
                ? transformBounds(transform, served, bounds, width, height)
                : undefined,
        marks,
    };
}

function anonymousStanding(): Standing {
    const { rating, deviation } = getAnonymousRating();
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
    /** Set once the attempt's result has been sent; play after that is not rated. */
    const finishedRef = React.useRef(false);
    /** Bumped by every load and on unmount, so that late responses are dropped. */
    const loadTokenRef = React.useRef(0);
    const lastMoveNumberRef = React.useRef(0);
    const loadNextRef = React.useRef<() => void>(() => undefined);
    /** Packed coordinates of the target stones on the board as shown. */
    const targetRef = React.useRef("");

    const destroyBoard = React.useCallback(() => {
        controllerRef.current?.destroy();
        controllerRef.current = null;
    }, []);

    const finish = React.useCallback((solved: boolean, hintUsed: boolean) => {
        const cur = currentRef.current;
        const goban = controllerRef.current?.goban;
        if (finishedRef.current || !cur || !goban) {
            return;
        }
        finishedRef.current = true;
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
        if (finishedRef.current) {
            setFeedback("correct");
        } else {
            finish(true, false);
        }
    }, [finish]);

    const onWrongAnswer = React.useCallback(() => {
        if (preferences.get("puzzle.sound")) {
            sfx.play("tutorial-fail");
        }
        if (finishedRef.current) {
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

        // goban keeps marks per move, so the target marks are put on every move shown.
        const goban = controllerRef.current?.goban;
        if (goban && targetRef.current) {
            for (const { x, y } of goban.engine.decodeMoves(targetRef.current)) {
                goban.setCustomMark(x, y, "triangle", true);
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
            const config = gobanConfig(cur, div);
            targetRef.current = config.marks?.triangle ?? "";
            const controller = new GobanController(config);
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
                const cur: Current = {
                    puzzle: response.puzzle,
                    attemptId: response.attempt_id,
                    transform: randomTransform(),
                };
                currentRef.current = cur;
                finishedRef.current = false;
                buildBoard(cur);
                setCurrent(cur);
                setPhase("playing");
                if (response.rank !== undefined) {
                    setStanding({
                        rank: response.rank,
                        deviation:
                            response.deviation !== undefined
                                ? rank_deviation(rank_to_rating(response.rank), response.deviation)
                                : undefined,
                    });
                } else {
                    setStanding(anonymousStanding());
                }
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
                <option value="easier">{pgettext("Endless puzzle difficulty", "Easier")}</option>
                <option value="normal">{pgettext("Endless puzzle difficulty", "Normal")}</option>
                <option value="harder">{pgettext("Endless puzzle difficulty", "Harder")}</option>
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
                            {standing.deviation !== undefined
                                ? interpolate(
                                      pgettext(
                                          "Endless puzzles: rank and uncertainty in ranks",
                                          "Your puzzle rank: %s ± %s",
                                      ),
                                      [
                                          rankString(standing.rank, true),
                                          standing.deviation.toFixed(1),
                                      ],
                                  )
                                : interpolate(
                                      pgettext("Endless puzzles: rank", "Your puzzle rank: %s"),
                                      [rankString(standing.rank, true)],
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

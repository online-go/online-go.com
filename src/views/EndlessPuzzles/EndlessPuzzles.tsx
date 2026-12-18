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
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { GobanBounds, GobanEngine, JGOFNumericPlayerColor, LabelPosition, MoveTree } from "goban";
import { _, interpolate, moment, pgettext } from "@/lib/translate";
import { errorAlerter } from "@/lib/misc";
import * as preferences from "@/lib/preferences";
import { useIsTouchOnlyDevice, useUser } from "@/lib/hooks";
import { canModerateEndlessPuzzles } from "@/lib/moderation";
import { toast } from "@/lib/toast";
import { GobanController } from "@/lib/GobanController";
import { GobanView } from "@/components/GobanView";
import { KBShortcut } from "@/components/KBShortcut";
import { Resizable } from "@/components/Resizable";
import {
    EndlessPuzzleReportContext,
    EndlessPuzzleReportMove,
    openReport,
} from "@/components/Report";
import {
    AttemptFinish,
    BonusResponse,
    DIFFICULTIES,
    difficultyLabel,
    EndlessBoard,
    EndlessCasualReason,
    EndlessDifficulty,
    EndlessModerationDetail,
    EndlessPuzzle,
    EndlessStats,
    fetchModerationDetail,
    fetchNext,
    fetchPuzzle,
    finishAttempt,
    NextResponse,
    postRating,
    postRetry,
    ResultResponse,
    retryPosition,
    RetrySolve,
} from "@/lib/endless_puzzles";
import { randomTransformFlags, TransformSettings } from "@/views/Puzzle/PuzzleTransform";
import { clearHintMarks, playPuzzleSound, showHintMarks } from "@/views/Puzzle/puzzlePlay";
import { PuzzleControls } from "@/views/Puzzle/PuzzleControls";
import { PuzzleFeedback } from "@/views/Puzzle/PuzzleFeedback";
import { PuzzleRating } from "@/views/Puzzle/PuzzleRating";
import { PuzzleSettings, PuzzleSettingsChoice } from "@/views/Puzzle/PuzzleSettings";
import { EndlessExplore } from "./EndlessExplore";
import { EndlessPuzzleGoal } from "./EndlessPuzzleGoal";
import { EndlessModPanel } from "./EndlessModPanel";
import { EndlessPuzzleResult, Feedback } from "./EndlessPuzzleResult";
import { EndlessPuzzleStats } from "./EndlessPuzzleStats";
import { EndlessPuzzlesStatusPage } from "./EndlessPuzzlesStatusPage";
import {
    gobanConfig,
    groupHighlights,
    playMoves,
    puzzlePath,
    retransformMoves,
    transformedBoard,
} from "./endlessBoard";
import { wholeBoard } from "./ExploreAnalysis";
import { useExploreMode } from "./useExploreMode";
import { usePlayerStats } from "./usePlayerStats";
import "./EndlessPuzzles.css";

/** An attempt at a puzzle: the one shown. */
interface Attempt {
    puzzle: EndlessPuzzle;
    /** Null for anonymous players and in review mode. */
    attemptId: number | null;
    /**
     * The code that opens the puzzle, which a report names; null for a taster puzzle and in
     * review mode.
     */
    code: string | null;
    /**
     * The key in the address of the puzzle: the code, or the id for a puzzle a moderator opened
     * by its id. Null for a taster puzzle, which stays at the address of the page.
     */
    pathKey: string | null;
    /**
     * A moderator opened the puzzle from the moderator panel. Nothing is posted and no rating
     * changes.
     */
    review: boolean;
    /**
     * Why the attempt is not rated; null when it is. Set for a puzzle opened from a link,
     * other than the signed-in player's own open attempt.
     */
    casual: EndlessCasualReason | null;
    /** When the player last solved this puzzle before, as an ISO time; null when never. */
    solvedAt: string | null;
    /**
     * For a rated attempt, the time from when it was first served to when the page showed it;
     * null when the server did not send it.
     */
    servedElapsedMs: number | null;
    /** When the page showed the puzzle, as a `Date.now()` time. */
    shownAt: number;
    transform: TransformSettings;
    /** The puzzle, marks and crop as shown, with the transform applied. */
    board: EndlessBoard;
    /**
     * The answer sent as the result, once it is sent; play after that is not rated. It is
     * kept to send again when the server did not record it.
     */
    answer: AttemptFinish | null;
    /** The player reached a correct answer. This, or `hintShown`, lets them go to the next puzzle. */
    solved: boolean;
    /** The player saw a hint, the move tree or the AI analysis. */
    hintShown: boolean;
    /** The server recorded the attempt as a rated miss. */
    missed: boolean;
    /** The first correct line after a miss without help, until it is sent. */
    retry: RetrySolve | null;
    /** `retry` is sent. Cleared when sending it fails, so that a later solve can send again. */
    retrySent: boolean;
    /**
     * The AI analysis zoomed the board out to all of the board. It stays zoomed out until the
     * player tries the puzzle again.
     */
    zoomedOut: boolean;
}

type Transformation = "transform_x" | "transform_h" | "transform_v" | "transform_color";

/**
 * `missing`: there is no puzzle with the key of the link. `sign-in`: a signed-out visitor has
 * done the signed-out puzzles. `unsent`: the server did not record the answer; it can be
 * sent again.
 */
type Phase =
    | "loading"
    | "empty"
    | "missing"
    | "sign-in"
    | "error"
    | "playing"
    | "submitting"
    | "unsent"
    | "finished";

/** A signed-in player's totals before the server first sends them. */
const NO_STATS: EndlessStats = { points: 0, run: 0, best_run: 0, daily_solves: 0 };

/** A new attempt at `puzzle`, shown with `transform`. */
function newAttempt(
    puzzle: EndlessPuzzle,
    transform: TransformSettings,
    fields: Pick<
        Attempt,
        "attemptId" | "code" | "pathKey" | "review" | "casual" | "solvedAt" | "servedElapsedMs"
    >,
): Attempt {
    return {
        puzzle,
        transform,
        board: transformedBoard(puzzle, transform),
        answer: null,
        solved: false,
        hintShown: false,
        missed: false,
        retry: null,
        retrySent: false,
        zoomedOut: false,
        shownAt: Date.now(),
        ...fields,
    };
}

/** The time served with a rated attempt; null for other attempts and from an older server. */
function servedElapsed(response: NextResponse & { puzzle: EndlessPuzzle }): number | null {
    const { attempt_id, casual, elapsed_ms } = response;
    return attempt_id !== null && !casual && typeof elapsed_ms === "number" && elapsed_ms >= 0
        ? elapsed_ms
        : null;
}

/** The solving time up to now, by the clock on the wall, so time in a hidden tab counts. */
function solvingTime({ servedElapsedMs, shownAt }: Attempt): number | undefined {
    return servedElapsedMs === null
        ? undefined
        : Math.round(servedElapsedMs + Math.max(0, Date.now() - shownAt));
}

/** A correct line played now can earn the retry bonus, once the server records the miss. */
function canRetryForPoints(cur: Attempt): boolean {
    return (
        cur.attemptId !== null &&
        !cur.review &&
        cur.casual === null &&
        cur.answer !== null &&
        !cur.answer.solved &&
        !cur.answer.hintUsed &&
        !cur.hintShown &&
        !cur.retrySent
    );
}

/** Copy only the displayed path. A detached or incomplete path cannot identify a position. */
function viewedMoves(
    engine: GobanEngine,
    transform: EndlessPuzzleReportContext["transform"],
): EndlessPuzzleReportMove[] | undefined {
    const root = engine.move_tree;
    let node = engine.cur_move;
    if (!root || root.parent !== null || !node) {
        return undefined;
    }
    const { BLACK, WHITE } = JGOFNumericPlayerColor;
    const displayedBlack = transform.swap_colors ? WHITE : BLACK;
    const moves: EndlessPuzzleReportMove[] = [];
    while (node !== root) {
        if (
            !node.parent ||
            moves.length >= 361 ||
            (node.player !== BLACK && node.player !== WHITE)
        ) {
            return undefined;
        }
        let { x, y } = node;
        const color = node.player === displayedBlack ? "black" : "white";
        if (x !== -1 || y !== -1) {
            if (
                !Number.isInteger(x) ||
                !Number.isInteger(y) ||
                x < 0 ||
                y < 0 ||
                x >= engine.width ||
                y >= engine.height
            ) {
                return undefined;
            }
            if (transform.flip_y) {
                y = engine.height - 1 - y;
            }
            if (transform.flip_x) {
                x = engine.width - 1 - x;
            }
            if (transform.transpose) {
                [x, y] = [y, x];
            }
        }
        moves.push({ x, y, color });
        node = node.parent;
    }
    return moves.reverse();
}

function reportContext(cur: Attempt, engine: GobanEngine): EndlessPuzzleReportContext | undefined {
    const { attemptId } = cur;
    const { revision } = cur.puzzle;
    const transform = {
        transpose: cur.transform.transform_x,
        flip_x: cur.transform.transform_h,
        flip_y: cur.transform.transform_v,
        swap_colors: cur.transform.transform_color,
    };
    if (
        attemptId === null ||
        !Number.isSafeInteger(attemptId) ||
        attemptId <= 0 ||
        !Number.isSafeInteger(revision) ||
        revision <= 0 ||
        !Object.values(transform).every((flag) => typeof flag === "boolean")
    ) {
        return undefined;
    }
    const context: EndlessPuzzleReportContext = { attempt_id: attemptId, revision, transform };
    const moves = viewedMoves(engine, transform);
    if (moves) {
        context.viewed_moves = moves;
    }
    return context;
}

function hasErrorCode(err: unknown, code: string): boolean {
    return (
        typeof err === "object" &&
        err !== null &&
        (err as { error_code?: unknown }).error_code === code
    );
}

function createGobanDiv(): HTMLDivElement {
    const div = document.createElement("div");
    div.className = "Goban";
    return div;
}

export function EndlessPuzzles(): React.ReactElement {
    const user = useUser();
    const touchOnly = useIsTouchOnlyDevice();
    /** The code or id in the address, when the page was opened from a link to a puzzle. */
    const { puzzle_key } = useParams();
    const navigate = useNavigate();
    const navigateRef = React.useRef(navigate);
    navigateRef.current = navigate;
    const pathnameRef = React.useRef("");
    pathnameRef.current = useLocation().pathname;
    const canModerate = canModerateEndlessPuzzles(user);
    const [difficulty, setDifficulty] = preferences.usePreference("endless-puzzles.difficulty");
    const [zoom, setZoom] = preferences.usePreference("puzzle.zoom");
    const [highlightStyle, setHighlightStyle] = preferences.usePreference(
        "endless-puzzles.highlight-style",
    );
    const [highlightAlways, setHighlightAlways] = preferences.usePreference(
        "endless-puzzles.highlight-always",
    );
    /** With highlightAlways off: the player asked to see the marked stones, from the goal. */
    const [goalRevealed, setGoalRevealed] = React.useState(false);
    const [phase, setPhase] = React.useState<Phase>("loading");
    const [resultResponse, setResult] = React.useState<ResultResponse | null>(null);
    // A void reply explains why the board does not count, but gives no result for the controls.
    const result = resultResponse?.outcome === "void" ? null : resultResponse;
    const [loadingNext, setLoadingNext] = React.useState(false);
    const [hintsOn, setHintsOn] = React.useState(false);
    const [feedback, setFeedback] = React.useState<Feedback>(null);
    /** The player's stars for the puzzle; 0 when not rated. */
    const [stars, setStars] = React.useState(0);
    const [modOpen, setModOpen] = React.useState(false);
    /** The moderation detail of a puzzle; the panel uses it only while it is for the puzzle shown. */
    const [modDetail, setModDetail] = React.useState<EndlessModerationDetail | null>(null);
    const [treeShown, setTreeShown] = React.useState(false);
    const {
        ref: exploreRef,
        exploring,
        state: exploreState,
        start: startExploring,
        stop: stopExploring,
    } = useExploreMode();
    /** Review mode keeps the last rating and totals. */
    const {
        rating,
        stats,
        change: statsChange,
        setFromPuzzle,
        setFromResult,
        addBonus,
        setTotals,
        clearChange,
    } = usePlayerStats();
    const [, forceRender] = React.useReducer((x: number) => x + 1, 0);

    const gobanDivRef = React.useRef<HTMLDivElement | null>(null);
    if (!gobanDivRef.current) {
        gobanDivRef.current = createGobanDiv();
    }
    const controllerRef = React.useRef<GobanController | null>(null);
    const currentRef = React.useRef<Attempt | null>(null);
    /**
     * Bumped by every load and on unmount, so that late responses are dropped. A late result
     * is dropped when its attempt is no longer the one shown.
     */
    const loadTokenRef = React.useRef(0);
    /** The load token of the last load of the puzzle of the address. */
    const addressLoadRef = React.useRef(0);
    const lastMoveNumberRef = React.useRef(0);
    const loadNextRef = React.useRef<(replace?: boolean) => void>(() => undefined);
    /** The ids of the puzzles shown, the current one last, for the moderator panel's Back. */
    const historyRef = React.useRef<number[]>([]);
    /** The sign-in page at the end of the taster is shown, at the address of the page. */
    const tasterEndRef = React.useRef(false);
    const moveTreeContainerRef = React.useRef<HTMLElement | undefined>(undefined);

    const destroyBoard = React.useCallback(() => {
        stopExploring();
        controllerRef.current?.destroy();
        controllerRef.current = null;
    }, [stopExploring]);

    /**
     * Takes the reply to a retry or to stars on `cur`. When another puzzle is shown by now,
     * only the totals change.
     */
    const receiveBonus = React.useCallback(
        (cur: Attempt, response: BonusResponse) => {
            if (currentRef.current === cur) {
                addBonus(response);
            } else if (response.stats) {
                setTotals(response.stats);
            }
        },
        [addBonus, setTotals],
    );

    /**
     * Sends the retry of `cur`, when there is one and the miss is recorded. Help that the
     * player took while it waited rules it out. The player did not ask to send anything, so a
     * failure shows nothing.
     */
    const sendRetry = React.useCallback(
        (cur: Attempt) => {
            const { retry } = cur;
            if (!retry || !cur.missed || !canRetryForPoints(cur)) {
                return;
            }
            cur.retry = null;
            cur.retrySent = true;
            postRetry(retry)
                .then((response) => receiveBonus(cur, response))
                .catch((err: unknown) => {
                    cur.retrySent = hasErrorCode(err, "not_missed");
                });
        },
        [receiveBonus],
    );

    /**
     * Sends the answer of `cur` as its result. Explore mode and the next puzzle wait for the
     * server to record it. When it was recorded before, as when the reply to an earlier send
     * was lost, the result is not shown.
     */
    const sendAnswer = React.useCallback(
        (cur: Attempt) => {
            if (!cur.answer) {
                return;
            }
            setPhase("submitting");
            finishAttempt(cur.answer)
                .then((response) => {
                    cur.missed = response.outcome === "failed" && !response.casual;
                    sendRetry(cur);
                    if (currentRef.current !== cur) {
                        if (response.stats) {
                            setTotals(response.stats);
                        }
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
                        setResult(response);
                        setPhase("finished");
                        loadNextRef.current(true);
                        return;
                    }
                    if (cur.casual === null) {
                        setFromResult(response);
                    }
                    setResult(response);
                    setPhase("finished");
                })
                .catch((err: unknown) => {
                    if (currentRef.current !== cur) {
                        return;
                    }
                    if (hasErrorCode(err, "already_finished")) {
                        setResult(null);
                        setPhase("finished");
                        return;
                    }
                    errorAlerter(err);
                    setPhase("unsent");
                });
        },
        [sendRetry, setFromResult, setTotals],
    );

    const finish = React.useCallback(
        (solved: boolean, hintUsed: boolean) => {
            const cur = currentRef.current;
            const goban = controllerRef.current?.goban;
            if (!cur || cur.answer || !goban) {
                return;
            }
            cur.answer = {
                attemptId: cur.attemptId,
                puzzle: cur.puzzle,
                moves: goban.engine.cur_move.getMoveStringToThisPoint(),
                transform: cur.transform,
                solved,
                hintUsed,
                casual: cur.casual !== null,
                elapsedMs: solvingTime(cur),
            };
            if (cur.review) {
                setResult(null);
                setPhase("finished");
                return;
            }
            sendAnswer(cur);
        },
        [sendAnswer],
    );

    const removeHints = React.useCallback(() => {
        const goban = controllerRef.current?.goban;
        if (goban) {
            clearHintMarks(goban);
        }
        setHintsOn(false);
    }, []);

    const onUpdate = React.useCallback(() => {
        removeHints();
        forceRender();
    }, [removeHints]);

    const onCorrectAnswer = React.useCallback(() => {
        playPuzzleSound(true);
        const cur = currentRef.current;
        const goban = controllerRef.current?.goban;
        if (cur) {
            cur.solved = true;
        }
        setFeedback("correct");
        if (cur?.answer && cur.attemptId !== null && goban) {
            if (!cur.retry && canRetryForPoints(cur)) {
                cur.retry = {
                    attemptId: cur.attemptId,
                    puzzle: cur.puzzle,
                    moves: goban.engine.cur_move.getMoveStringToThisPoint(),
                    transform: cur.transform,
                };
            }
            sendRetry(cur);
            return;
        }
        finish(true, false);
    }, [finish, sendRetry]);

    const onWrongAnswer = React.useCallback(() => {
        playPuzzleSound(false);
        setFeedback("wrong");
        finish(false, false);
    }, [finish]);

    const onCurMove = React.useCallback((move: MoveTree) => {
        if (move.move_number < lastMoveNumberRef.current) {
            setFeedback(null);
        }
        lastMoveNumberRef.current = move.move_number;
    }, []);

    const buildBoard = React.useCallback(
        (cur: Attempt) => {
            destroyBoard();
            const div = gobanDivRef.current!;
            while (div.firstChild) {
                div.removeChild(div.firstChild);
            }
            const controller = new GobanController(
                gobanConfig(cur.board, div, moveTreeContainerRef.current, cur.zoomedOut),
            );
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

    const resetPuzzleState = React.useCallback(() => {
        setLoadingNext(false);
        setResult(null);
        setHintsOn(false);
        setFeedback(null);
        setStars(0);
        setGoalRevealed(false);
        clearChange();
    }, [clearChange]);

    /**
     * Shows a puzzle, and puts its key in the address. Going on from a puzzle shown to another
     * adds a history entry, so the browser's Back goes back to it. The first puzzle shown, and
     * a puzzle shown with `replace`, take the place of the entry instead.
     */
    const startPuzzle = React.useCallback(
        (cur: Attempt, replace = false) => {
            const shown = currentRef.current !== null;
            currentRef.current = cur;
            const path = puzzlePath(cur.pathKey);
            if (pathnameRef.current !== path) {
                void navigateRef.current(path, { replace: replace || !shown });
            }
            const history = historyRef.current;
            if (cur.puzzle.id !== undefined && history[history.length - 1] !== cur.puzzle.id) {
                history.push(cur.puzzle.id);
            }
            buildBoard(cur);
            setPhase("playing");
        },
        [buildBoard],
    );

    /**
     * Shows the puzzle of a `next` response, or says why there is none. With `replace`, the
     * puzzle takes the place of the history entry of the puzzle shown. A puzzle opened from
     * the address keeps its `routeKey` there; else the address gets the puzzle code.
     */
    const load = React.useCallback(
        (request: () => Promise<NextResponse>, replace = false, routeKey?: string) => {
            const token = ++loadTokenRef.current;
            if (routeKey !== undefined) {
                addressLoadRef.current = token;
            }
            setLoadingNext(true);
            request()
                .then((response) => {
                    if (token !== loadTokenRef.current) {
                        return;
                    }
                    resetPuzzleState();
                    tasterEndRef.current = false;
                    // Seeing the tree of a rated attempt counts as a hint, so it starts hidden.
                    setTreeShown(false);
                    if (!response.puzzle) {
                        destroyBoard();
                        currentRef.current = null;
                        if (response.sign_in_required) {
                            tasterEndRef.current = true;
                            const path = puzzlePath(null);
                            if (pathnameRef.current !== path) {
                                void navigateRef.current(path, { replace: true });
                            }
                            setPhase("sign-in");
                        } else {
                            setPhase("empty");
                        }
                        return;
                    }
                    setFromPuzzle(response);
                    const transform = Object.assign(
                        new TransformSettings(),
                        randomTransformFlags(),
                    );
                    startPuzzle(
                        newAttempt(response.puzzle, transform, {
                            attemptId: response.attempt_id,
                            code: response.code,
                            pathKey: routeKey ?? response.code,
                            review: false,
                            casual: response.casual ?? null,
                            solvedAt: response.solved_at ?? null,
                            servedElapsedMs: servedElapsed(response),
                        }),
                        replace,
                    );
                })
                .catch((err: unknown) => {
                    if (token !== loadTokenRef.current) {
                        return;
                    }
                    setLoadingNext(false);
                    if (hasErrorCode(err, "not_found")) {
                        destroyBoard();
                        currentRef.current = null;
                        setPhase("missing");
                        return;
                    }
                    errorAlerter(err);
                    if (!currentRef.current) {
                        setPhase("error");
                    } else {
                        // The old board is still up, for example after a void result or a
                        // browser Back: put its key back in the address, and offer Next again.
                        const path = puzzlePath(currentRef.current.pathKey);
                        if (pathnameRef.current !== path) {
                            void navigateRef.current(path, { replace: true });
                        }
                    }
                });
        },
        [resetPuzzleState, setFromPuzzle, startPuzzle, destroyBoard],
    );

    /** Shows the next puzzle. With `replace`, it takes the place of the puzzle shown in the history. */
    const loadNext = React.useCallback(
        (replace = false) =>
            load(() => fetchNext(preferences.get("endless-puzzles.difficulty")), replace),
        [load],
    );
    loadNextRef.current = loadNext;

    const loadPuzzle = React.useCallback(
        (key: string) => load(() => fetchPuzzle(key), false, key),
        [load],
    );

    /** Opens a puzzle in review mode. `back` drops the current puzzle from the history. */
    const openReview = React.useCallback(
        (puzzleId: number, back = false) => {
            const token = ++loadTokenRef.current;
            setLoadingNext(true);
            fetchModerationDetail(puzzleId)
                .then((detail) => {
                    if (token !== loadTokenRef.current) {
                        return;
                    }
                    resetPuzzleState();
                    setModDetail(detail);
                    if (back) {
                        historyRef.current.pop();
                    }
                    const puzzle: EndlessPuzzle = {
                        id: detail.id,
                        revision: 0,
                        content: detail.content,
                        rating: detail.rating,
                        deviation: detail.deviation,
                        stars_average: detail.stars_average,
                    };
                    // Shown as stored, the same as on the moderator page.
                    startPuzzle(
                        newAttempt(puzzle, new TransformSettings(), {
                            attemptId: null,
                            code: null,
                            pathKey: String(detail.id),
                            review: true,
                            casual: null,
                            solvedAt: null,
                            servedElapsedMs: null,
                        }),
                    );
                })
                .catch((err: unknown) => {
                    if (token !== loadTokenRef.current) {
                        return;
                    }
                    setLoadingNext(false);
                    errorAlerter(err);
                });
        },
        [resetPuzzleState, startPuzzle],
    );

    const reviewPrevious = () => {
        const history = historyRef.current;
        if (history.length >= 2) {
            openReview(history[history.length - 2], true);
        }
    };

    const shownPuzzleId = currentRef.current?.puzzle.id;
    React.useEffect(() => {
        if (!modOpen || shownPuzzleId === undefined || modDetail?.id === shownPuzzleId) {
            return;
        }
        let cancelled = false;
        fetchModerationDetail(shownPuzzleId)
            .then((detail) => {
                if (!cancelled) {
                    setModDetail(detail);
                }
            })
            .catch((err: unknown) => {
                if (!cancelled) {
                    errorAlerter(err);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [modOpen, shownPuzzleId, modDetail?.id]);

    const setMoveTreeContainer = React.useCallback((resizable: Resizable | null) => {
        moveTreeContainerRef.current = resizable?.div ?? undefined;
        controllerRef.current?.goban.setMoveTreeContainer(moveTreeContainerRef.current ?? null);
    }, []);

    /** Keeps the marked stones on the board in step with the settings and the goal. */
    const shownController = controllerRef.current;
    React.useEffect(() => {
        const cur = currentRef.current;
        if (shownController && cur) {
            shownController.goban.setGroupHighlights(
                groupHighlights(cur.board, highlightStyle, highlightAlways || goalRevealed),
            );
        }
    }, [shownController, highlightStyle, highlightAlways, goalRevealed]);

    /**
     * After a wrong answer the board takes no moves, until the player goes back (Try again,
     * Reset, or a move back in the tree) or starts explore mode.
     */
    const boardLocked = feedback === "wrong" && !exploring;
    React.useEffect(() => {
        const div = gobanDivRef.current;
        if (!boardLocked || !shownController || !div) {
            return;
        }
        div.classList.add("locked");
        shownController.goban.disableStonePlacement();
        return () => {
            div.classList.remove("locked");
            if (controllerRef.current === shownController) {
                shownController.goban.updateTitleAndStonePlacement();
            }
        };
    }, [boardLocked, shownController]);

    React.useEffect(() => {
        window.document.title = pgettext("Page title", "Endless puzzles");
        return () => {
            loadTokenRef.current++;
            currentRef.current = null;
            destroyBoard();
        };
    }, [destroyBoard]);

    /**
     * Loads the puzzle of the address when it is not the one shown. When the address names
     * the puzzle shown again, as after the browser's Back then Forward, the load of the
     * address before it is canceled. Without a key in the address, the page plays on from /next, or
     * puts the key of the puzzle shown back. The sign-in page at the end of the taster stays.
     */
    React.useEffect(() => {
        const shown = currentRef.current;
        if (puzzle_key === undefined) {
            if (!shown) {
                if (!tasterEndRef.current) {
                    loadNext();
                }
            } else if (shown.pathKey !== null) {
                void navigate(puzzlePath(shown.pathKey), { replace: true });
            }
        } else if (puzzle_key !== shown?.pathKey) {
            loadPuzzle(puzzle_key);
        } else if (addressLoadRef.current === loadTokenRef.current) {
            loadTokenRef.current++;
            setLoadingNext(false);
        }
    }, [puzzle_key, loadNext, loadPuzzle, navigate]);

    const showHint = React.useCallback(() => {
        const goban = controllerRef.current?.goban;
        if (!goban) {
            return;
        }
        if (hintsOn) {
            removeHints();
        } else if (showHintMarks(goban)) {
            if (currentRef.current) {
                currentRef.current.hintShown = true;
            }
            setHintsOn(true);
            finish(false, true);
        }
    }, [hintsOn, removeHints, finish]);

    const resetBoard = React.useCallback(() => {
        if (currentRef.current) {
            currentRef.current.zoomedOut = false;
            buildBoard(currentRef.current);
            setHintsOn(false);
            setFeedback(null);
            forceRender();
        }
    }, [buildBoard]);

    /**
     * Leaves explore mode, back to the position and banner it started from. The board is
     * built again from the puzzle, so the moves played while exploring leave its move tree,
     * where the puzzle could play them as replies. The new board shows the zoomed area when
     * zoom is on, unless the AI analysis zoomed out.
     */
    const leaveExploring = React.useCallback(() => {
        const exploringFrom = exploreRef.current;
        const cur = currentRef.current;
        if (!exploringFrom || !cur || !controllerRef.current) {
            stopExploring();
            return;
        }
        const from = exploringFrom.from.getMoveStringToThisPoint();
        buildBoard(cur);
        const goban = controllerRef.current?.goban;
        if (goban) {
            playMoves(goban, from);
        }
        setHintsOn(false);
        setFeedback(exploringFrom.feedback);
        forceRender();
    }, [exploreRef, stopExploring, buildBoard]);

    /**
     * After a wrong answer, goes back to the position just before the wrong move, so the player
     * tries that move again. When there is no such position, the puzzle starts over. In explore
     * mode, it leaves explore mode first, so the AI analysis stops. A board the AI analysis
     * zoomed out zooms back in.
     */
    const tryAgain = React.useCallback(() => {
        const cur = currentRef.current;
        const zoomedOut = !!cur?.zoomedOut;
        if (cur) {
            cur.zoomedOut = false;
        }
        if (exploreRef.current) {
            leaveExploring();
        } else if (zoomedOut && zoom && cur?.board.bounds) {
            controllerRef.current?.goban.setBounds(cur.board.bounds);
        }
        const goban = controllerRef.current?.goban;
        const target = goban ? retryPosition(goban.engine.cur_move) : null;
        if (!goban || !target) {
            resetBoard();
            return;
        }
        removeHints();
        setFeedback(null);
        while (goban.engine.cur_move !== target && goban.engine.cur_move.parent) {
            goban.showPrevious();
        }
        forceRender();
    }, [exploreRef, resetBoard, removeHints, leaveExploring, zoom]);

    /** Goes back to the start; explore mode stays on. */
    const resetPosition = React.useCallback(() => {
        if (exploreRef.current) {
            setFeedback(null);
            controllerRef.current?.goban.showFirst();
        } else {
            resetBoard();
        }
    }, [exploreRef, resetBoard]);

    const undo = React.useCallback(() => {
        setFeedback(null);
        controllerRef.current?.goban.showPrevious();
    }, []);

    const toggleTree = (shown: boolean) => {
        setTreeShown(shown);
        const cur = currentRef.current;
        if (shown && cur && cur.attemptId !== null && !cur.review) {
            cur.hintShown = true;
            finish(false, true);
            forceRender();
        }
    };

    const toggleModPanel = (open: boolean) => {
        setModOpen(open);
        if (!open) {
            setTreeShown(false);
        }
    };

    const canMoveOn = (cur: Attempt | null): boolean =>
        phase === "finished" && !!cur && (cur.solved || cur.hintShown || result === null);

    /**
     * In review mode, and on a puzzle that is not rated, the player can go back to normal
     * play at any time.
     */
    const canLeave = (cur: Attempt | null): boolean =>
        canMoveOn(cur) || !!cur?.review || (!!cur && cur.casual !== null);

    /** Loads the next puzzle. Explore mode stays on until it is shown. */
    const next = () => {
        if (canLeave(currentRef.current) && !loadingNext) {
            loadNext();
        }
    };

    /** The zoomed area the AI analysis can zoom out of, or undefined when the board shows all of it. */
    const exploreBounds = (cur: Attempt): GobanBounds | undefined =>
        zoom && !cur.zoomedOut ? cur.board.bounds : undefined;

    /**
     * Starts explore mode from the position on the board. It is offered after the result
     * was sent, or from the start on a puzzle the player solved before, which is not rated.
     * It counts as seeing the answer.
     */
    const explore = () => {
        const cur = currentRef.current;
        const goban = controllerRef.current?.goban;
        if (!cur || !goban || exploreRef.current) {
            return;
        }
        cur.hintShown = true;
        removeHints();
        const from = goban.engine.cur_move;
        goban.setMode("analyze", true);
        startExploring(goban, cur.pathKey ?? "", exploreBounds(cur), from, feedback, () => {
            cur.zoomedOut = true;
        });
    };

    const rate = (value: number) => {
        const cur = currentRef.current;
        if (!cur || cur.attemptId === null) {
            return;
        }
        postRating(cur.attemptId, value)
            .then((response) => receiveBonus(cur, response))
            .catch(errorAlerter);
        setStars(value);
    };

    /**
     * Builds the board again for a changed transform, and plays the moves again, mapped by
     * `remap`, to the position the player was at. In explore mode, the analysis starts again
     * from the same positions. A reply of the puzzle that still waits is not played on the
     * new board, so the player's move that it replies to is not played again.
     */
    const rebuildKeepingPlace = (cur: Attempt, remap: (moves: string) => string) => {
        const goban = controllerRef.current?.goban;
        if (!goban) {
            resetBoard();
            return;
        }
        const exploring = exploreRef.current;
        let moves = goban.engine.cur_move.getMoveStringToThisPoint();
        if (!exploring && goban.waiting_for_puzzle_reply) {
            moves = moves.slice(0, -2);
        }
        const from = exploring?.from.getMoveStringToThisPoint() ?? "";
        const shownFeedback = feedback;

        buildBoard(cur);
        removeHints();
        const next = controllerRef.current?.goban;
        if (!next) {
            return;
        }
        if (exploring) {
            next.setMode("analyze", true);
            const fromMove = playMoves(next, remap(from));
            playMoves(next, remap(moves));
            startExploring(
                next,
                cur.pathKey ?? "",
                exploreBounds(cur),
                fromMove,
                exploring.feedback,
                () => {
                    cur.zoomedOut = true;
                },
            );
        } else {
            playMoves(next, remap(moves));
        }
        setFeedback(shownFeedback);
        forceRender();
    };

    const toggleTransform = (what: Transformation) => {
        const cur = currentRef.current;
        if (!cur) {
            return;
        }
        const before = cur.transform;
        const after = Object.assign(new TransformSettings(), before, { [what]: !before[what] });
        const shown = cur.board;
        cur.transform = after;
        cur.board = transformedBoard(cur.puzzle, after);
        rebuildKeepingPlace(cur, (moves) => retransformMoves(moves, shown, before, after));
    };

    /** Zooms in or out on the board as it is, so the position on it stays. */
    const toggleZoom = () => {
        const goban = controllerRef.current?.goban;
        const bounds = zoom ? undefined : currentRef.current?.board.bounds;
        if (currentRef.current) {
            currentRef.current.zoomedOut = false;
        }
        setZoom(!zoom);
        if (goban) {
            goban.setBounds(bounds ?? wholeBoard(goban.engine));
            exploreRef.current?.analysis.setZoomArea(bounds);
        }
    };

    const setLabelPosition = (label_position: LabelPosition) => {
        controllerRef.current?.goban.setLabelPosition(label_position);
    };

    const changeDifficulty = (value: EndlessDifficulty) => {
        setDifficulty(value);
        if (phase === "empty" || phase === "missing" || phase === "error") {
            loadNext();
        }
    };

    const difficultyChoice: PuzzleSettingsChoice<EndlessDifficulty> = {
        key: "difficulty",
        icon: "fa fa-signal",
        label: pgettext("Endless puzzle difficulty setting", "Difficulty"),
        value: difficulty,
        options: DIFFICULTIES.map((d) => ({ value: d, label: difficultyLabel(d) })),
        onChange: setDifficulty,
    };

    const controller = controllerRef.current;
    const current = currentRef.current;

    if (
        phase === "empty" ||
        phase === "missing" ||
        phase === "sign-in" ||
        phase === "error" ||
        !controller ||
        !current
    ) {
        return (
            <EndlessPuzzlesStatusPage
                status={
                    phase === "playing" ||
                    phase === "submitting" ||
                    phase === "unsent" ||
                    phase === "finished"
                        ? "error"
                        : phase
                }
                difficulty={difficulty}
                onDifficultyChange={changeDifficulty}
                showDifficulty={!user.anonymous}
                busy={loadingNext}
                onLoad={() => loadNext()}
            />
        );
    }

    const goban = controller.goban;
    const report = () => {
        if (
            current.code &&
            currentRef.current === current &&
            controllerRef.current === controller
        ) {
            openReport({
                reported_endless_puzzle_code: current.code,
                report_type: "endless_puzzle",
                endless_puzzle_context: reportContext(current, goban.engine),
            });
        }
    };
    const finished = phase === "finished";
    const firstAnswer = current.review ? null : current.answer;
    const hasAttempt = current.attemptId !== null;
    const movingOn = canMoveOn(current);
    const offerNext = movingOn && (feedback !== "wrong" || exploring);
    const canRate = hasAttempt && result !== null && offerNext;
    const atStart = !goban.engine.cur_move.parent;
    /** Only a server that pays the speed bonus pays the retry bonus. */
    const retryEarnsPoints =
        current.missed &&
        !current.solved &&
        canRetryForPoints(current) &&
        result?.points?.speed_bonus !== undefined;
    /** A puzzle the player solved before, not answered yet this time. */
    const solvedBefore = current.solvedAt !== null && phase === "playing";
    // The AI server analyzes square boards only.
    const showExplore =
        !user.anonymous &&
        ((finished && (feedback !== null || exploring)) || solvedBefore) &&
        current.puzzle.content.width === current.puzzle.content.height;

    return (
        <GobanView controller={controller} className="EndlessPuzzles" hideSlider={!finished}>
            <KBShortcut shortcut="escape" action={resetPosition} />
            <KBShortcut shortcut="left" action={undo} />

            <GobanView.Tab
                id="puzzle-settings"
                icon="gear"
                type="takeover"
                title={_("Puzzle settings")}
            >
                <PuzzleSettings
                    transform_x={current.transform.transform_x}
                    transform_h={current.transform.transform_h}
                    transform_v={current.transform.transform_v}
                    transform_color={current.transform.transform_color}
                    zoom={zoom}
                    zoomable={!!current.board.bounds}
                    onToggleTransformX={() => toggleTransform("transform_x")}
                    onToggleTransformH={() => toggleTransform("transform_h")}
                    onToggleTransformV={() => toggleTransform("transform_v")}
                    onToggleTransformColor={() => toggleTransform("transform_color")}
                    onToggleZoom={toggleZoom}
                    onCoordinatesChange={setLabelPosition}
                    choices={user.anonymous ? [] : [difficultyChoice]}
                    marked_stones={{
                        style: highlightStyle,
                        always: highlightAlways,
                        onStyleChange: setHighlightStyle,
                        onAlwaysChange: setHighlightAlways,
                    }}
                />
            </GobanView.Tab>

            <GobanView.Tab id="puzzle-controls" type="always">
                <PuzzleControls
                    heading={
                        feedback ? undefined : (
                            <EndlessPuzzleGoal
                                goal={current.puzzle.content.goal}
                                color={touchOnly ? current.board.puzzle.initial_player : undefined}
                                onReveal={highlightAlways ? undefined : setGoalRevealed}
                                revealed={goalRevealed}
                            />
                        )
                    }
                    bottom={
                        <>
                            {stars > 0 && (
                                <PuzzleRating compact value={stars} rated onChange={rate} />
                            )}
                            <div className="endless-puzzle-info">
                                {current.puzzle.retired && (
                                    <div className="retired">
                                        {pgettext(
                                            "Endless puzzles: a retired puzzle opened from a link",
                                            "This puzzle is retired and is no longer served.",
                                        )}{" "}
                                        <button
                                            className="xs"
                                            onClick={next}
                                            disabled={loadingNext}
                                        >
                                            {_("Next")}
                                        </button>
                                    </div>
                                )}
                                {user.anonymous ? (
                                    <div className="sign-in-to-earn">
                                        {pgettext(
                                            "Endless puzzles: shown to signed-out players in place of points",
                                            "Sign in to earn points",
                                        )}
                                    </div>
                                ) : (
                                    rating && (
                                        <EndlessPuzzleStats
                                            stats={stats ?? NO_STATS}
                                            rating={rating.rating}
                                            deviation={rating.deviation}
                                            change={statsChange}
                                        />
                                    )
                                )}
                            </div>
                        </>
                    }
                >
                    {(feedback || firstAnswer || offerNext || solvedBefore) && (
                        <PuzzleFeedback
                            goban={goban}
                            show_correct={feedback === "correct"}
                            show_wrong={feedback === "wrong"}
                            onNext={next}
                            onTryAgain={tryAgain}
                        >
                            {solvedBefore && current.solvedAt && (
                                <div className="solved-before">
                                    {interpolate(
                                        pgettext(
                                            "Endless puzzles: the player solved this puzzle before, on a date",
                                            "You solved this puzzle on %s.",
                                        ),
                                        [moment(current.solvedAt).format("LL")],
                                    )}
                                </div>
                            )}
                            {firstAnswer && (
                                <EndlessPuzzleResult
                                    answer={firstAnswer}
                                    result={resultResponse}
                                    finished={finished}
                                    feedback={feedback}
                                    casual={current.casual}
                                    retryEarnsPoints={retryEarnsPoints}
                                    onSendAgain={
                                        phase === "unsent" ? () => sendAnswer(current) : undefined
                                    }
                                />
                            )}
                            {canRate && (
                                <PuzzleRating
                                    value={stars || (current.puzzle.stars_average ?? 0)}
                                    rated={stars > 0}
                                    onChange={rate}
                                />
                            )}
                            {showExplore && (
                                <EndlessExplore
                                    supporter={user.supporter_level > 0}
                                    exploring={exploring}
                                    state={exploreState}
                                    onExplore={explore}
                                    onLeave={leaveExploring}
                                />
                            )}
                            {(offerNext || solvedBefore) && (
                                <div className="actions">
                                    <button
                                        className="btn primary"
                                        onClick={next}
                                        disabled={loadingNext}
                                    >
                                        {_("Next")}
                                    </button>
                                </div>
                            )}
                        </PuzzleFeedback>
                    )}
                </PuzzleControls>
            </GobanView.Tab>

            {canModerate && (
                <GobanView.Tab
                    id="endless-moderator"
                    icon="gavel"
                    type="toggle"
                    align="right"
                    title={_("Moderator")}
                    defaultVisible={modOpen}
                    onToggle={toggleModPanel}
                >
                    {modOpen && current.puzzle.id !== undefined && (
                        <EndlessModPanel
                            puzzleId={current.puzzle.id}
                            detail={modDetail}
                            canGoBack={historyRef.current.length >= 2}
                            busy={loadingNext}
                            onOpen={openReview}
                            onBack={reviewPrevious}
                            onDetail={setModDetail}
                            treeShown={treeShown}
                            onToggleTree={toggleTree}
                            moveTreeRef={setMoveTreeContainer}
                        />
                    )}
                </GobanView.Tab>
            )}

            <GobanView.Tab
                id="puzzle-hint"
                icon="lightbulb-o"
                type="action"
                align="center"
                title={
                    phase === "playing" && !current.review
                        ? pgettext(
                              "Receive an endless puzzle hint, which counts as not solved",
                              "Hint (counts as not solved)",
                          )
                        : pgettext("Receive a puzzle hint", "Hint")
                }
                active={hintsOn}
                onClick={showHint}
            />

            {!atStart && (
                <GobanView.Tab
                    id="puzzle-reset"
                    icon="refresh"
                    type="action"
                    align="right"
                    title={pgettext("Reset the puzzle to its starting position", "Reset")}
                    onClick={resetPosition}
                />
            )}

            <GobanView.Tab
                id="puzzle-next"
                icon="arrow-right"
                type="action"
                align="right"
                title={_("Next")}
                disabled={!canLeave(current) || loadingNext}
                onClick={next}
            />

            {hasAttempt && current.code !== null && (
                <GobanView.Tab
                    id="puzzle-report"
                    icon="flag"
                    type="action"
                    align="right"
                    title={pgettext("Report an endless puzzle", "Report")}
                    onClick={report}
                />
            )}
        </GobanView>
    );
}

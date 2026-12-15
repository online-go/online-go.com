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
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import {
    decodeMoves,
    encodeMoves,
    GobanBounds,
    GobanRenderer,
    GobanRendererConfig,
    GroupHighlight,
    GroupHighlightStyle,
    LabelPosition,
    MoveTree,
    PuzzleConfig,
} from "goban";
import { _, interpolate, moment, pgettext } from "@/lib/translate";
import { dup, errorAlerter } from "@/lib/misc";
import * as preferences from "@/lib/preferences";
import { rank_to_rating } from "@/lib/rank_utils";
import { useUser } from "@/lib/hooks";
import { MODERATOR_POWERS } from "@/lib/moderation";
import { toast } from "@/lib/toast";
import { GobanController } from "@/lib/GobanController";
import { GobanView } from "@/components/GobanView";
import { KBShortcut } from "@/components/KBShortcut";
import { Resizable } from "@/components/Resizable";
import { openReport } from "@/components/Report";
import {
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
    ResultResponse,
    retryPosition,
    splitContent,
    untransformMoves,
} from "@/lib/endless_puzzles";
import { puzzlePlayConfig } from "@/views/Puzzle/PuzzleEditing";
import {
    PuzzleTransform,
    randomTransformFlags,
    TransformSettings,
} from "@/views/Puzzle/PuzzleTransform";
import { clearHintMarks, playPuzzleSound, showHintMarks } from "@/views/Puzzle/puzzlePlay";
import { PuzzleControls } from "@/views/Puzzle/PuzzleControls";
import { PuzzleFeedback } from "@/views/Puzzle/PuzzleFeedback";
import { PuzzleRating } from "@/views/Puzzle/PuzzleRating";
import { PuzzleSettings, PuzzleSettingsChoice } from "@/views/Puzzle/PuzzleSettings";
import { EndlessExplore } from "./EndlessExplore";
import { EndlessPuzzleGoal } from "./EndlessPuzzleGoal";
import { EndlessModPanel } from "./EndlessModPanel";
import { EndlessPuzzleResult } from "./EndlessPuzzleResult";
import { EndlessPuzzleStats, EndlessStatsChange } from "./EndlessPuzzleStats";
import { ExploreAnalysis, ExploreState, wholeBoard } from "./ExploreAnalysis";
import "./EndlessPuzzles.css";

/** The attempt in progress. */
interface Current {
    puzzle: EndlessPuzzle;
    /** Null for anonymous players and in review mode. */
    attemptId: number | null;
    /**
     * A moderator opened the puzzle from the moderator panel. Nothing is posted and no
     * rating changes, the anonymous rating kept in the browser included.
     */
    review: boolean;
    /**
     * Why the attempt is not rated; null when it is. Set for a puzzle opened from a link,
     * other than the signed-in player's own open attempt.
     */
    casual: EndlessCasualReason | null;
    /** When the player last solved this puzzle before, as an ISO time; null when never. */
    solvedAt: string | null;
    transform: TransformSettings;
    /** The puzzle, marks and crop as shown, with the transform applied. */
    board: EndlessBoard;
    /** Set once the result has been sent; play after that is not rated. */
    resultSent: boolean;
    /** The player reached a correct answer or saw a hint; either lets them go to the next puzzle. */
    solved: boolean;
    hintShown: boolean;
}

type Transformation = "transform_x" | "transform_h" | "transform_v" | "transform_color";

/** `missing`: there is no puzzle with the id of the link. */
type Phase = "loading" | "empty" | "missing" | "error" | "playing" | "submitting" | "finished";

/** The Correct! or Incorrect banner shown for the position on the board. */
type Feedback = "correct" | "wrong" | null;

/** The player's puzzle rating and deviation, in rating points. */
interface Rating {
    rating: number;
    deviation: number;
}

/** A signed-in player's totals before the server first sends them. */
const NO_STATS: EndlessStats = { points: 0, run: 0, best_run: 0, daily_solves: 0 };

/** Explore mode: the board is in analyze mode with the AI analysis on it. */
interface Exploring {
    analysis: ExploreAnalysis;
    /** The position and banner when the player started; leaving goes back to them. */
    from: MoveTree;
    feedback: Feedback;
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

/** Maps packed moves shown with transform `from` to the same moves shown with transform `to`. */
function retransformMoves(
    moves: string,
    board: EndlessBoard,
    from: TransformSettings,
    to: TransformSettings,
): string {
    const { width, height } = board.puzzle;
    return transformPacked(
        new PuzzleTransform(to),
        board.puzzle,
        untransformMoves(moves, from, width),
        width,
        height,
    );
}

/** Plays packed `moves` from the start of the puzzle, and returns the position they reach. */
function playMoves(goban: GobanRenderer, moves: string): MoveTree {
    const engine = goban.engine;
    engine.jumpTo(engine.move_tree);
    for (const { x, y } of decodeMoves(moves, engine.width, engine.height)) {
        engine.place(x, y, true, false, true, false, false);
    }
    return engine.cur_move;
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

/** The served puzzle, its marks and its crop, as shown with the transform applied. */
function transformedBoard(puzzle: EndlessPuzzle, settings: TransformSettings): EndlessBoard {
    const { width, height } = puzzle.content;
    const board = splitContent(puzzle.content);
    const transform = new PuzzleTransform(settings);
    transform.transformPuzzle(board.puzzle);
    const transformed = <T extends Record<string, string | undefined>>(packed: T): T =>
        Object.fromEntries(
            Object.entries(packed).map(([key, moves]) => [
                key,
                transformPacked(transform, board.puzzle, moves ?? "", width, height),
            ]),
        ) as T;
    return {
        puzzle: board.puzzle,
        marks: transformed(board.marks),
        groups: transformed(board.groups),
        bounds:
            board.bounds && transformBounds(transform, board.puzzle, board.bounds, width, height),
    };
}

/** The target and rival groups of `board`, drawn in `style`; none when not `shown`. */
function groupHighlights(
    board: EndlessBoard,
    style: GroupHighlightStyle,
    shown: boolean,
): GroupHighlight[] {
    if (!shown) {
        return [];
    }
    return (["target", "rival"] as const).flatMap((kind) => {
        const stones = board.groups[kind];
        return stones ? [{ stones, kind, expand: "chain" as const, style }] : [];
    });
}

function gobanConfig(
    board: EndlessBoard,
    board_div: HTMLDivElement,
    group_highlights: GroupHighlight[],
): GobanRendererConfig {
    const puzzle = dup(board.puzzle);
    return {
        ...puzzlePlayConfig(
            puzzle,
            board_div,
            preferences.get("puzzle.zoom") ? board.bounds : undefined,
        ),
        puzzle_description: "",
        puzzle_player_move_mode: puzzle.puzzle_player_move_mode ?? "free",
        puzzle_opponent_move_mode: "automatic",
        marks: { ...board.marks },
        group_highlights,
    };
}

/** The address of a puzzle, for links to it. */
function puzzlePath(puzzleId: number): string {
    return `/puzzles/endless/${puzzleId}`;
}

function isNotFound(err: unknown): boolean {
    return (
        typeof err === "object" &&
        err !== null &&
        (err as { error_code?: unknown }).error_code === "not_found"
    );
}

function createGobanDiv(): HTMLDivElement {
    const div = document.createElement("div");
    div.className = "Goban";
    return div;
}

export function EndlessPuzzles(): React.ReactElement {
    const user = useUser();
    /** The puzzle id in the address, when the page was opened from a link to a puzzle. */
    const { puzzle_id } = useParams();
    const navigate = useNavigate();
    const navigateRef = React.useRef(navigate);
    navigateRef.current = navigate;
    const pathnameRef = React.useRef("");
    pathnameRef.current = useLocation().pathname;
    const canModerate =
        user.is_moderator ||
        user.is_superuser ||
        (user.moderator_powers & MODERATOR_POWERS.HANDLE_ENDLESS_PUZZLES) !== 0;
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
    const [result, setResult] = React.useState<ResultResponse | null>(null);
    const [loadingNext, setLoadingNext] = React.useState(false);
    const [hintsOn, setHintsOn] = React.useState(false);
    const [feedback, setFeedback] = React.useState<Feedback>(null);
    /** The player's stars for the puzzle; 0 when not rated. */
    const [stars, setStars] = React.useState(0);
    const [modOpen, setModOpen] = React.useState(false);
    /** The moderation detail of a puzzle; the panel uses it only while it is for the puzzle shown. */
    const [modDetail, setModDetail] = React.useState<EndlessModerationDetail | null>(null);
    const [treeShown, setTreeShown] = React.useState(false);
    const [exploring, setExploring] = React.useState(false);
    const [exploreState, setExploreState] = React.useState<ExploreState>({
        status: "analyzing",
    });
    /** Null until a response gives the rating. Review mode keeps the last one. */
    const [rating, setRating] = React.useState<Rating | null>(null);
    const [stats, setStats] = React.useState<EndlessStats | null>(null);
    const statsRef = React.useRef(stats);
    statsRef.current = stats;
    /** Set from a rated result until the next puzzle, for the stats row to show the changes. */
    const [statsChange, setStatsChange] = React.useState<EndlessStatsChange | null>(null);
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
    const loadNextRef = React.useRef<(replace?: boolean) => void>(() => undefined);
    /** The ids of the puzzles shown, the current one last, for the moderator panel's Back. */
    const historyRef = React.useRef<number[]>([]);
    const moveTreeContainerRef = React.useRef<HTMLElement | undefined>(undefined);
    const exploreRef = React.useRef<Exploring | null>(null);

    /** Stops the AI analysis of explore mode and removes it from the board. */
    const stopExploring = React.useCallback(() => {
        exploreRef.current?.analysis.stop();
        exploreRef.current = null;
        setExploring(false);
    }, []);

    const destroyBoard = React.useCallback(() => {
        stopExploring();
        controllerRef.current?.destroy();
        controllerRef.current = null;
    }, [stopExploring]);

    const finish = React.useCallback((solved: boolean, hintUsed: boolean) => {
        const cur = currentRef.current;
        const goban = controllerRef.current?.goban;
        if (!cur || cur.resultSent || !goban) {
            return;
        }
        cur.resultSent = true;
        if (cur.review) {
            setResult(null);
            setPhase("finished");
            return;
        }
        setPhase("submitting");
        const token = loadTokenRef.current;
        finishAttempt({
            attemptId: cur.attemptId,
            puzzle: cur.puzzle,
            moves: goban.engine.cur_move.getMoveStringToThisPoint(),
            transform: cur.transform,
            solved,
            hintUsed,
            casual: cur.casual !== null,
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
                    loadNextRef.current(true);
                    return;
                }
                const { rating_before, rating_after, deviation_after } = response;
                if (
                    cur.casual === null &&
                    !response.casual &&
                    rating_before !== undefined &&
                    rating_after !== undefined
                ) {
                    setRating(
                        (r) =>
                            r && {
                                rating: rating_after,
                                deviation: deviation_after ?? r.deviation,
                            },
                    );
                    if (response.stats) {
                        setStats(response.stats);
                    }
                    setStatsChange({
                        points: response.points?.total ?? 0,
                        rating: Math.round(rating_after) - Math.round(rating_before),
                        runBefore: statsRef.current?.run ?? 0,
                        startedAt: performance.now(),
                    });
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
        if (currentRef.current) {
            currentRef.current.solved = true;
        }
        setFeedback("correct");
        finish(true, false);
    }, [finish]);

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
        (cur: Current) => {
            destroyBoard();
            const div = gobanDivRef.current!;
            while (div.firstChild) {
                div.removeChild(div.firstChild);
            }
            const config = gobanConfig(
                cur.board,
                div,
                groupHighlights(
                    cur.board,
                    preferences.get("endless-puzzles.highlight-style"),
                    preferences.get("endless-puzzles.highlight-always"),
                ),
            );
            config.move_tree_container = moveTreeContainerRef.current;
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

    const resetPuzzleState = React.useCallback(() => {
        setLoadingNext(false);
        setResult(null);
        setHintsOn(false);
        setFeedback(null);
        setStars(0);
        setGoalRevealed(false);
        setStatsChange(null);
    }, []);

    /**
     * Shows a puzzle, and puts its id in the address. Going on from a puzzle shown to another
     * adds a history entry, so the browser's Back goes back to it. The first puzzle shown, and
     * a puzzle shown with `replace`, take the place of the entry instead.
     */
    const startPuzzle = React.useCallback(
        (cur: Current, replace = false) => {
            const shown = currentRef.current !== null;
            currentRef.current = cur;
            const path = puzzlePath(cur.puzzle.id);
            if (pathnameRef.current !== path) {
                void navigateRef.current(path, { replace: replace || !shown });
            }
            const history = historyRef.current;
            if (history[history.length - 1] !== cur.puzzle.id) {
                history.push(cur.puzzle.id);
            }
            buildBoard(cur);
            setPhase("playing");
        },
        [buildBoard],
    );

    /**
     * Shows the puzzle of a `next` response, or says why there is none. With `replace`, the
     * puzzle takes the place of the history entry of the puzzle shown.
     */
    const load = React.useCallback(
        (request: () => Promise<NextResponse>, replace = false) => {
            const token = ++loadTokenRef.current;
            setLoadingNext(true);
            request()
                .then((response) => {
                    if (token !== loadTokenRef.current) {
                        return;
                    }
                    resetPuzzleState();
                    if (response.puzzle) {
                        setRating({ rating: response.rating, deviation: response.deviation });
                        if (response.stats) {
                            setStats(response.stats);
                        }
                    }
                    // Seeing the tree of a rated attempt counts as a hint, so it starts hidden.
                    setTreeShown(false);
                    if (!response.puzzle) {
                        destroyBoard();
                        currentRef.current = null;
                        setPhase("empty");
                        return;
                    }
                    const transform = Object.assign(
                        new TransformSettings(),
                        randomTransformFlags(),
                    );
                    startPuzzle(
                        {
                            puzzle: response.puzzle,
                            attemptId: response.attempt_id,
                            review: false,
                            casual: response.casual ?? null,
                            solvedAt: response.solved_at ?? null,
                            transform,
                            board: transformedBoard(response.puzzle, transform),
                            resultSent: false,
                            solved: false,
                            hintShown: false,
                        },
                        replace,
                    );
                })
                .catch((err: unknown) => {
                    if (token !== loadTokenRef.current) {
                        return;
                    }
                    setLoadingNext(false);
                    if (isNotFound(err)) {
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
                        // browser Back: put its id back in the address, and offer Next again.
                        const path = puzzlePath(currentRef.current.puzzle.id);
                        if (pathnameRef.current !== path) {
                            void navigateRef.current(path, { replace: true });
                        }
                        setPhase((p) => (p === "submitting" ? "finished" : p));
                    }
                });
        },
        [resetPuzzleState, startPuzzle, destroyBoard],
    );

    /** Shows the next puzzle. With `replace`, it takes the place of the puzzle shown in the history. */
    const loadNext = React.useCallback(
        (replace = false) =>
            load(() => fetchNext(preferences.get("endless-puzzles.difficulty")), replace),
        [load],
    );
    loadNextRef.current = loadNext;

    const loadPuzzle = React.useCallback(
        (puzzleId: number) => load(() => fetchPuzzle(puzzleId)),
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
                        rating: rank_to_rating(detail.rank),
                        deviation: detail.deviation,
                        stars_average: detail.stars_average,
                    };
                    // Shown as stored, the same as on the moderator page.
                    const transform = new TransformSettings();
                    startPuzzle({
                        puzzle,
                        attemptId: null,
                        review: true,
                        casual: null,
                        solvedAt: null,
                        transform,
                        board: transformedBoard(puzzle, transform),
                        resultSent: false,
                        solved: false,
                        hintShown: false,
                    });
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
            destroyBoard();
        };
    }, [destroyBoard]);

    /**
     * Loads the puzzle of the address when it is not the one shown. Without an id in the
     * address, the page plays on from /next, or puts the id of the puzzle shown back.
     */
    React.useEffect(() => {
        const shownId = currentRef.current?.puzzle.id;
        if (puzzle_id === undefined) {
            if (shownId === undefined) {
                loadNext();
            } else {
                void navigate(puzzlePath(shownId), { replace: true });
            }
        } else if (Number(puzzle_id) !== shownId) {
            loadPuzzle(Number(puzzle_id));
        }
    }, [puzzle_id, loadNext, loadPuzzle, navigate]);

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
            buildBoard(currentRef.current);
            setHintsOn(false);
            setFeedback(null);
            forceRender();
        }
    }, [buildBoard]);

    /**
     * Leaves explore mode, back to the position and banner it started from, and back to the
     * zoomed area if exploring zoomed out.
     */
    const leaveExploring = React.useCallback(() => {
        const exploringFrom = exploreRef.current;
        const goban = controllerRef.current?.goban;
        const bounds = currentRef.current?.board.bounds;
        stopExploring();
        if (!exploringFrom || !goban) {
            return;
        }
        if (zoom && bounds) {
            goban.setBounds(bounds);
        }
        goban.setMode("puzzle", true);
        goban.engine.jumpTo(exploringFrom.from);
        setFeedback(exploringFrom.feedback);
    }, [stopExploring, zoom]);

    /**
     * After a wrong answer, goes back to the position just before the wrong move, so the player
     * tries that move again. When there is no such position, the puzzle starts over. In explore
     * mode, it leaves explore mode first, so the AI analysis stops.
     */
    const tryAgain = React.useCallback(() => {
        if (exploreRef.current) {
            leaveExploring();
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
    }, [resetBoard, removeHints, leaveExploring]);

    /** Goes back to the start; explore mode stays on. */
    const resetPosition = React.useCallback(() => {
        if (exploreRef.current) {
            setFeedback(null);
            controllerRef.current?.goban.showFirst();
        } else {
            resetBoard();
        }
    }, [resetBoard]);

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

    const canMoveOn = (cur: Current | null): boolean =>
        phase === "finished" && !!cur && (cur.solved || cur.hintShown || result === null);

    /**
     * In review mode, and on a puzzle that is not rated, the player can go back to normal
     * play at any time.
     */
    const canLeave = (cur: Current | null): boolean =>
        canMoveOn(cur) || !!cur?.review || (!!cur && cur.casual !== null);

    const next = () => {
        if (canLeave(currentRef.current) && !loadingNext) {
            stopExploring();
            loadNext();
        }
    };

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
        exploreRef.current = {
            analysis: new ExploreAnalysis(
                goban,
                cur.puzzle.id,
                zoom ? cur.board.bounds : undefined,
                setExploreState,
            ),
            from,
            feedback,
        };
        setExploring(true);
    };

    const rate = (value: number) => {
        const attemptId = currentRef.current?.attemptId;
        if (attemptId == null) {
            return;
        }
        postRating(attemptId, value).catch(errorAlerter);
        setStars(value);
    };

    const report = () => {
        if (currentRef.current) {
            openReport({
                reported_endless_puzzle_id: currentRef.current.puzzle.id,
                report_type: "endless_puzzle",
            });
        }
    };

    /**
     * Builds the board again for a changed transform, and plays the moves again, mapped by
     * `remap`, to the position the player was at. In explore mode, the analysis starts again
     * from the same positions. A reply of the puzzle that still waits is not played on the
     * new board, so the player's move that it replies to is not played again.
     */
    const rebuildKeepingPlace = (cur: Current, remap: (moves: string) => string) => {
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
            exploreRef.current = {
                analysis: new ExploreAnalysis(
                    next,
                    cur.puzzle.id,
                    zoom ? cur.board.bounds : undefined,
                    setExploreState,
                ),
                from: fromMove,
                feedback: exploring.feedback,
            };
            setExploring(true);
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
        const { transform_color, transform_h, transform_x, transform_v } = cur.transform;
        const before = new TransformSettings(
            transform_color,
            transform_h,
            transform_x,
            transform_v,
        );
        cur.transform[what] = !cur.transform[what];
        const after = cur.transform;
        const shown = cur.board;
        cur.board = transformedBoard(cur.puzzle, cur.transform);
        rebuildKeepingPlace(cur, (moves) => retransformMoves(moves, shown, before, after));
    };

    /** Zooms in or out on the board as it is, so the position on it stays. */
    const toggleZoom = () => {
        const goban = controllerRef.current?.goban;
        const bounds = zoom ? undefined : currentRef.current?.board.bounds;
        setZoom(!zoom);
        if (goban) {
            goban.setBounds(bounds ?? wholeBoard(goban.engine));
            exploreRef.current?.analysis.setZoomArea(bounds);
        }
    };

    const setLabelPosition = (label_position: LabelPosition) => {
        controllerRef.current?.goban.setLabelPosition(label_position);
    };

    const changeDifficulty = (ev: React.ChangeEvent<HTMLSelectElement>) => {
        setDifficulty(ev.target.value as EndlessDifficulty);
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
    const current = currentRef.current;

    if (phase === "empty" || phase === "missing" || phase === "error" || !controller || !current) {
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
                        : phase === "missing"
                          ? pgettext(
                                "Endless puzzles: a link to a puzzle that does not exist",
                                "This puzzle does not exist.",
                            )
                          : pgettext(
                                "Endless puzzles: loading failed",
                                "The puzzle could not be loaded.",
                            )}
                </p>
                {difficultySelect}
                <div className="actions">
                    <button onClick={() => loadNext()} disabled={loadingNext}>
                        {phase === "missing"
                            ? _("Next")
                            : pgettext("Endless puzzles: load a puzzle again", "Try again")}
                    </button>
                    <Link to="/puzzles">
                        {pgettext("Link to the puzzle list", "Back to puzzles")}
                    </Link>
                </div>
            </div>
        );
    }

    const goban = controller.goban;
    const finished = phase === "finished";
    const hasAttempt = current.attemptId !== null;
    const movingOn = canMoveOn(current);
    const offerNext = movingOn && (feedback !== "wrong" || exploring);
    const canRate = hasAttempt && result !== null && offerNext;
    const atStart = !goban.engine.cur_move.parent;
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
                    choices={[difficultyChoice]}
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
                                {rating && (
                                    <EndlessPuzzleStats
                                        stats={user.anonymous ? null : (stats ?? NO_STATS)}
                                        rating={rating.rating}
                                        deviation={rating.deviation}
                                        change={statsChange}
                                    />
                                )}
                            </div>
                        </>
                    }
                >
                    {(feedback || phase === "submitting" || offerNext || solvedBefore) && (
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
                            {phase === "submitting" && (
                                <div className="submitting">
                                    {pgettext(
                                        "Endless puzzles: the result is being sent",
                                        "Recording your result...",
                                    )}
                                </div>
                            )}
                            {finished && !current.review && (
                                <EndlessPuzzleResult
                                    result={result}
                                    feedback={feedback}
                                    casual={current.casual}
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
                    {modOpen && (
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

            {hasAttempt && (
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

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
import { GobanRenderer, LabelPosition, MoveTree } from "goban";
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
import { openReport } from "@/components/Report";
import {
    BonusResponse,
    EndlessModerationDetail,
    fetchModerationDetail,
    fetchNext,
    fetchPuzzle,
    finishAttempt,
    NextResponse,
    postRating,
    postRetry,
    ResultResponse,
    retryPosition,
} from "@/lib/endless_puzzles";
import { randomTransformFlags, TransformSettings } from "@/views/Puzzle/PuzzleTransform";
import { clearHintMarks, playPuzzleSound, showHintMarks } from "@/views/Puzzle/puzzlePlay";
import { PuzzleControls } from "@/views/Puzzle/PuzzleControls";
import { PuzzleFeedback } from "@/views/Puzzle/PuzzleFeedback";
import { PuzzleRating } from "@/views/Puzzle/PuzzleRating";
import { Attempt, newAttempt } from "./attempt";
import { EndlessExplore } from "./EndlessExplore";
import { EndlessPuzzleGoal } from "./EndlessPuzzleGoal";
import { EndlessModPanel } from "./EndlessModPanel";
import { EndlessPuzzleResult, Feedback } from "./EndlessPuzzleResult";
import { EndlessPuzzleSettings, Transformation } from "./EndlessPuzzleSettings";
import { EndlessPuzzleStats } from "./EndlessPuzzleStats";
import { EndlessPuzzlesStatusPage, NoPuzzleStatus } from "./EndlessPuzzlesStatusPage";
import {
    gobanConfig,
    groupHighlights,
    playMoves,
    puzzlePath,
    reportContext,
    retransformMoves,
    transformedBoard,
} from "./endlessBoard";
import { wholeBoard } from "./ExploreAnalysis";
import { useExploreMode } from "./useExploreMode";
import { usePlayerStats } from "./usePlayerStats";
import "./EndlessPuzzles.css";

/** `unsent`: the server did not record the answer; it can be sent again. */
type Phase = NoPuzzleStatus | "playing" | "submitting" | "unsent" | "finished";

function hasErrorCode(err: unknown, code: string): boolean {
    return (err as { error_code?: unknown } | null)?.error_code === code;
}

function createGobanDiv(): HTMLDivElement {
    const div = document.createElement("div");
    div.className = "Goban";
    return div;
}

/**
 * The endless puzzles page. Goban events, requests and effects keep the functions of the render
 * they came from, so the functions they call read refs, not state.
 */
export function EndlessPuzzles(): React.ReactElement | null {
    const user = useUser();
    const touchOnly = useIsTouchOnlyDevice();
    /** The code or id in the address, when the page was opened from a link to a puzzle. */
    const { puzzle_key } = useParams();
    const navigate = useNavigate();
    const { pathname } = useLocation();
    const routerRef = React.useRef({ navigate, pathname });
    routerRef.current = { navigate, pathname };
    const [zoom, setZoom] = preferences.usePreference("puzzle.zoom");
    const [highlightStyle] = preferences.usePreference("endless-puzzles.highlight-style");
    const [highlightAlways] = preferences.usePreference("endless-puzzles.highlight-always");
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
    const [modDetail, setModDetail] = React.useState<EndlessModerationDetail | null>(null);
    const [treeShown, setTreeShown] = React.useState(false);
    const explore = useExploreMode();
    const { exploring } = explore;
    const playerStats = usePlayerStats();
    const [, forceRender] = React.useReducer((x: number) => x + 1, 0);

    const [gobanDiv] = React.useState(createGobanDiv);
    const controllerRef = React.useRef<GobanController | null>(null);
    const currentRef = React.useRef<Attempt | null>(null);
    /** Bumped by every load and on unmount, so that late responses are dropped. */
    const loadTokenRef = React.useRef(0);
    const lastMoveNumberRef = React.useRef(0);
    /** The ids of the puzzles shown, the current one last, for the moderator panel's Back. */
    const historyRef = React.useRef<number[]>([]);
    /** The sign-in page at the end of the taster is shown, at the address of the page. */
    const tasterEndRef = React.useRef(false);
    const moveTreeContainerRef = React.useRef<HTMLElement | undefined>(undefined);

    /** Puts the puzzle with the key `pathKey` in the address, or the page itself for null. */
    const showAddress = (pathKey: string | null, replace: boolean) => {
        const path = puzzlePath(pathKey);
        if (routerRef.current.pathname !== path) {
            void routerRef.current.navigate(path, { replace });
        }
    };

    const destroyBoard = () => {
        explore.stop();
        controllerRef.current?.destroy();
        controllerRef.current = null;
    };

    const removePuzzle = () => {
        destroyBoard();
        currentRef.current = null;
    };

    /** When another puzzle is shown by now, only the totals change. */
    const receiveBonus = (cur: Attempt, response: BonusResponse) => {
        if (currentRef.current === cur) {
            playerStats.addBonus(response);
        } else if (response.stats) {
            playerStats.setTotals(response.stats);
        }
    };

    /**
     * Sends the line that waits for the retry bonus, once the server has recorded the miss. The
     * player did not ask to send it, so a failure shows nothing.
     */
    const sendRetry = (cur: Attempt) => {
        const { retry } = cur;
        if (!retry || retry === "sent" || !cur.missed || cur.hintShown) {
            return;
        }
        cur.retry = "sent";
        postRetry(retry)
            .then((response) => receiveBonus(cur, response))
            .catch((err: unknown) => {
                if (!hasErrorCode(err, "not_missed")) {
                    cur.retry = null;
                }
            });
    };

    const sendAnswer = (cur: Attempt) => {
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
                        playerStats.setTotals(response.stats);
                    }
                    return;
                }
                setResult(response);
                setPhase("finished");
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
                    loadNext(true);
                } else {
                    playerStats.setFromResult(response);
                }
            })
            .catch((err: unknown) => {
                if (currentRef.current !== cur) {
                    return;
                }
                // The reply to an earlier send was lost, so the result is not known.
                if (hasErrorCode(err, "already_finished")) {
                    setResult(null);
                    setPhase("finished");
                    return;
                }
                errorAlerter(err);
                setPhase("unsent");
            });
    };

    /** Keeps the first answer, and sends it unless the puzzle is in review mode. */
    const finish = (cur: Attempt, goban: GobanRenderer, solved: boolean, hintUsed: boolean) => {
        if (cur.answer) {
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
            elapsedMs: Math.max(0, Date.now() - cur.startedAt),
        };
        if (cur.review) {
            setPhase("finished");
        } else {
            sendAnswer(cur);
        }
    };

    const removeHints = (goban: GobanRenderer) => {
        clearHintMarks(goban);
        setHintsOn(false);
    };

    const onCorrectAnswer = (cur: Attempt, goban: GobanRenderer) => {
        playPuzzleSound(true);
        cur.solved = true;
        setFeedback("correct");
        if (!cur.answer) {
            finish(cur, goban, true, false);
        } else if (
            cur.attemptId !== null &&
            !cur.answer.solved &&
            !cur.hintShown &&
            cur.retry === null
        ) {
            cur.retry = {
                attemptId: cur.attemptId,
                puzzle: cur.puzzle,
                moves: goban.engine.cur_move.getMoveStringToThisPoint(),
                transform: cur.transform,
            };
            sendRetry(cur);
        }
    };

    const onWrongAnswer = (cur: Attempt, goban: GobanRenderer) => {
        playPuzzleSound(false);
        setFeedback("wrong");
        finish(cur, goban, false, false);
    };

    const onCurMove = (move: MoveTree) => {
        if (move.move_number < lastMoveNumberRef.current) {
            setFeedback(null);
        }
        lastMoveNumberRef.current = move.move_number;
    };

    /** Shows `cur` on a new board, at the start. This leaves explore mode. */
    const buildBoard = (cur: Attempt): GobanRenderer => {
        destroyBoard();
        gobanDiv.replaceChildren();
        const controller = new GobanController(
            gobanConfig(cur.board, gobanDiv, moveTreeContainerRef.current, cur.zoomedOut),
        );
        controllerRef.current = controller;
        const goban = controller.goban;
        goban.setMode("puzzle");
        goban.on("update", () => {
            removeHints(goban);
            forceRender();
        });
        goban.on("puzzle-correct-answer", () => onCorrectAnswer(cur, goban));
        goban.on("puzzle-wrong-answer", () => onWrongAnswer(cur, goban));
        lastMoveNumberRef.current = goban.engine.cur_move.move_number;
        goban.on("cur_move", onCurMove);
        setHintsOn(false);
        forceRender();
        return goban;
    };

    /**
     * Shows a puzzle, and puts its key in the address. This adds a history entry, except for
     * the first puzzle shown and with `replace`.
     */
    const startPuzzle = (cur: Attempt, replace = false) => {
        showAddress(cur.pathKey, replace || currentRef.current === null);
        currentRef.current = cur;
        const history = historyRef.current;
        if (cur.puzzle.id !== undefined && history[history.length - 1] !== cur.puzzle.id) {
            history.push(cur.puzzle.id);
        }
        setResult(null);
        setFeedback(null);
        setStars(0);
        setGoalRevealed(false);
        playerStats.clearChange();
        buildBoard(cur);
        setPhase("playing");
    };

    /** Waits for `request`, and drops its response when another load starts first. */
    const load = <T,>(
        request: Promise<T>,
        onLoaded: (response: T) => void,
        onError: (err: unknown) => void,
    ) => {
        const token = ++loadTokenRef.current;
        setLoadingNext(true);
        request
            .then((response) => {
                if (token === loadTokenRef.current) {
                    setLoadingNext(false);
                    onLoaded(response);
                }
            })
            .catch((err: unknown) => {
                if (token === loadTokenRef.current) {
                    setLoadingNext(false);
                    onError(err);
                }
            });
    };

    /**
     * Shows the puzzle of a `next` response, or says why there is none. A puzzle opened from
     * the address keeps its `routeKey` there; else the address gets the puzzle code.
     */
    const loadAttempt = (request: Promise<NextResponse>, replace: boolean, routeKey?: string) =>
        load(
            request,
            (response) => {
                tasterEndRef.current = false;
                // Seeing the tree of a rated attempt counts as a hint, so it starts hidden.
                setTreeShown(false);
                if (!response.puzzle) {
                    removePuzzle();
                    if (response.sign_in_required) {
                        tasterEndRef.current = true;
                        showAddress(null, true);
                        setPhase("sign-in");
                    } else {
                        setPhase("empty");
                    }
                    return;
                }
                playerStats.setFromPuzzle(response);
                startPuzzle(
                    newAttempt({
                        puzzle: response.puzzle,
                        attemptId: response.attempt_id,
                        code: response.code,
                        pathKey: routeKey ?? response.code,
                        casual: response.casual,
                        solvedAt: response.solved_at ?? null,
                        startedAt: Date.now() - (response.elapsed_ms ?? 0),
                        transform: Object.assign(new TransformSettings(), randomTransformFlags()),
                    }),
                    replace,
                );
            },
            (err) => {
                if (hasErrorCode(err, "not_found")) {
                    removePuzzle();
                    setPhase("missing");
                    return;
                }
                errorAlerter(err);
                if (currentRef.current) {
                    // The old board is still up: put its key back in the address.
                    showAddress(currentRef.current.pathKey, true);
                } else {
                    setPhase("error");
                }
            },
        );

    const loadNext = (replace = false) =>
        loadAttempt(fetchNext(preferences.get("endless-puzzles.difficulty")), replace);

    /** Opens a puzzle in review mode. `back` drops the current puzzle from the history. */
    const openReview = (puzzleId: number, back = false) =>
        load(
            fetchModerationDetail(puzzleId),
            (detail) => {
                setModDetail(detail);
                if (back) {
                    historyRef.current.pop();
                }
                const { id, content, stars_average } = detail;
                startPuzzle(
                    newAttempt({
                        puzzle: { id, revision: 0, content, stars_average },
                        pathKey: String(id),
                        review: true,
                        // Shown as stored, the same as on the moderator page.
                        transform: new TransformSettings(),
                    }),
                );
            },
            errorAlerter,
        );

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

    const shownController = controllerRef.current;
    React.useEffect(() => {
        const cur = currentRef.current;
        if (shownController && cur) {
            shownController.goban.setGroupHighlights(
                groupHighlights(cur.board, highlightStyle, highlightAlways || goalRevealed),
            );
        }
    }, [shownController, highlightStyle, highlightAlways, goalRevealed]);

    /** After a wrong answer the board takes no moves until the player goes back or explores. */
    const boardLocked = feedback === "wrong" && !exploring;
    React.useEffect(() => {
        if (!boardLocked || !shownController) {
            return;
        }
        gobanDiv.classList.add("locked");
        shownController.goban.disableStonePlacement();
        return () => {
            gobanDiv.classList.remove("locked");
            if (controllerRef.current === shownController) {
                shownController.goban.updateTitleAndStonePlacement();
            }
        };
    }, [boardLocked, shownController]);

    React.useEffect(() => {
        window.document.title = pgettext("Page title", "Endless puzzles");
        return () => {
            loadTokenRef.current++;
            removePuzzle();
        };
    }, []);

    /**
     * Loads the puzzle of the address, until the address changes again: Back then Forward keeps
     * the puzzle shown. Without a key in the address, the page plays on from /next, or puts the
     * key of the puzzle shown back.
     */
    React.useEffect(() => {
        const shown = currentRef.current;
        if (puzzle_key === undefined) {
            if (shown) {
                showAddress(shown.pathKey, true);
            } else if (!tasterEndRef.current) {
                loadNext();
            }
            return;
        }
        if (puzzle_key === shown?.pathKey) {
            return;
        }
        loadAttempt(fetchPuzzle(puzzle_key), false, puzzle_key);
        const token = loadTokenRef.current;
        return () => {
            if (token === loadTokenRef.current) {
                loadTokenRef.current++;
                setLoadingNext(false);
            }
        };
    }, [puzzle_key]);

    const resetBoard = () => {
        if (currentRef.current) {
            currentRef.current.zoomedOut = false;
            buildBoard(currentRef.current);
            setFeedback(null);
        }
    };

    /**
     * Goes back to the start; explore mode stays on. It does not change between renders, as a
     * new Escape shortcut would come before the one of a menu that is open.
     */
    const resetPosition = React.useCallback(() => {
        if (explore.ref.current) {
            setFeedback(null);
            controllerRef.current?.goban.showFirst();
        } else {
            resetBoard();
        }
    }, []);

    if (
        phase === "loading" ||
        phase === "empty" ||
        phase === "missing" ||
        phase === "sign-in" ||
        phase === "error"
    ) {
        return (
            <EndlessPuzzlesStatusPage status={phase} busy={loadingNext} onLoad={() => loadNext()} />
        );
    }

    const controller = controllerRef.current;
    const current = currentRef.current;
    if (!controller || !current) {
        return null;
    }

    const goban = controller.goban;
    const { attemptId, code } = current;
    const finished = phase === "finished";
    const firstAnswer = current.review ? null : current.answer;
    const canMoveOn = finished && (current.solved || current.hintShown || result === null);
    /** A puzzle that is not rated can be left at any time. */
    const canLeave = canMoveOn || current.review || current.casual !== null;
    const offerNext = canMoveOn && (feedback !== "wrong" || exploring);
    const canRate = attemptId !== null && result !== null && offerNext;
    /** For a puzzle the player solved before and has not answered yet this time: when. */
    const solvedBefore = phase === "playing" ? current.solvedAt : null;
    const showExplore =
        !user.anonymous && ((finished && (feedback !== null || exploring)) || solvedBefore);

    const next = () => {
        if (canLeave && !loadingNext) {
            loadNext();
        }
    };

    const undo = () => {
        setFeedback(null);
        goban.showPrevious();
    };

    const showHint = () => {
        if (hintsOn) {
            removeHints(goban);
        } else if (showHintMarks(goban)) {
            current.hintShown = true;
            setHintsOn(true);
            finish(current, goban, false, true);
        }
    };

    /** Explores on `board`, in analyze mode. Leaving goes back to `from` and `banner`. */
    const exploreOn = (board: GobanRenderer, from: MoveTree, banner: Feedback) =>
        explore.start(
            board,
            current.pathKey ?? "",
            zoom && !current.zoomedOut ? current.board.bounds : undefined,
            from,
            banner,
            () => {
                current.zoomedOut = true;
            },
        );

    const startExploring = () => {
        current.hintShown = true;
        removeHints(goban);
        const from = goban.engine.cur_move;
        goban.setMode("analyze", true);
        exploreOn(goban, from, feedback);
    };

    /**
     * Goes back to the position and banner that explore mode started from. The board is built
     * again, because the puzzle could play the moves added while exploring as replies. Returns
     * the board shown now.
     */
    const leaveExploring = (): GobanRenderer => {
        const left = explore.ref.current;
        if (!left) {
            return goban;
        }
        const board = buildBoard(current);
        playMoves(board, left.from.getMoveStringToThisPoint());
        setFeedback(left.feedback);
        return board;
    };

    /** Goes back to just before the wrong move, or to the start when there is none. */
    const tryAgain = () => {
        const { bounds } = current.board;
        if (current.zoomedOut && zoom && bounds && !exploring) {
            goban.setBounds(bounds);
        }
        current.zoomedOut = false;
        const board = leaveExploring();
        const target = retryPosition(board.engine.cur_move);
        if (!target) {
            resetBoard();
            return;
        }
        removeHints(board);
        setFeedback(null);
        while (board.engine.cur_move !== target && board.engine.cur_move.parent) {
            board.showPrevious();
        }
        forceRender();
    };

    const toggleTree = (shown: boolean) => {
        setTreeShown(shown);
        if (shown && attemptId !== null) {
            current.hintShown = true;
            finish(current, goban, false, true);
            forceRender();
        }
    };

    const toggleModPanel = (open: boolean) => {
        setModOpen(open);
        if (!open) {
            setTreeShown(false);
        }
    };

    const rate = (value: number) => {
        if (attemptId === null) {
            return;
        }
        postRating(attemptId, value)
            .then((response) => receiveBonus(current, response))
            .catch(errorAlerter);
        setStars(value);
    };

    /**
     * Flips the board or swaps its colors, and plays the moves again. The new board does not
     * play a reply that still waits, so the move before it is left out.
     */
    const toggleTransform = (what: Transformation) => {
        const explored = explore.ref.current;
        let moves = goban.engine.cur_move.getMoveStringToThisPoint();
        if (!explored && goban.waiting_for_puzzle_reply) {
            moves = moves.slice(0, -2);
        }
        const { board: shown, transform: before } = current;
        const after = Object.assign(new TransformSettings(), before, { [what]: !before[what] });
        current.transform = after;
        current.board = transformedBoard(current.puzzle, after);

        const board = buildBoard(current);
        const replay = (line: string) =>
            playMoves(board, retransformMoves(line, shown, before, after));
        if (explored) {
            board.setMode("analyze", true);
            const from = replay(explored.from.getMoveStringToThisPoint());
            replay(moves);
            exploreOn(board, from, explored.feedback);
        } else {
            replay(moves);
        }
        setFeedback(feedback);
    };

    const toggleZoom = () => {
        const bounds = zoom ? undefined : current.board.bounds;
        current.zoomedOut = false;
        setZoom(!zoom);
        goban.setBounds(bounds ?? wholeBoard(goban.engine));
        explore.ref.current?.analysis.setZoomArea(bounds);
    };

    const setLabelPosition = (label_position: LabelPosition) =>
        goban.setLabelPosition(label_position);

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
                <EndlessPuzzleSettings
                    transform={current.transform}
                    zoom={zoom}
                    zoomable={!!current.board.bounds}
                    onToggleTransform={toggleTransform}
                    onToggleZoom={toggleZoom}
                    onCoordinatesChange={setLabelPosition}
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
                                    playerStats.rating &&
                                    playerStats.stats && (
                                        <EndlessPuzzleStats
                                            {...playerStats.rating}
                                            stats={playerStats.stats}
                                            change={playerStats.change}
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
                            {solvedBefore && (
                                <div className="solved-before">
                                    {interpolate(
                                        pgettext(
                                            "Endless puzzles: the player solved this puzzle before, on a date",
                                            "You solved this puzzle on %s.",
                                        ),
                                        [moment(solvedBefore).format("LL")],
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
                                    solved={current.solved}
                                    exploring={exploring}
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
                                    status={explore.status}
                                    onExplore={startExploring}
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

            {canModerateEndlessPuzzles(user) && (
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
                            onBack={() => openReview(historyRef.current.slice(-2)[0], true)}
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

            {goban.engine.cur_move.parent && (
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
                disabled={!canLeave || loadingNext}
                onClick={next}
            />

            {attemptId !== null && code !== null && (
                <GobanView.Tab
                    id="puzzle-report"
                    icon="flag"
                    type="action"
                    align="right"
                    title={pgettext("Report an endless puzzle", "Report")}
                    onClick={() =>
                        openReport({
                            reported_endless_puzzle_code: code,
                            report_type: "endless_puzzle",
                            endless_puzzle_context: reportContext(
                                attemptId,
                                current.puzzle.revision,
                                current.transform,
                                goban.engine,
                            ),
                        })
                    }
                />
            )}
        </GobanView>
    );
}

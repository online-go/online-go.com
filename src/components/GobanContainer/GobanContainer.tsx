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
import { PersistentElement } from "@/components/PersistentElement";
import { OgsResizeDetector } from "@/components/OgsResizeDetector";
import { GobanRenderer, GobanRendererConfig } from "goban";
import { useGobanControllerOrNull } from "@/components/GobanView";

import { usePreference } from "@/lib/preferences";

interface GobanContainerProps {
    /** The goban to render. If not provided, the goban context goban will be used */
    goban?: GobanRenderer;
    /** callback that is called when the goban detects a resize. */
    onResize?: () => void;
    /** callback that is called when user scrolls on goban container. */
    onWheel?: React.WheelEventHandler<HTMLDivElement> | undefined;
    /** Additional props to pass to the PersistentElement that wraps the goban_div */
    extra_props?: React.DetailedHTMLProps<React.HTMLAttributes<HTMLDivElement>, HTMLDivElement>;
    /** Vertical alignment of the rendered goban within the container */
    verticalAlign?: "center" | "top";
    /** How to derive the display width used for square-size calculation */
    sizingMode?: "min" | "width";
    /** Whether to scale the rendered goban to fully contain within the wrapper */
    fitMode?: "native" | "contain";
    /** When true, trust the caller-provided container bounds instead of applying viewport hacks */
    respectContainerBounds?: boolean;
}

const POSITIONED = new Set(["absolute", "relative", "fixed", "sticky"]);

/**
 * Takes a Goban and its div element, and handles resizes as necessary.
 */
export function GobanContainer({
    goban,
    onResize: onResizeCb,
    onWheel,
    extra_props,
    verticalAlign = "center",
    sizingMode = "min",
    fitMode = "native",
    respectContainerBounds = false,
}: GobanContainerProps): React.ReactElement {
    const goban_controller = useGobanControllerOrNull();
    const ref_goban_container = React.useRef<HTMLDivElement>(null);
    const resize_debounce = React.useRef<NodeJS.Timeout | null>(null);
    const pendingInitialResizeRetryRef = React.useRef<{
        frame1: number | null;
        frame2: number | null;
    } | null>(null);
    const onResizeRef = React.useRef<(no_debounce?: boolean, do_cb?: boolean) => void>(() => {});
    const [last_move_opacity] = usePreference("last-move-opacity");

    if (!goban) {
        goban = goban_controller?.goban;
    }

    const goban_div = (goban?.config as GobanRendererConfig | undefined)?.board_div;

    const cancelPendingInitialResizeRetry = React.useCallback(() => {
        const pendingRetry = pendingInitialResizeRetryRef.current;
        if (!pendingRetry) {
            return;
        }

        if (pendingRetry.frame1 !== null) {
            window.cancelAnimationFrame(pendingRetry.frame1);
        }

        if (pendingRetry.frame2 !== null) {
            window.cancelAnimationFrame(pendingRetry.frame2);
        }

        pendingInitialResizeRetryRef.current = null;
    }, []);

    const scheduleInitialResizeRetry = React.useCallback(() => {
        if (pendingInitialResizeRetryRef.current) {
            return;
        }

        const pendingRetry = {
            frame1: null as number | null,
            frame2: null as number | null,
        };
        pendingInitialResizeRetryRef.current = pendingRetry;

        pendingRetry.frame1 = window.requestAnimationFrame(() => {
            pendingRetry.frame1 = null;

            pendingRetry.frame2 = window.requestAnimationFrame(() => {
                pendingRetry.frame2 = null;
                pendingInitialResizeRetryRef.current = null;
                onResizeRef.current(false);
            });
        });
    }, []);

    const recenterGoban = () => {
        if (!ref_goban_container.current || !goban || !goban_div) {
            return;
        }
        const containerWidth = ref_goban_container.current.offsetWidth;
        const containerHeight = ref_goban_container.current.offsetHeight;
        // The offsets have to land on whichever element the stylesheet
        // positions. Consumers that put `.Goban` on the div they pass here
        // position that div themselves; consumers that pass a bare div leave
        // it inside PersistentElement's positioned wrapper, and writing
        // top/left on a static element does nothing — the board then sits
        // against the container's top-left corner with the whole rounding
        // remainder on its right and bottom. The wrapper is preferred while
        // it is positioned: goban makes the bare div `relative` when it shows
        // the evaluation bar, and offsets written to both elements would add
        // up.
        const wrapper = goban_div.parentElement;
        const positioned_div =
            wrapper && POSITIONED.has(window.getComputedStyle(wrapper).position)
                ? wrapper
                : goban_div;

        // A board view (the 3D board) fills the whole container rather than the board's
        // square, so the perspective view has room for the bowls and the clock around it.
        if (goban_div.hasAttribute("data-goban-board-view") && "setBoardViewSize" in goban) {
            goban.setBoardViewSize(containerWidth, containerHeight);
            goban_div.style.transform = "";
            positioned_div.style.top = "0px";
            positioned_div.style.left = "0px";
            return;
        }

        const m = goban.computeMetrics();
        const scale =
            fitMode === "contain" && m.width > 0 && m.height > 0
                ? Math.min(containerWidth / m.width, containerHeight / m.height)
                : 1;
        const scaledWidth = m.width * scale;
        const scaledHeight = m.height * scale;

        goban_div.style.transformOrigin = "top left";
        goban_div.style.transform = scale === 1 ? "" : `scale(${scale})`;
        positioned_div.style.top =
            verticalAlign === "top"
                ? "0px"
                : `${Math.ceil((containerHeight - scaledHeight) / 2)}px`;
        positioned_div.style.left = `${Math.ceil((containerWidth - scaledWidth) / 2)}px`;
    };
    const onResize = React.useCallback(
        (no_debounce: boolean = false, do_cb: boolean = true) => {
            if (!goban || !goban_div) {
                return;
            }

            // Allow the consumer of this component to specify additional work
            // that should be done when the goban container detects a resize.
            if (do_cb && onResizeCb) {
                onResizeCb();
            }

            if (resize_debounce.current) {
                clearTimeout(resize_debounce.current);
                resize_debounce.current = null;
            }

            if (!ref_goban_container.current) {
                return;
            }

            if (respectContainerBounds) {
                ref_goban_container.current.style.removeProperty("min-height");
                ref_goban_container.current.style.removeProperty("flex-basis");
            } else {
                if (ref_goban_container.current.style.minHeight !== `initial`) {
                    ref_goban_container.current.style.minHeight = `initial`;
                }
                const w = ref_goban_container.current.offsetWidth;
                if (ref_goban_container.current.style.flexBasis !== `${w}px`) {
                    ref_goban_container.current.style.flexBasis = `${w}px`;
                }
            }

            const containerWidth = ref_goban_container.current.offsetWidth;
            const containerHeight = ref_goban_container.current.offsetHeight;
            if (
                !Number.isFinite(containerWidth) ||
                !Number.isFinite(containerHeight) ||
                containerWidth <= 0 ||
                containerHeight <= 0
            ) {
                if (no_debounce) {
                    scheduleInitialResizeRetry();
                }
                return;
            }

            cancelPendingInitialResizeRetry();

            const targetDisplayWidth = respectContainerBounds
                ? Math.min(containerWidth, containerHeight || containerWidth)
                : sizingMode === "width"
                  ? containerWidth
                  : Math.min(containerWidth, containerHeight);

            goban.setLastMoveOpacity(last_move_opacity);
            if (no_debounce) {
                // Debouncing is necessary because setting the square size can be an expensive operation.
                goban.setSquareSizeBasedOnDisplayWidth(targetDisplayWidth);
            } else {
                resize_debounce.current = setTimeout(() => onResize(true), 10);
            }

            recenterGoban();
        },
        [
            cancelPendingInitialResizeRetry,
            fitMode,
            goban,
            goban_div,
            onResizeCb,
            respectContainerBounds,
            scheduleInitialResizeRetry,
            sizingMode,
            verticalAlign,
        ],
    );

    React.useEffect(() => {
        onResizeRef.current = onResize;
    }, [onResize]);

    React.useEffect(() => {
        if (!goban || !goban_div || !ref_goban_container.current) {
            return;
        }
        onResize(/* no_debounce */ true, /* do_cb */ true);
    }, [goban, goban_div, ref_goban_container.current, onResize]);

    /* A new goban is a 19x19 board until its game or review data arrives.
     * Loading that data can change the board size, and with it the square
     * size the goban derives from the last display width, but the container
     * does not resize, so nothing else recenters the board. Sizing again on
     * load keeps the board centered no matter which arrives first, the data
     * or the container's debounced resize. Showing or hiding the evaluation
     * bar changes the board's size the same way. */
    React.useEffect(() => {
        if (!goban) {
            return;
        }
        const resize = () => onResizeRef.current(/* no_debounce */ true, /* do_cb */ false);
        goban.on("load", resize);
        goban.on("evaluation-bar.updated", resize);
        return () => {
            goban.off("load", resize);
            goban.off("evaluation-bar.updated", resize);
        };
    }, [goban]);

    /* Switching between the SVG board and a board view (the 3D board) changes how much of the
     * container the board div takes, so size it again whenever goban toggles the view. */
    React.useEffect(() => {
        if (!goban_div) {
            return;
        }
        const observer = new MutationObserver(() =>
            onResizeRef.current(/* no_debounce */ true, /* do_cb */ false),
        );
        observer.observe(goban_div, { attributeFilter: ["data-goban-board-view"] });
        return () => observer.disconnect();
    }, [goban_div]);

    React.useEffect(() => cancelPendingInitialResizeRetry, [cancelPendingInitialResizeRetry]);

    if (!goban || !goban_div) {
        return <React.Fragment />;
    }

    return (
        <div ref={ref_goban_container} className="goban-container" onWheel={onWheel}>
            <OgsResizeDetector onResize={onResize} targetRef={ref_goban_container} />
            <PersistentElement className="Goban" elt={goban_div} extra_props={extra_props} />
        </div>
    );
}

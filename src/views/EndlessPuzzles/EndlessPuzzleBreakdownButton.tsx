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
import { createPortal } from "react-dom";
import { EndlessBonus } from "@/lib/endless_puzzles";
import { popover, PopOver } from "@/lib/popover";
import { pgettext } from "@/lib/translate";
import { EndlessPuzzleBreakdown } from "./EndlessPuzzleBreakdown";
import { openEndlessPuzzlePointsModal } from "./EndlessPuzzlePointsModal";
import "./EndlessPuzzleBreakdownButton.css";

interface EndlessPuzzleBreakdownButtonProps {
    bonuses: EndlessBonus[];
    /** All the points earned on the puzzle shown. */
    total: number;
}

/**
 * A see-through button that covers the positioned element around it, and opens the points
 * breakdown next to it. The breakdown is a portal into the popover, so it shows points that come
 * while it is open. It closes when the button goes away, as it does on the next puzzle.
 */
export function EndlessPuzzleBreakdownButton({
    bonuses,
    total,
}: EndlessPuzzleBreakdownButtonProps): React.ReactElement {
    const button = React.useRef<HTMLButtonElement>(null);
    const instance = React.useRef<PopOver | null>(null);
    /** The element in the popover that the breakdown renders into; null when it is closed. */
    const [host, setHost] = React.useState<HTMLElement | null>(null);

    const open = () => {
        const opened = popover({
            elt: <div ref={setHost} />,
            below: button.current!,
            followAnchorSize: true,
        });
        instance.current = opened;
        opened.on("close", () => {
            instance.current = null;
            setHost(null);
            // Take the focus back only when the popover had it, not when it moved on.
            if (document.activeElement === document.body) {
                focusButton();
            }
        });
    };

    const focusButton = () => button.current?.focus({ preventScroll: true });

    const close = React.useCallback(() => instance.current?.close(), []);

    const showHelp = () => {
        close();
        openEndlessPuzzlePointsModal(focusButton);
    };

    React.useEffect(() => close, [close]);

    React.useEffect(() => {
        if (!host) {
            return;
        }
        // In the capture phase, because Escape is also the page's shortcut to reset the board.
        const onKeyDown = (ev: KeyboardEvent) => {
            if (ev.key === "Escape") {
                ev.preventDefault();
                ev.stopPropagation();
                close();
            }
        };
        const onFocusIn = (ev: FocusEvent) => {
            if (!host.contains(ev.target as Node)) {
                close();
            }
        };
        window.addEventListener("keydown", onKeyDown, true);
        document.addEventListener("focusin", onFocusIn);
        // The popover keeps the width limit it opened with, so it can be cut off after a resize.
        window.addEventListener("resize", close);
        return () => {
            window.removeEventListener("keydown", onKeyDown, true);
            document.removeEventListener("focusin", onFocusIn);
            window.removeEventListener("resize", close);
        };
    }, [host, close]);

    const label = pgettext(
        "Endless puzzles: button that shows how the points for this puzzle were earned",
        "Show points breakdown",
    );

    return (
        <>
            <button
                ref={button}
                type="button"
                className="EndlessPuzzleBreakdownButton"
                title={label}
                aria-label={label}
                aria-haspopup="dialog"
                aria-expanded={host !== null}
                onClick={open}
            />
            {host &&
                createPortal(
                    <EndlessPuzzleBreakdown bonuses={bonuses} total={total} onHelp={showHelp} />,
                    host,
                )}
        </>
    );
}

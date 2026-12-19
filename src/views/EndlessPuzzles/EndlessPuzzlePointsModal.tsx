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
import { _, pgettext } from "@/lib/translate";
import { BONUS_KINDS, bonusExplanation, bonusLabel } from "@/lib/endless_puzzles";
import { Modal, openModal } from "@/components/Modal";
import "./EndlessPuzzlePointsModal.css";

export function pointsHelpTitle(): string {
    return pgettext(
        "Endless puzzles: title of the explanation of all the ways to earn points, and of the button that opens it",
        "How points are earned",
    );
}

/** Explains every way to earn points on an endless puzzle. */
export class EndlessPuzzlePointsModal extends Modal<{}, {}, {}> {
    /** Stops Escape here, because it is also the page's shortcut to reset the board. */
    onKeyDown = (ev: React.KeyboardEvent) => {
        if (ev.key === "Escape") {
            ev.stopPropagation();
            this.close();
        }
    };

    render() {
        const title = pointsHelpTitle();
        return (
            <div
                className="Modal EndlessPuzzlePointsModal"
                role="dialog"
                aria-modal="true"
                aria-label={title}
                tabIndex={-1}
                onKeyDown={this.onKeyDown}
            >
                <div className="header">
                    <h2>{title}</h2>
                </div>
                <dl className="body">
                    {BONUS_KINDS.map((kind) => (
                        <React.Fragment key={kind}>
                            <dt>{bonusLabel(kind)}</dt>
                            <dd>{bonusExplanation(kind)}</dd>
                        </React.Fragment>
                    ))}
                </dl>
                <div className="buttons">
                    <button onClick={this.close} autoFocus>
                        {_("Close")}
                    </button>
                </div>
            </div>
        );
    }
}

export function openEndlessPuzzlePointsModal(onClose: () => void): void {
    openModal(<EndlessPuzzlePointsModal fastDismiss onClose={onClose} />);
}

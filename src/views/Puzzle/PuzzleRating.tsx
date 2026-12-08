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
import { _ } from "@/lib/translate";
import { StarRating } from "@/components/StarRating";
import "./PuzzleRating.css";

interface PuzzleRatingProps {
    value: number;
    rated: boolean;
    onChange: (value: number) => void;
    /** The small stars without a label, for the bottom of the controls. */
    compact?: boolean;
}

/** The "Rate puzzle" stars. */
export function PuzzleRating({
    value,
    rated,
    onChange,
    compact,
}: PuzzleRatingProps): React.ReactElement {
    if (compact) {
        return (
            <div className="rate-puzzle rate-puzzle-compact">
                <StarRating value={value} rated={rated} onChange={onChange} />
            </div>
        );
    }
    return (
        <div className="rate-puzzle">
            <div className="rate-puzzle-label">{_("Rate puzzle")}</div>
            <StarRating value={value} rated={rated} onChange={onChange} />
        </div>
    );
}

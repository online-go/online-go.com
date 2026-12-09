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
import { fetchRules } from "./api";
import type { PeerReviewRules } from "./types";

let shared: Promise<PeerReviewRules | null> | null = null;

/** The rules the site text pages render. One fetch shared by every caller; a failure resolves to null for the callers waiting on it and the next mount fetches again. */
export function usePeerReviewRules(): { rules: PeerReviewRules | null; loaded: boolean } {
    const [state, setState] = React.useState<{ rules: PeerReviewRules | null; loaded: boolean }>({
        rules: null,
        loaded: false,
    });

    React.useEffect(() => {
        if (!shared) {
            shared = fetchRules().catch(() => {
                shared = null;
                return null;
            });
        }
        let cancelled = false;
        shared
            .then((rules) => {
                if (!cancelled) {
                    setState({ rules, loaded: true });
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setState({ rules: null, loaded: true });
                }
            });
        return () => {
            cancelled = true;
        };
    }, []);

    return state;
}

/** Tests only: forget the shared fetch so the next caller fetches again. */
export function resetPeerReviewRulesCache(): void {
    shared = null;
}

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

import { siteEnvironment } from "@/lib/site_environment";

/**
 * The phased rollout of endless puzzles: everyone on development and beta, only user 1 on
 * production. While this is false for a user, no link leads to the endless puzzle pages or
 * their moderation page, except the navigation link of {@link capturePuzzlesNavLinkVisible};
 * the pages still open from their URLs.
 */
export function endlessPuzzlesVisible(user: { id: number }): boolean {
    return siteEnvironment() !== "production" || user.id === 1;
}

/**
 * The "Capture Puzzles" navigation link also shows on production to users who enabled
 * experimental interface changes.
 */
export function capturePuzzlesNavLinkVisible(
    user: { id: number },
    experimentalInterface: boolean,
): boolean {
    return experimentalInterface || endlessPuzzlesVisible(user);
}

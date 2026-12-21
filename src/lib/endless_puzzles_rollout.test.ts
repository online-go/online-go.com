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

import { capturePuzzlesNavLinkVisible, endlessPuzzlesVisible } from "./endless_puzzles_rollout";
import { siteEnvironment } from "./site_environment";

jest.mock("./site_environment", () => ({ siteEnvironment: jest.fn() }));

const mockedSiteEnvironment = siteEnvironment as jest.MockedFunction<typeof siteEnvironment>;

describe("on production", () => {
    beforeEach(() => mockedSiteEnvironment.mockReturnValue("production"));

    test("only user 1 sees endless puzzle links", () => {
        expect(endlessPuzzlesVisible({ id: 1 })).toBe(true);
        expect(endlessPuzzlesVisible({ id: 2 })).toBe(false);
    });

    test("experimental interface users also see the Capture Puzzles nav link", () => {
        expect(capturePuzzlesNavLinkVisible({ id: 1 }, false)).toBe(true);
        expect(capturePuzzlesNavLinkVisible({ id: 2 }, false)).toBe(false);
        expect(capturePuzzlesNavLinkVisible({ id: 2 }, true)).toBe(true);
    });
});

test.each(["beta", "development"] as const)("everyone sees the links on %s", (environment) => {
    mockedSiteEnvironment.mockReturnValue(environment);
    expect(endlessPuzzlesVisible({ id: 2 })).toBe(true);
    expect(capturePuzzlesNavLinkVisible({ id: 2 }, false)).toBe(true);
});

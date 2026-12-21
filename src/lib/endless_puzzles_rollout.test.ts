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

import { capturePuzzlesVisible } from "./endless_puzzles_rollout";
import { siteEnvironment } from "./site_environment";

jest.mock("./site_environment", () => ({ siteEnvironment: jest.fn() }));

const mockedSiteEnvironment = siteEnvironment as jest.MockedFunction<typeof siteEnvironment>;

test("on production, only user 1 and experimental interface users see capture puzzles", () => {
    mockedSiteEnvironment.mockReturnValue("production");
    expect(capturePuzzlesVisible({ id: 1 }, false)).toBe(true);
    expect(capturePuzzlesVisible({ id: 2 }, false)).toBe(false);
    expect(capturePuzzlesVisible({ id: 2 }, true)).toBe(true);
});

test.each(["beta", "development"] as const)(
    "everyone sees capture puzzles on %s",
    (environment) => {
        mockedSiteEnvironment.mockReturnValue(environment);
        expect(capturePuzzlesVisible({ id: 2 }, false)).toBe(true);
    },
);

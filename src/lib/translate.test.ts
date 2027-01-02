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

import { moment, pluralidx, setCurrentLanguage } from "@/lib/translate";

describe("Arabic", () => {
    const original_locale = moment.locale();

    beforeEach(() => setCurrentLanguage("ar"));
    afterEach(() => setCurrentLanguage("en"));

    test("loading translate does not change the active moment locale", () => {
        expect(original_locale).toBe("en");
    });

    test.each([
        [0, 0],
        [1, 1],
        [2, 2],
        [3, 3],
        [10, 3],
        [11, 4],
        [99, 4],
        [100, 5],
        [102, 5],
        [103, 3],
        [111, 4],
        [1.5, 5],
    ])("plural form of %s is %s", (count, form) => {
        expect(pluralidx(count)).toBe(form);
    });

    test("dates use Arabic names and machine readable digits", () => {
        const date = moment.utc("2026-03-04T05:06:07Z");
        expect(date.format()).toBe("2026-03-04T05:06:07Z");
        expect(date.format("MMMM")).toBe("مارس");
    });
});

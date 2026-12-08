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

import { PuzzleTransform, TransformSettings } from "@/views/Puzzle/PuzzleTransform";
import { updateAnonymousRating, untransformMoves } from "./endless_puzzles";

describe("updateAnonymousRating", () => {
    const puzzle = { rating: 1500, deviation: 100 };

    test("a win raises the rating and a loss lowers it", () => {
        const start = { rating: 1500, deviation: 350 };
        expect(updateAnonymousRating(start, puzzle, true).rating).toBeGreaterThan(1500);
        expect(updateAnonymousRating(start, puzzle, false).rating).toBeLessThan(1500);
    });

    test("the deviation shrinks but never goes below 30", () => {
        const first = updateAnonymousRating({ rating: 1500, deviation: 350 }, puzzle, true);
        expect(first.deviation).toBeLessThan(350);

        let current = first;
        for (let i = 0; i < 500; ++i) {
            current = updateAnonymousRating(current, puzzle, i % 2 === 0);
        }
        expect(current.deviation).toBeGreaterThanOrEqual(30);
        expect(current.deviation).toBeLessThan(60);
    });

    test("an unexpected result moves the rating further than an expected one", () => {
        const start = { rating: 1500, deviation: 100 };
        const strong = { rating: 2000, deviation: 50 };
        const upset = updateAnonymousRating(start, strong, true).rating - 1500;
        const expected = updateAnonymousRating(start, strong, false).rating - 1500;
        expect(upset).toBeGreaterThan(Math.abs(expected));
    });
});

describe("untransformMoves", () => {
    const size = 9;
    const original = "aabbcdih";

    // Replays PuzzleTransform on each coordinate of a packed move string.
    function transform(moves: string, settings: TransformSettings): string {
        const transformer = new PuzzleTransform(settings);
        let out = "";
        for (let i = 0; i < moves.length; i += 2) {
            const coord = { x: moves.charCodeAt(i) - 97, y: moves.charCodeAt(i + 1) - 97 };
            transformer.transformCoordinate({ width: size, height: size }, coord, size, size);
            out += String.fromCharCode(97 + coord.x, 97 + coord.y);
        }
        return out;
    }

    for (const transpose of [false, true]) {
        for (const flipH of [false, true]) {
            for (const flipV of [false, true]) {
                test(`round trip transpose=${transpose} flipH=${flipH} flipV=${flipV}`, () => {
                    const settings = new TransformSettings(false, flipH, transpose, flipV);
                    const moved = transform(original, settings);
                    if (transpose || flipH || flipV) {
                        expect(moved).not.toBe(original);
                    }
                    expect(untransformMoves(moved, { transpose, flipH, flipV }, size)).toBe(
                        original,
                    );
                });
            }
        }
    }
});

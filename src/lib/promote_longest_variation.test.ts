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

import { GobanEngine, type MoveTree } from "goban";
import { promoteLongestVariationToMain } from "./promote_longest_variation";

function newEngine(): GobanEngine {
    return new GobanEngine({
        width: 9,
        height: 9,
        players: {
            black: { id: 1, username: "black" },
            white: { id: 2, username: "white" },
        },
    });
}

function placeBranch(engine: GobanEngine, parent: MoveTree, points: Array<[number, number]>) {
    engine.jumpTo(parent);
    for (const [x, y] of points) {
        engine.place(x, y);
    }
    return engine.cur_move;
}

/** The moves `next()` follows from the root, as "x,y" strings. */
function mainLine(engine: GobanEngine): string[] {
    const ret: string[] = [];
    let node: MoveTree | null = engine.move_tree.next();
    while (node) {
        ret.push(`${node.x},${node.y}`);
        node = node.next();
    }
    return ret;
}

describe("promoteLongestVariationToMain", () => {
    it("makes the longest variation the line arrow navigation follows", () => {
        const engine = newEngine();
        const root = engine.move_tree;
        placeBranch(engine, root, [[2, 2]]);
        placeBranch(engine, root, [
            [3, 3],
            [4, 4],
            [5, 5],
            [6, 6],
        ]);

        expect(promoteLongestVariationToMain(root)).toBe(true);
        expect(mainLine(engine)).toEqual(["3,3", "4,4", "5,5", "6,6"]);
        expect(root.branches.map((b) => `${b.x},${b.y}`)).toEqual(["3,3", "2,2"]);
        expect(mainLine(engine).length).toBe(4);
    });

    it("keeps the earlier variation when the longest lines tie", () => {
        const engine = newEngine();
        const root = engine.move_tree;
        placeBranch(engine, root, [
            [2, 2],
            [3, 3],
        ]);
        placeBranch(engine, root, [
            [4, 4],
            [5, 5],
        ]);

        expect(promoteLongestVariationToMain(root)).toBe(false);
        expect(mainLine(engine)).toEqual(["2,2", "3,3"]);
    });

    it("keeps the official game line ahead of a longer variation", () => {
        const engine = newEngine();
        const root = engine.move_tree;
        engine.place(2, 2, false, false, true, true, true);
        placeBranch(engine, root, [
            [3, 3],
            [4, 4],
            [5, 5],
        ]);

        expect(promoteLongestVariationToMain(root)).toBe(false);
        expect(mainLine(engine)).toEqual(["2,2"]);
        expect(root.trunk_next?.x).toBe(2);
    });

    it("follows the promoted line after navigating through the old one", () => {
        const engine = newEngine();
        const root = engine.move_tree;
        const old_main = placeBranch(engine, root, [
            [2, 2],
            [3, 3],
        ]);
        placeBranch(engine, root, [
            [4, 4],
            [5, 5],
            [6, 6],
        ]);

        engine.jumpTo(old_main);
        engine.showPrevious();
        engine.showPrevious();
        expect(engine.cur_move.id).toBe(root.id);

        expect(promoteLongestVariationToMain(root)).toBe(true);
        expect(mainLine(engine)).toEqual(["4,4", "5,5", "6,6"]);
        engine.showNext();
        expect([engine.cur_move.x, engine.cur_move.y]).toEqual([4, 4]);
    });

    it("orders branches inside a variation too", () => {
        const engine = newEngine();
        const root = engine.move_tree;
        const first = placeBranch(engine, root, [[2, 2]]);
        placeBranch(engine, first, [[3, 3]]);
        placeBranch(engine, first, [
            [4, 4],
            [5, 5],
        ]);

        expect(promoteLongestVariationToMain(root)).toBe(true);
        expect(mainLine(engine)).toEqual(["2,2", "4,4", "5,5"]);
    });

    it("orders variations from a trunk move without moving the trunk", () => {
        const engine = newEngine();
        const root = engine.move_tree;
        engine.place(2, 2, false, false, true, true, true);
        const trunk = engine.cur_move;
        placeBranch(engine, trunk, [[3, 3]]);
        placeBranch(engine, trunk, [
            [4, 4],
            [5, 5],
        ]);
        engine.jumpTo(root);

        expect(promoteLongestVariationToMain(root)).toBe(true);
        expect(root.trunk_next?.id).toBe(trunk.id);
        expect(trunk.branches.map((b) => `${b.x},${b.y}`)).toEqual(["4,4", "3,3"]);
    });
});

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

import type { MoveTree } from "goban";

interface MoveTreeWithHints {
    hint_next?: MoveTree;
}

function childrenInOrder(node: MoveTree): MoveTree[] {
    return node.trunk_next ? [node.trunk_next, ...node.branches] : [...node.branches];
}

/** Number of moves below each node, with leaves at zero. */
function subtreeDepths(root: MoveTree): Map<MoveTree, number> {
    const depths = new Map<MoveTree, number>();
    const stack: Array<{ node: MoveTree; children_pushed: boolean }> = [
        { node: root, children_pushed: false },
    ];

    while (stack.length) {
        const top = stack[stack.length - 1];
        if (!top.children_pushed) {
            top.children_pushed = true;
            const children = childrenInOrder(top.node);
            for (let i = children.length - 1; i >= 0; --i) {
                stack.push({ node: children[i], children_pushed: false });
            }
            continue;
        }

        stack.pop();
        let best = 0;
        for (const child of childrenInOrder(top.node)) {
            best = Math.max(best, (depths.get(child) ?? 0) + 1);
        }
        depths.set(top.node, best);
    }

    return depths;
}

/** Sorts the variations at every branch point, longest first. A trunk move
 *  stays the main line. Equal lengths keep their order. Returns true when
 *  the tree changed. */
export function promoteLongestVariationToMain(root: MoveTree): boolean {
    const depths = subtreeDepths(root);
    let changed = false;

    root.traverse((node) => {
        if (node.branches.length < 2) {
            return;
        }
        const ordered = [...node.branches].sort(
            (a, b) => (depths.get(b) ?? 0) - (depths.get(a) ?? 0),
        );
        if (ordered.some((branch, i) => branch !== node.branches[i])) {
            node.branches = ordered;
            changed = true;
        }
    });

    if (changed) {
        root.traverse((node) => {
            (node as unknown as MoveTreeWithHints).hint_next = undefined;
            node.line_color = -1;
        });
    }
    return changed;
}

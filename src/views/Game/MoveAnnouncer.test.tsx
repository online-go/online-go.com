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
import { act, cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom";
import * as preferences from "@/lib/preferences";
import { GobanController } from "@/lib/GobanController";
import { GobanControllerContext } from "./goban_context";
import { MoveAnnouncer } from "./MoveAnnouncer";

function renderAnnouncer() {
    const controller = new GobanController({
        game_id: 1,
        width: 19,
        height: 19,
        moves: [[15, 3]] as any,
    });
    render(
        <GobanControllerContext.Provider value={controller}>
            <MoveAnnouncer />
        </GobanControllerContext.Provider>,
    );
    return controller.goban;
}

type TestGoban = ReturnType<typeof renderAnnouncer>;

function playOfficialMove(goban: TestGoban, x: number, y: number) {
    act(() => {
        goban.engine.place(x, y, false, false, false, true, true);
        goban.engine.setLastOfficialMove();
        goban.emit("move-made");
    });
}

describe("MoveAnnouncer", () => {
    let speak: jest.Mock;

    beforeEach(() => {
        speak = jest.fn();
        (window as any).speechSynthesis = { speak, cancel: jest.fn() };
        (window as any).SpeechSynthesisUtterance = class {
            constructor(public text: string) {}
        };
    });

    afterEach(() => {
        preferences.set("accessibility.speak-moves", false);
        delete (window as any).speechSynthesis;
        delete (window as any).SpeechSynthesisUtterance;
    });

    test("says nothing about the moves that were already on the board", () => {
        renderAnnouncer();
        expect(screen.getByRole("status")).toHaveTextContent(/^$/);
    });

    test("announces the color and coordinates of each new move", () => {
        const goban = renderAnnouncer();
        playOfficialMove(goban, 3, 15);
        expect(screen.getByRole("status")).toHaveTextContent(/^White D4$/);
        playOfficialMove(goban, 15, 15);
        expect(screen.getByRole("status")).toHaveTextContent(/^Black Q4$/);
    });

    test("announces an undo", () => {
        const goban = renderAnnouncer();
        playOfficialMove(goban, 3, 15);
        act(() => {
            goban.emit("audio-undo-granted");
        });
        expect(screen.getByRole("status")).toHaveTextContent(/^Move undone$/);
    });

    test("announces a pass", () => {
        const goban = renderAnnouncer();
        playOfficialMove(goban, -1, -1);
        expect(screen.getByRole("status")).toHaveTextContent(/^White passes$/);
    });

    test("announces the new move while the user looks at an earlier position", () => {
        const goban = renderAnnouncer();
        act(() => {
            goban.engine.place(3, 15, false, false, false, true, true);
            goban.engine.setLastOfficialMove();
            goban.engine.jumpTo(goban.engine.move_tree);
            goban.emit("move-made");
        });
        expect(screen.getByRole("status")).toHaveTextContent(/^White D4$/);
    });

    test("speaks the move only when the preference is on", () => {
        const goban = renderAnnouncer();
        playOfficialMove(goban, 3, 15);
        expect(speak).not.toHaveBeenCalled();

        preferences.set("accessibility.speak-moves", true);
        playOfficialMove(goban, 15, 15);
        expect(speak).toHaveBeenCalledTimes(1);
        expect(speak.mock.calls[0][0].text).toBe("Black Q4");
    });

    test("says how many stones a move captures", () => {
        const goban = renderAnnouncer();
        // White plays A19, Black takes it from B19 and A18
        playOfficialMove(goban, 0, 0);
        playOfficialMove(goban, 1, 0);
        playOfficialMove(goban, 10, 10);
        expect(screen.getByRole("status")).toHaveTextContent(/^White L9$/);
        playOfficialMove(goban, 0, 1);
        expect(screen.getByRole("status")).toHaveTextContent(/^Black A18, 1 stone captured$/);
        playOfficialMove(goban, 11, 10);
        expect(screen.getByRole("status")).toHaveTextContent(/^White M9$/);
    });

    test("announces a move that was played while the connection was lost", () => {
        const goban = renderAnnouncer();
        act(() => {
            goban.load({ game_id: 1, width: 19, height: 19, moves: [[15, 3]] as any });
        });
        expect(screen.getByRole("status")).toHaveTextContent(/^$/);
        act(() => {
            goban.load({
                game_id: 1,
                width: 19,
                height: 19,
                moves: [
                    [15, 3],
                    [3, 15],
                ] as any,
            });
        });
        expect(screen.getByRole("status")).toHaveTextContent(/^White D4$/);
    });

    test("says how many moves were missed while the connection was lost", () => {
        const goban = renderAnnouncer();
        const game = { game_id: 1, width: 19, height: 19 };
        act(() => {
            goban.load({ ...game, moves: [[15, 3]] as any });
        });
        act(() => {
            goban.load({
                ...game,
                moves: [
                    [15, 3],
                    [3, 15],
                    [15, 15],
                ] as any,
            });
        });
        expect(screen.getByRole("status")).toHaveTextContent(/^2 moves played\. Black Q4$/);
    });

    test("stops listening when it is removed", () => {
        const goban = renderAnnouncer();
        const listeners = goban.listenerCount("move-made");
        cleanup();
        expect(goban.listenerCount("move-made")).toBe(listeners - 1);
    });
});

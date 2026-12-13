/*
 * Copyright (C)  Online-Go.com
 * Copyright (C)  Benjamin P. Jones
 */

import { Clock, prettyTime, threeClockText } from "./Clock";
import * as React from "react";
import { JGOFClock, JGOFPlayerClock, JGOFTimeControl, TestGoban } from "goban";
import { act, render } from "@testing-library/react";
import "@testing-library/jest-dom";

test("Byo-yomi with days and hours", () => {
    const goban = new TestGoban({
        time_control: {
            system: "byoyomi",
            speed: "correspondence",
            main_time: 6.048e8,
            periods: 5,
            period_time: 6.048e8,
            pause_on_weekends: false,
        },
    });

    const black_clock = {
        main_time: 0,
        periods_left: 5,
        period_time_left: 5.038e8, // 5 days 20hr
    };
    const white_clock = {
        main_time: 2.16e8, // 2.5 days
        periods_left: 5,
        period_time_left: 6.048e8, // 7 days
    };

    const { container } = render(<Clock goban={goban} color="white" />);
    act(() => {
        // Very hacky way to emit the clock event, but I don't want to start any timers...
        goban.emit("clock", {
            current_player: "black",

            /** Player ID of player to move */
            current_player_id: "12345",
            time_of_last_move: 1700000000,
            black_clock,
            white_clock,
            black_move_transmitting: 0,
            white_move_transmitting: 0,
        });
    });

    expect(container.querySelector(".main-time")).toHaveTextContent("2d 12h");
    expect(container.querySelector(".period-time")).toHaveTextContent("7 Days");
    expect(container.querySelector(".byo-yomi-periods")).toHaveTextContent("(5)");
});

test("A clock with no time control shows no time", () => {
    const goban = new TestGoban({
        time_control: {
            system: "none",
            speed: "correspondence",
            pause_on_weekends: false,
        },
    });

    const { container } = render(<Clock goban={goban} color="black" />);
    act(() => {
        goban.emit("clock", {
            current_player: "black",
            current_player_id: "12345",
            time_of_last_move: 1700000000,
            black_clock: { main_time: 0 },
            white_clock: { main_time: 0 },
            black_move_transmitting: 0,
            white_move_transmitting: 0,
        });
    });

    expect(container.querySelector(".Clock")).toBeInTheDocument();
    expect(container.querySelector(".main-time")).toBeNull();
    expect(container).not.toHaveTextContent("0.0");
});

test("prettyTime", () => {
    expect(prettyTime(0)).toBe("0.0");
    expect(prettyTime(5000)).toBe("0:05");
    expect(prettyTime(3.3e5)).toBe("5:30");
    expect(prettyTime(5.4e6)).toBe("1h 30m");
    expect(prettyTime(2.16e7)).toBe("6h 0m");
    expect(prettyTime(1.296e8)).toBe("36h");
    expect(prettyTime(2.16e8)).toBe("2d 12h");
    expect(prettyTime(2.592e8)).toBe("3 Days");
});

test("prettyTime bad input", () => {
    expect(prettyTime(NaN)).toBe("0.0");
    expect(prettyTime(-1)).toBe("0.0");
    expect(prettyTime(Infinity)).toBe("Infinity Days");
});

describe("threeClockText", () => {
    const clock = (black: Partial<JGOFPlayerClock>, extra: Partial<JGOFClock> = {}): JGOFClock =>
        ({
            game_id: 1,
            current_player: "white",
            current_player_id: "2",
            time_of_last_move: 0,
            paused_since: 0,
            black_clock: { main_time: 0, ...black },
            white_clock: { main_time: 0 },
            ...extra,
        }) as JGOFClock;

    test("shows main time alone for Fischer and simple clocks", () => {
        const fischer = { system: "fischer" } as JGOFTimeControl;
        expect(threeClockText(clock({ main_time: 3.3e5 }), "black", fischer)).toEqual({
            main: "5:30",
        });
    });

    test("shows byo-yomi periods under the main time, then the period time once it runs out", () => {
        const byoyomi = { system: "byoyomi" } as JGOFTimeControl;
        expect(
            threeClockText(
                clock({ main_time: 3.3e5, period_time_left: 30000, periods_left: 5 }),
                "black",
                byoyomi,
            ),
        ).toEqual({ main: "5:30", overtime: "+ 0:30 (5)" });
        expect(
            threeClockText(
                clock({ main_time: 0, period_time_left: 25000, periods_left: 3 }),
                "black",
                byoyomi,
            ),
        ).toEqual({ main: "0:25", overtime: "(3)" });
        expect(
            threeClockText(
                clock({ main_time: 0, period_time_left: 9000, periods_left: 1 }),
                "black",
                byoyomi,
            ),
        ).toEqual({ main: "0:09", overtime: "(SD)" });
    });

    test("shows the Canadian block under the main time, then on its own", () => {
        const canadian = { system: "canadian" } as JGOFTimeControl;
        expect(
            threeClockText(
                clock({ main_time: 6e4, block_time_left: 3e5, moves_left: 10 }),
                "black",
                canadian,
            ),
        ).toEqual({ main: "1:00", overtime: "+ 5:00/10" });
        expect(
            threeClockText(
                clock({ main_time: 0, block_time_left: 1.2e5, moves_left: 4 }),
                "black",
                canadian,
            ),
        ).toEqual({ main: "2:00/4" });
    });

    test("shows the time left to make the first move", () => {
        expect(
            threeClockText(
                clock(
                    { main_time: 3.3e5 },
                    { start_mode: true, current_player: "black", start_time_left: 20000 },
                ),
                "black",
            ),
        ).toEqual({ main: "0:20" });
    });
});

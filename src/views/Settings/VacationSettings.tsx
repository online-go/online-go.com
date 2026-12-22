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

import { _, interpolate, ngettext, pgettext } from "@/lib/translate";
import { get, put, del, abort_requests_in_flight } from "@/lib/requests";
import { errorAlerter } from "@/lib/misc";
import * as data from "@/lib/data";
import * as preferences from "@/lib/preferences";
import { usePreference } from "@/lib/preferences";

import { durationString } from "@/components/TimeControl";
import { Toggle } from "@/components/Toggle";

import { SettingGroupPageProps, PreferenceLine } from "@/lib/SettingsCommon";

interface DisableVacationGame {
    id: number;
    name: string;
}

export function VacationSettings(props: SettingGroupPageProps): React.ReactElement {
    const [vacation_left, set_vacation_left]: [number, (x: number) => void] = React.useState(
        props.state.profile.vacation_left - (Date.now() - props.vacation_base_time) / 1000,
    );
    const [disable_vacation_games, set_disable_vacation_games] = React.useState<
        DisableVacationGame[]
    >([]);
    const [auto_exit_vacation_on_move] = usePreference("auto-exit-vacation-on-move");

    React.useEffect(() => {
        const vacation_interval = setInterval(() => {
            if (props.state.profile.on_vacation) {
                set_vacation_left(
                    props.state.profile.vacation_left -
                        (Date.now() - props.vacation_base_time) / 1000,
                );
            }
        }, 1000);

        return function cleanup() {
            clearInterval(vacation_interval);
        };
    });

    React.useEffect(() => {
        let canceled = false;
        get("ui/overview")
            .then((result: { active_games: rest_api.players.full.Game[] }) => {
                if (!canceled) {
                    const games = result.active_games.filter(
                        (g) => g.disable_vacation && (g.time_per_move ?? 0) >= 3600,
                    );
                    set_disable_vacation_games(games.map((g) => ({ id: g.id, name: g.name })));
                }
            })
            .catch((err) => {
                if (!canceled) {
                    errorAlerter(err);
                }
            });
        return () => {
            canceled = true;
            abort_requests_in_flight("ui/overview");
        };
    }, []);

    function endVacation() {
        del("me/vacation")
            .then(() => props.refresh())
            .catch(errorAlerter);
    }
    function startVacation() {
        put("me/vacation")
            .then(() => props.refresh())
            .catch(errorAlerter);
    }

    const vacation_string =
        vacation_left > 0 ? durationString(vacation_left) : "0 " + _("Seconds").toLowerCase();

    return (
        <div>
            <h3>
                {props.state.profile.on_vacation ? (
                    <span className="vacation-status">
                        <i className="fa fa-smile-o"></i>
                        &nbsp; {_("You are on vacation")} &nbsp;
                        <i className="fa fa-smile-o"></i>
                    </span>
                ) : (
                    <span>{_("Vacation Control")}</span>
                )}
            </h3>
            <div className="vacation-container">
                <div>
                    {props.state.profile.on_vacation ? (
                        <button onClick={endVacation} className="primary">
                            {_("End vacation")}
                        </button>
                    ) : (
                        <button onClick={startVacation} className="primary">
                            {_("Go on vacation")}
                        </button>
                    )}
                </div>

                <div>
                    {(!props.state.profile.on_vacation || null) && (
                        <i>
                            {_(
                                "This will pause any correspondence games you are in until you end your vacation",
                            )}
                        </i>
                    )}
                </div>

                <div>
                    {interpolate(_("You have {{vacation_left}} of vacation available"), {
                        vacation_left: vacation_string,
                    })}
                </div>

                <div className="vacation-accrual">
                    <i>
                        {pgettext(
                            "How vacation time is earned",
                            "Vacation builds up while you have a correspondence game in progress, and is added to your balance each time one of your games ends without you timing out. Timing out forfeits what had built up since your last finished game.",
                        )}
                    </i>
                    {props.state.profile.vacation_accruing === true && (
                        <div>
                            {pgettext(
                                "Shown when vacation is currently building up",
                                "Vacation is building up now.",
                            )}
                        </div>
                    )}
                    {props.state.profile.vacation_accruing === false &&
                        !props.state.profile.on_vacation && (
                            <div>
                                {pgettext(
                                    "Shown when vacation is not currently building up",
                                    "Vacation is not building up now: you have no correspondence game in progress.",
                                )}
                            </div>
                        )}
                </div>
            </div>

            {disable_vacation_games.length > 0 && (
                <div className="disable-vacation-warning">
                    <i className="fa fa-exclamation-triangle"></i>{" "}
                    {interpolate(
                        ngettext(
                            "You have {{count}} active correspondence game that will not be paused by vacation:",
                            "You have {{count}} active correspondence games that will not be paused by vacation:",
                            disable_vacation_games.length,
                        ),
                        { count: disable_vacation_games.length },
                    )}
                    <ul>
                        {disable_vacation_games.map((g) => (
                            <li key={g.id}>
                                <a href={`/game/${g.id}`}>{g.name || `#${g.id}`}</a>
                            </li>
                        ))}
                    </ul>
                </div>
            )}

            <PreferenceLine
                title={_("Auto-vacation")}
                description={_(
                    "Automatically turn on vacation before timing out a correspondence game.",
                )}
            >
                <Toggle
                    checked={props.state.profile.auto_vacation ?? true}
                    onChange={(checked) => {
                        put("me/settings", {
                            site_preferences: { auto_vacation: checked },
                        })
                            .then(() => props.refresh())
                            .catch(errorAlerter);
                    }}
                />
            </PreferenceLine>

            <PreferenceLine
                title={pgettext("Vacation setting", "Auto-exit vacation on move")}
                description={pgettext(
                    "Vacation setting",
                    "Automatically exit vacation mode when making a move in a correspondence game.",
                )}
            >
                <Toggle
                    checked={auto_exit_vacation_on_move}
                    onChange={(checked) => {
                        preferences.set(
                            "auto-exit-vacation-on-move",
                            checked,
                            data.Replication.REMOTE_OVERWRITES_LOCAL,
                        );
                    }}
                />
            </PreferenceLine>
        </div>
    );
}

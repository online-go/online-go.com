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

import React from "react";

import { HelpFlow, HelpItem } from "react-dynamic-help";

import { llm_pgettext } from "@/lib/translate";

export function EscapingVoteIntro(): React.ReactElement {
    return (
        <HelpFlow
            id="escaping-vote-intro"
            showInitially={false}
            description={llm_pgettext("Name of a dynamic help flow", "Escaping Vote Introduction")}
        >
            <HelpItem target="escaped-option" position="bottom-left">
                <div>
                    {llm_pgettext(
                        "Help message introducing the simplified escaping vote to community moderators",
                        "You now vote only on whether the accused stopped playing. The system chooses the warning. Escalate, with a reason, if something else is needed.",
                    )}
                </div>
            </HelpItem>
        </HelpFlow>
    );
}

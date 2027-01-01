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
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import * as data from "@/lib/data";
import type { ChatMessage } from "@/lib/chat_manager";
import { ChatLine } from "./ChatLine";

jest.mock("@/components/Player", () => ({
    Player: ({ user }: { user: { username: string } }) => <span>{user.username}</span>,
}));

function systemBodyFrom(sender: Partial<ChatMessage>): ChatMessage {
    return {
        channel: "global-english",
        id: 9,
        username: "Mallory",
        ranking: 0,
        professional: false,
        ui_class: "",
        message: {
            i: "message-1",
            t: 100,
            m: {
                type: "system",
                text: "Verify at https://example.com/verify",
                links: [{ text: "Verify", href: "/verify" }],
            },
        },
        ...sender,
    };
}

describe("ChatLine system bodies", () => {
    beforeEach(() => {
        data.set("config.user", { id: 1, username: "Reader" } as rest_api.UserConfig);
    });

    it("shows a user's system body as that user's own plain line", () => {
        const { container } = render(<ChatLine line={systemBodyFrom({})} />, {
            wrapper: MemoryRouter,
        });
        expect(container.querySelector(".chat-line.system")).toBeNull();
        expect(container.querySelector(".chat-line.chat-user-9 .timestamp")).not.toBeNull();
        expect(screen.getByText("Mallory")).toBeInTheDocument();
        expect(screen.getByText("Verify at https://example.com/verify")).toBeInTheDocument();
        expect(screen.queryByRole("link")).toBeNull();
    });

    it.each([
        { id: 0, username: "<system>" },
        { id: 9, system: true },
    ])("shows a server line as a system line: %o", (sender) => {
        const { container } = render(<ChatLine line={systemBodyFrom(sender)} />, {
            wrapper: MemoryRouter,
        });
        expect(container.querySelector(".chat-line.system")).not.toBeNull();
        expect(screen.queryByText("Mallory")).toBeNull();
    });
});

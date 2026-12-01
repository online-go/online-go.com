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
import { _ } from "@/lib/translate";
import { PopOver, popover } from "@/lib/popover";
import {
    BlockState,
    getBlocks,
    setIgnore,
    setGameBlock,
    setAnnouncementBlock,
} from "./BlockPlayer";
import "./BlockPlayerModal.css";

interface BlockPlayerModalProperties {
    playerId: number;
    inline?: boolean;
    onlyAnnouncements?: boolean; // only show block announcements line
}

export class BlockPlayerModal extends React.PureComponent<BlockPlayerModalProperties, BlockState> {
    constructor(props: BlockPlayerModalProperties) {
        super(props);

        this.state = Object.assign({}, getBlocks(this.props.playerId));
    }

    componentDidUpdate(prev_props: BlockPlayerModalProperties) {
        if (this.props.playerId !== prev_props.playerId) {
            this.setState(getBlocks(this.props.playerId));
        }
    }

    // Changing any option makes the block the player's own, so the automatic note goes
    toggleChatBlock = () => {
        setIgnore(this.props.playerId, !this.state.block_chat);
        this.setState({ block_chat: !this.state.block_chat, automatic: false });
    };

    toggleGameBlock = () => {
        setGameBlock(this.props.playerId, !this.state.block_games);
        this.setState({ block_games: !this.state.block_games, automatic: false });
    };

    toggleAnnouncementBlock = () => {
        setAnnouncementBlock(this.props.playerId, !this.state.block_announcements);
        this.setState({ block_announcements: !this.state.block_announcements, automatic: false });
    };

    render() {
        const show_block_chat = !this.props.onlyAnnouncements;
        const show_block_game = !this.props.onlyAnnouncements;
        const show_block_announcements = true;

        return (
            <div className={"BlockPlayerModal" + (this.props.inline ? " inline" : "")}>
                <div className="details">
                    {show_block_chat && (
                        <div className="block-option">
                            <input
                                id={"block-chat-" + this.props.playerId}
                                type="checkbox"
                                checked={this.state.block_chat || false}
                                onChange={this.toggleChatBlock}
                            />
                            <label htmlFor={"block-chat-" + this.props.playerId}>
                                {_("Ignore chats and private messages")}
                            </label>
                        </div>
                    )}
                    {show_block_game && (
                        <div className="block-option">
                            <input
                                id={"block-game-" + this.props.playerId}
                                type="checkbox"
                                checked={this.state.block_games || false}
                                onChange={this.toggleGameBlock}
                            />
                            <label htmlFor={"block-game-" + this.props.playerId}>
                                {_("Block user from making games with me")}
                            </label>
                        </div>
                    )}
                    {show_block_announcements && (
                        <div className="block-option">
                            <input
                                id={"block-announcements-" + this.props.playerId}
                                type="checkbox"
                                checked={this.state.block_announcements || false}
                                onChange={this.toggleAnnouncementBlock}
                            />
                            <label htmlFor={"block-announcements-" + this.props.playerId}>
                                {_("Block announcements from this person")}
                            </label>
                        </div>
                    )}
                    {this.state.automatic && (
                        <div className="automatic-block">
                            {_("Blocked automatically because this account is new")}
                        </div>
                    )}
                </div>
            </div>
        );
    }
}

export function openBlockPlayerControls(
    ev: { target: HTMLElement } | React.MouseEvent<HTMLElement>,
    user_id: number,
): PopOver {
    const elt = ev.target;
    if (!(elt instanceof HTMLElement)) {
        return popover({
            elt: <BlockPlayerModal playerId={user_id} />,
            at: { x: 0, y: 0 },
            minWidth: 300,
            minHeight: 50,
        });
    }
    const rect = elt.getBoundingClientRect();

    return popover({
        elt: <BlockPlayerModal playerId={user_id} />,
        at: { x: rect.left, y: rect.top + elt.offsetHeight },
        minWidth: 300,
        minHeight: 50,
    });
}

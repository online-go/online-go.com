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

import { ogsTest } from "@helpers";

import { cmVoteOnOwnReportTest } from "./cm-vote-on-own-report";
import { cmShowOnlyPostEscalationVotesTest } from "./cm-show-only-post-escalation-votes";
import { cmVoteWarnNotAITest } from "./cm-vote-warn-not-ai";
import { cmAckWarningTest } from "./cm-ack-warning";
import { cmAiAssessDismissTest } from "./cm-ai-assess-dismiss";
import { cmVoteSuspendUserTest } from "./cm-vote-suspend-user";
import { cmVoteNoSandbaggingTest } from "./cm-vote-no-sandbagging";
import { cmVoteWarnAnnulSandbaggingTest } from "./cm-vote-warn-annul-sandbagging";
import { cmVoteEscalateSandbaggingTest } from "./cm-vote-escalate-sandbagging";
import { cmSandbaggingAccusedWonTest } from "./cm-sandbagging-accused-won";
import { cmLastWarningInfoTest } from "./cm-last-warning-info";
import { cmEscapeRateGameAnchorTest } from "./cm-escape-rate-game-anchor";
import { cmEscapedInformalWarningTest } from "./cm-escaped-informal-warning";
import { cmEscapedFormalWarningTest } from "./cm-escaped-formal-warning";
import { cmEscapedAutoEscalationTest } from "./cm-escaped-auto-escalation";
import { cmEscapingQueueNotSerialisedTest } from "./cm-escaping-queue-not-serialised";
import { cmEscapingCancelledGameTest } from "./cm-escaping-cancelled-game";
import { cmEscalatedEscapingAllOptionsTest } from "./cm-escalated-escaping-all-options";
import { cmSandbaggingInProgressGameTest } from "./cm-sandbagging-in-progress-game";
import { cmFileMaliciousReportTest } from "./cm-file-malicious-report";
import { cmVoteNoMaliciousReportTest } from "./cm-vote-no-malicious-report";
import { cmVoteWarnMaliciousReporterTest } from "./cm-vote-warn-malicious-reporter";
import { cmMaliciousReportQueueVisibilityTest } from "./cm-malicious-report-queue-visibility";
import { cmMaliciousReportEscalationTest } from "./cm-malicious-report-escalation";
import { cmCallStalledGameWarnsStallerTest } from "./cm-call-stalled-game-warns-staller";
import { cmVoteNotThrownCancelledTest } from "./cm-vote-not-thrown-cancelled";

ogsTest.describe("@CM Community Moderation Tests", () => {
    ogsTest("CM Vote on own report", cmVoteOnOwnReportTest);
    ogsTest("Show only post-escalation votes", cmShowOnlyPostEscalationVotesTest);
    ogsTest("Warn when AI report is unfounded", cmVoteWarnNotAITest);
    ogsTest("Acknowledge warnings", cmAckWarningTest);
    ogsTest("Dismiss AI reports as AI Assessor", cmAiAssessDismissTest);
    ogsTest("Vote to suspend users with human-readable ban reasons", cmVoteSuspendUserTest);
    ogsTest("Vote no sandbagging evident", cmVoteNoSandbaggingTest);
    ogsTest("Vote warn and annul sandbagged game", cmVoteWarnAnnulSandbaggingTest);
    ogsTest("Vote escalate sandbagging to moderators", cmVoteEscalateSandbaggingTest);
    ogsTest("Only Sandbagging is offered when the accused won", cmSandbaggingAccusedWonTest);
    ogsTest("@Slow Last warning info shown on repeat offender reports", cmLastWarningInfoTest);
    ogsTest(
        "@Slow Escape rate window is anchored to the reported game",
        cmEscapeRateGameAnchorTest,
    );
    ogsTest(
        "Escaped vote gives an informal warning at a tolerable escape rate",
        cmEscapedInformalWarningTest,
    );
    ogsTest(
        "Escaped vote gives a formal warning over the rate with no acknowledged warning",
        cmEscapedFormalWarningTest,
    );
    ogsTest(
        "Escaped vote escalates for a final warning after an acknowledged warning",
        cmEscapedAutoEscalationTest,
    );
    ogsTest(
        "CM queue shows every pending escaping report for the same accused",
        cmEscapingQueueNotSerialisedTest,
    );
    ogsTest(
        "Escaping report on a cancelled game is blocked in the report dialog",
        cmEscapingCancelledGameTest,
    );
    ogsTest(
        "Escalated escaping report shows all voting options",
        cmEscalatedEscapingAllOptionsTest,
    );
    ogsTest("Only Sandbagging is offered on an in-progress game", cmSandbaggingInProgressGameTest);
    ogsTest("File a malicious report from the report view", cmFileMaliciousReportTest);
    ogsTest("Vote no malicious report", cmVoteNoMaliciousReportTest);
    ogsTest("Vote warn malicious reporter", cmVoteWarnMaliciousReporterTest);
    ogsTest(
        "Malicious report queue visibility and type-selector filter",
        cmMaliciousReportQueueVisibilityTest,
    );
    ogsTest("Malicious report escalation flow", cmMaliciousReportEscalationTest);
    ogsTest(
        "CM call-stalled-game warns the staller, not the escaper",
        cmCallStalledGameWarnsStallerTest,
    );
    ogsTest("Vote not a thrown game, they cancelled", cmVoteNotThrownCancelledTest);
});

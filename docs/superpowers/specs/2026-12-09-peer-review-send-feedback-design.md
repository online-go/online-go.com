# Peer Review: send feedback once

## Intent

A requester who has received a peer review needs a clear way to finish: rate it, optionally comment, and send. Today the panel keeps asking "Rate this review" after a save, the reviewer is notified on the first save while the requester may still be editing, and the feedback freezes whenever the reviewer happens to open it. The requester cannot tell when they are done, and the reviewer can see half-finished feedback.

## Goals

- One action, "Send to reviewer", stores the feedback, freezes it and notifies the reviewer.
- Nothing reaches the reviewer, the stats or the honorific before that action.
- After sending, the requester sees that they are finished.
- Unsent text survives a page reload.

## Non-goals

- Editing feedback after it is sent.
- A server-side draft.
- Changing the feedback window, the cron, the score or the honorific rules.

## Anti-goals

- A reviewer seeing a rating the requester has not sent.
- A reviewer notified about feedback that later changes.
- A requester losing a long comment to a reload before they sent it.

## Constraints

- The feature is dark on production; the API has no consumers outside this repo and ogs.
- Two repositories, both branched from main after the site-text work merged. The ogs change lands first; the online-go.com pull request says `Depends on online-go/ogs#<n>.`
- All user-visible strings translated. Nothing here is "see once", so no new help flow; the existing intro flow gets one more item.

## Approaches

1. **Send once, no draft** (picked). One call stores, freezes and notifies. The browser keeps unsent text. The freeze-on-read machinery goes away.
2. **Draft then send.** "Save" keeps a server draft hidden from the reviewer, "Send" delivers. Needs a draft flag, a stats exclusion, and a rule for an unsent draft at window close. The comment is optional and short, so the extra state buys little.
3. **Keep the model, change the words.** Rename the heading after a save. Does not fix the early notification or the reviewer seeing unsent feedback. Dropped.

## Behaviour

### Backend (ogs, `peer_review`)

- `rate()` becomes `send()`. It creates the feedback row with `sent_at = now` and notifies the reviewer, inside the window and only when no row exists. A second send fails with `peer_review_feedback_sent` ("Feedback has already been sent"). The window checks and the score and length validation stay as they are.
- `delivered_at` is renamed `sent_at`, and the API field `delivered` becomes `sent`. `mark_delivered` and `deliver_on_read` are removed, and the review lookup and the completed list no longer call them. Reading never changes state.
- Data migration: rows with no `sent_at` that are not `none_provided` get `sent_at = updated`. The reviewer could already see them.
- Stats need no change: every row with a score is now a sent row.
- `docs/peer-review.md` Feedback section says the new rule.

### Requester panel (online-go.com, `PeerReviewFeedbackPanel`)

- Window not yet open: unchanged.
- Window open, nothing sent: heading "Rate this review", rating guidelines pulldown, stars, comment box, character count, "Feedback closes …", and one button, "Send to reviewer", disabled until a rating is chosen. A short line under the controls: "You cannot change your feedback after sending."
- Sent: the heading is no longer "Rate this review"; it reads "Your feedback". Then the stars read-only, and directly below them the rating guidelines pulldown, de-emphasised (smaller, muted text) since it is now reference material rather than an instruction. Then the comment shown read-only and the state line "Sent to reviewer".
- Window closed unsent: unchanged ("The feedback window has closed").
- Unsent rating and text are kept in browser-local storage keyed by request id, through the project's local data layer, and cleared on send.
- The intro help flow gains a fourth item: "When you are done, click Send to reviewer. You cannot change your feedback after that."

### Reviewer side

- The panel says "Awaiting feedback" until the requester sends, then shows the rating and comment. Unchanged otherwise, as is the completed tab.

### Tests

- ogs: `feedback_test` / `views_test` cover send-once, second send refused, reads not freezing, the migration default.
- online-go.com: panel tests for the three requester states and the local draft; the e2e `request-claim-submit` presses "Send to reviewer" and expects "Sent to reviewer" without the reload loop.

## Left to the builder

Styling of the read-only comment and the state line; exact test names; the local storage key name.

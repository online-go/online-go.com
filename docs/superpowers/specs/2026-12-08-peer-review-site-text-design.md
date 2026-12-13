# Peer review site text

Date: 2026-12-08. Repos: `ogs-ui` (most of the work) and `ogs` (one public endpoint).

## Intent

The Peer Review feature owner (tonybe) has written the player-facing text for the
feature in the Google Doc "Peer Review site text". They want the existing pages
kept short, with the detailed material embedded in the page but hidden in
pulldowns until a reader opens them. This work puts that text on the site.

The text itself is transcribed in `2026-12-08-peer-review-site-text-copy.md`
beside this document, with the doc's pulldown markers. Build from that file,
not from memory of the doc.

The feature itself is built and documented in `ogs/docs/peer-review.md`. Today
the two information pages carry a paragraph or three bullets each, and the
rating panel on a submitted review has no guidance at all. Players arriving at
the feature have nothing that explains the rank differential, what a good
review looks like, or what the 1 to 5 rating means.

## Goals

- The Request page, the Join page and the rating panel carry tonybe's text, in
  his wording, with the detail in collapsed sections as the doc marks them.
- Every number and table on those pages that an operator can change in the OGS
  Admin site (rank table, honorific table and names, 9x9 floor, claim and grace
  hours, cooldown, feedback window) is rendered from the live settings, so the
  pages stay true after a settings edit.
- A requester sees a short once-only introduction to giving feedback the first
  time they open a submitted review, and can always open the rating guidelines
  from the panel afterwards.
- Existing behaviour, button labels and e2e tests are untouched.

## Non-goals

- No text-editing feature. The prose is code and changes through a pull request.
- No new pages or routes. The doc's "Become a Peer Reviewer" and "Peer Review
  Guide" are one page here, as they already are at `/peer-review/join`.
- No screenshots. The doc marks two placeholders for them; they are left out
  until the feature owner supplies images.
- No change to the nav menu titles, which already match the doc's intent.
- No change to how settings are edited or validated.

## Anti-goals

- A page that states a rule the system does not enforce, or a number that
  disagrees with the settings row, is a failure even if it reads well.
- A once-only guide that persists its own "seen" flag is a failure: all
  see-once UI in ogs-ui goes through React Dynamic Help.
- Walls of text. If a section is not in a pulldown in the doc, it stays short.

## Constraints

- All user-visible strings are translated. Short labels, headings and
  interpolated sentences use `pgettext`. The long prose paragraphs use
  `llm_pgettext`, which hands them to automatic translation rather than to the
  volunteer translators.
- One component per file, each with its own CSS, PostCSS nested syntax.
- The e2e suite drives the Join page and the rating panel by button names
  ("I agree, join the pool", "Rejoin the pool", "Open my queue", "Save") and by
  texts ("Feedback closes", "Saved", "Delivered"). Those stay exactly as they are.
- The doc keeps two placeholders that are still to be decided: the completion
  percentage ("A%") and the 9x9 rank floor ("B kyu"). The floor exists as a
  setting and is rendered live. The percentage is not a rule the system has;
  it is rendered as the doc writes it, marked in code as a placeholder, and
  the feature owner decides its fate during review of the pull request.
- Honorific names are data on the production settings row. Renaming "Welcome
  Rev" to "Welcome Reviewer" is an admin edit, not part of this work. The
  pages render whatever the row says.

## Approaches considered

1. **Static copy.** Every number and table name is a translated string.
   Cheapest, one repo. Drifts silently the first time an operator edits a
   setting, and the honorific list on the Join page would already disagree
   with the leaderboard if the names are renamed in production.
2. **Everything live, through the `ui/config` block.** Extend the `peer_review`
   block that every page load already receives with the two tables and the
   thresholds. No extra request on the docs pages, but around forty extra
   table entries on every page load of the site, for pages few people visit.
3. **Hybrid: prose static, settings live, through a dedicated public read.**
   Prose has no live source and must be a string literal to be translated.
   The tables and numbers already have a live source. A small public GET on
   the peer review API serves them to the two pages and the panel only.

Picked: 3. The user agreed the prose should be static and the operator-owned
values live.

## Design

### Backend (`ogs`)

A new public, read-only endpoint:

`GET /api/v1/peer_review/rules`

- `permission_classes = (AllowAny,)`, like the public request list.
- Reads `get_cached_settings()` and returns:
  `rank_restrictions`, `min_reviewer_rank`, `claim_hours`, `grace_hours`,
  `cooldown_days`, `min_rank_for_9x9`, `feedback_hours`, `rank_table`,
  `honorific_table`.
- Does not return `enabled`, `inactive_days` or `feedback_max_chars`; the
  pages have no use for them and `enabled` already travels in `ui/config`.
- Served while dark too: the pages are reachable by URL while dark, and the
  tables are not sensitive.
- The honorific table is served as stored (name, band, min_reviews,
  min_score, outreach). The client formats it.

Tests, in `views_test.py`: anonymous GET returns 200 with the tables and the
numbers matching the settings row; a changed setting is reflected after the
cache is cleared the way the admin POST clears it. `ogs/docs/peer-review.md`
gains the endpoint in its Endpoints list and a line under Rules saying the
public pages render these values from it.

### Frontend (`ogs-ui`)

#### Shared collapsible

`src/components/Collapsible/Collapsible.tsx` (+ `.css`), modelled on
`GobanThemePicker/ThemeAdvancedSection.tsx`:

```tsx
<Collapsible summary={pgettext(..., "Expand here for more information")} defaultOpen={false}>
    ...children...
</Collapsible>
```

A `<button type="button" aria-expanded>` with a caret icon and the summary
text; children render only while open. No animation. `ThemeAdvancedSection`
is left alone (its replacement by `Collapsible` is a tidy-up for another day).

#### Rules data

- `types.ts`: `PeerReviewRules` matching the endpoint, with `HonorificRow`
  (`name`, `band: "pro" | {min, max} | null`, `min_reviews`, `min_score`,
  `outreach: {band: "ddk" | "sdk", share} | null`).
- `api.ts`: `fetchRules(): Promise<PeerReviewRules>`.
- `usePeerReviewRules.ts`: a hook returning `{ rules, loaded }`. One in-flight
  promise shared at module level so the Join page and the panel do not fetch
  twice in a session. A failed fetch resolves to `rules: null`; the pages then
  show their prose and omit the tables with one line saying the current
  values could not be loaded. This keeps the pages usable if the endpoint is
  missing.

#### Display components, in `src/views/PeerReview/`

- `RankTable.tsx`: two columns, "Reviewer rank" and "Strongest requester they
  may see", one row per `rank_table` entry at or above `min_reviewer_rank`,
  strongest first, ranks through `longRankString` ("9 Dan", "15 Kyu"), which
  matches the doc's table and the e2e assertion below. Below it the doc's example
  sentence, interpolated from the first and last rows. When
  `rank_restrictions` is off, a line saying every reviewer currently sees the
  whole range replaces the table.
- `HonorificTable.tsx`: one row per honorific in table order with the name,
  the band ("Professional", a rank range, or "Any rank"), minimum reviews,
  minimum score ("none" when null) and outreach ("30% of reviews from 25 kyu
  to 10 kyu requesters", or "none").
- `RatingGuidelines.tsx`: the static 5 to 1 list from the doc, used on the
  Join page and in the rating panel.

#### Request page (`RequestInfoPage.tsx`)

Rewritten to the doc's "Request a Peer Review" text:

```
Request a peer review
[AvailabilityNotice]
  intro prose (six short paragraphs, llm_pgettext)
  "Requesting a Peer Review is easy:" four steps, step 1 linking to the
      player's own profile when signed in
  "You can request one review every {{days}} days. You will receive ..."  (cooldown_days)
  "Take a look at the Peer Review Queue for current wait times."  -> /peer-review
  ▸ Expand here for more information
      "In order to request a peer review, your game must meet the following criteria:"
      - finished, and A% complete (placeholder, as written)
      - 9x9 reviews are available for {{rank}} and above ... Life and Death
        Puzzles -> /puzzles                                   (min_rank_for_9x9)
      - played on a 9x9, 13x13 or 19x19 board, not against a bot, not private
      - one request waiting at a time
```

The last two bullets are not in the doc. They are rules the server enforces,
and a criteria list that omits them would be wrong, so they are added. The
feature owner can cut them in review.

When `rank_restrictions` is off the server lifts the 9x9 floor, so the 9x9
bullet is hidden then, for the same reason.

#### Join page (`JoinPage.tsx`)

Rewritten to the doc's "Become a Peer Reviewer" and "Peer Review Guide"
sections, in that order, with the join controls where the doc puts the JOIN
button:

```
Become a peer reviewer
[AvailabilityNotice]
  intro prose (same six paragraphs as the Request page, shared component)
  "Becoming a peer reviewer is easy:" read the guide below, click Join
  --- Peer review guide ---
  1. Rank differential  (short paragraph)
     ▸ Expand to see the rank table            -> RankTable
  2. Peer review guide  (short paragraph)
     ▸ Expand here to see the DOs and DON'Ts   -> the doc's lists;
         "complete each review within {{hours}} hours ... {{grace}} hours
         before it returns to the queue"       (claim_hours, grace_hours)
  --- Become a peer reviewer ---
  "When you are ready, please click the Join button below. ..."
  [ I agree, join the pool | Rejoin the pool | Open my queue / Leave the pool ]
  ▸ Expand here to learn about the review rating and honorific system
      "Reviewer feedback and rank system" prose
      RatingGuidelines
      "The reviewer score is the average ..."
      HonorificTable
```

The intro prose lives in one component, `PeerReviewIntro.tsx`, used by both
pages, so the six paragraphs are translated once.

The doc's "DO" list says to use an AI tool of choice and machine translation,
and the "DON'T" list says not to have an LLM write the review. Both are kept
as written.

#### Rating panel (`Game/PeerReviewFeedbackPanel.tsx`)

In the requester branch, above the stars:

```
Rate this review
▸ Expand here to see the rating guidelines   -> RatingGuidelines
★★★★★
[textarea] ...
```

The panel's root div registers a Dynamic Help target
`peer-review-feedback-panel`. When the loaded status has `role === "requester"`
and `state === "submitted"`, the panel calls
`triggerFlow("peer-review-feedback-intro")` once per mount. React Dynamic Help
ignores a trigger for a flow that has already been shown, so no extra guard is
needed.

#### Game page (`Game/PeerReviewRequest.tsx`)

Added after the first review of the built pages. On a finished game that was
not eligible (9x9 below the rank floor, non-standard board, bot opponent,
private game) the game page used to show the refusal reason in plain text
where the button would be. The Request page's criteria pulldown now explains
those rules, and on the game page the line answered a question the player was
not asking, so those four refusals render nothing. The cooldown refusal, which
the original brief asked for, still shows its countdown; the remaining
refusals (not a player, not finished, already requested, request open) are
unchanged.

#### Help flow (`views/HelpFlows/PeerReviewFeedbackIntro.tsx`)

`<HelpFlow id="peer-review-feedback-intro" showInitially={false}>` with three
items on `peer-review-feedback-panel`, from the doc's "Providing Feedback to
Peer Reviewers" text:

1. Please take the time to rate your review; this builds the reviewer's
   reputation over time.
2. Feedback is a required 1 to 5 rating and an optional comment only the
   reviewer sees.
3. Open "rating guidelines" above the stars if you are unsure what the
   numbers mean.

Registered in `HelpFlows.tsx` with the others. React Dynamic Help records that
it was shown, so it appears once and can be replayed from the help menu.

### Tests

ogs-ui, jest:

- `Collapsible.test.tsx`: closed by default, children absent; click shows
  them and flips `aria-expanded`; `defaultOpen` honoured.
- `RankTable.test.tsx`: given a small table and cutoff, rows below the cutoff
  are omitted, ranks are formatted, the example sentence uses the end rows;
  the `rank_restrictions` off message.
- `HonorificTable.test.tsx`: band and outreach formatting for a pro row, a
  ranged row and an unconditional row.
- `PeerReviewFeedbackPanel.test.tsx` (existing): the requester branch shows the
  guidelines toggle; the reviewer branch does not; the flow is triggered for a
  requester on a submitted review and not for a reviewer.

ogs, pytest: the endpoint tests above.

e2e: the existing `request-claim-submit` test must pass unchanged. One
assertion is added to it on the Join page: expanding the rank table shows the
"9 dan" row. No new test file; the set-up is the expensive part and this test
already visits the page.

### Pull requests

- `ogs`: the endpoint, its tests and the durable doc update. Small.
- `ogs-ui`: everything else. Its description says `Depends on online-go/ogs#<n>.`
  The pages degrade without the endpoint, but the e2e assertion on the rank
  table needs it, so the dependency is declared.

### Left to the builder

- Exact CSS for the tables and the collapsible, matching the existing
  `QueueTab` and `ReviewersTab` tables.
- Whether the honorific table's band column reads better as "15 kyu to 10 kyu"
  or "10 kyu to 15 kyu"; pick one and use it in both tables.
- The precise split of the six intro paragraphs into `llm_pgettext` calls (one
  per paragraph is the expectation).
- The `pgettext` contexts, following the file's existing style.

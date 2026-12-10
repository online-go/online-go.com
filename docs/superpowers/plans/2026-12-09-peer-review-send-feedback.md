# Peer Review: Send Feedback Once Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The requester sends their rating once with "Send to reviewer"; that one call stores, freezes and notifies. Nothing reaches the reviewer before it.

**Architecture:** In ogs, `feedback.rate()` becomes `feedback.send()`, which creates the row already frozen (`sent_at = now`) and refuses a second send; the freeze-on-read code and its two call sites go. `delivered_at` is renamed `sent_at` and the API field `delivered` becomes `sent`. In online-go.com the requester branch of `PeerReviewFeedbackPanel` gets three states (open, sent, closed), a browser-local draft, and the "Send to reviewer" button.

**Tech Stack:** Django 6 / DRF (ogs), React 18 + TypeScript, jest + testing-library, Playwright (online-go.com).

**Spec:** `docs/superpowers/specs/2026-12-09-peer-review-send-feedback-design.md`

## Global Constraints

- Branches: `peer-review-send-feedback` in both `ogs` and `ogs-ui`, from `main` (the site-text PRs, which own the guidelines pulldown and the intro flow, are merged). The online-go.com PR body says `Depends on online-go/ogs#<n>.`
- ogs tests run in the container from the ogs root: `docker compose exec -T django pytest -q /ogs/services/django/ogs/peer_review/<file>`. Lint: `make django-lint` with `/Users/mgregory/src/OGS/ogs/.venv/bin` first on `PATH`; run `.venv/bin/ruff format <edited files>` first, since `make django-lint` only checks formatting.
- The dev container's TypeScript checker can hold stale file contents after many edits and then block e2e clicks with its overlay; if the e2e fails on `vite-plugin-checker-error-overlay` while `yarn type-check` is clean, restart `ogs_ui_1`.
- ogs-ui checks: `yarn type-check`, `yarn lint`, `yarn prettier:file <files>`, `yarn jest <path>`; `yarn build` once before the final push; e2e: `yarn test:e2e -- e2e-tests/peer-review/peer-review.spec.ts`.
- Every user-visible string through `_`, `pgettext`, `llm_pgettext` or `interpolate`. No `any`. One component per file. No comments narrating the change.
- Exact copy from the spec: heading "Your feedback"; button "Send to reviewer"; state line "Sent to reviewer"; note "You cannot change your feedback after sending."; help item "When you are done, click Send to reviewer. You cannot change your feedback after that."; error "Your feedback has already been sent, so it can no longer be changed."
- Error code `peer_review_feedback_delivered` is renamed `peer_review_feedback_sent` in both repos.

## Review Focus

1. Two clicks on "Send to reviewer" before the first answer: the second call must not reach the server (button disabled while busy), and a `peer_review_feedback_sent` reply must leave the panel in the sent state, not an error. Test in Task 5.
2. A draft kept in this browser while the feedback was sent from another: on load the server says sent, so the draft is ignored and removed. Test in Task 5.
3. The window closes between page load and the click: the server answers `peer_review_feedback_closed`; the panel shows the error and refetches, ending in the closed state. Same code path as the refused-as-sent case tested in Task 5; the closed state itself is tested there too.
4. Existing rows: the migration marks unsent rated rows as sent but leaves `none_provided` rows alone. Verified by applying the migration on the local stack in Task 1.
5. The reviewer's completed list is a plain read now; every rated row it returns says `sent: true`. Test in Task 3.

---

### Task 1: Rename `delivered_at` to `sent_at` with a data migration (ogs)

**Files:**
- Modify: `services/django/ogs/peer_review/models.py:140-150`
- Create: `services/django/ogs/peer_review/migrations/0006_feedback_sent_at.py`

**Interfaces:**
- Produces: `PeerReviewFeedback.sent_at: DateTimeField(null=True, blank=True)`; `delivered_at` no longer exists.

- [ ] **Step 1: Rename the field**

In `PeerReviewFeedback`, rename `delivered_at` to `sent_at` and change the class docstring to: "The requester's rating of a submitted review. Private to the reviewer; created frozen when the requester sends it."

- [ ] **Step 2: Check the migration number is free**

Run: `git fetch origin && git ls-tree --name-only origin/main services/django/ogs/peer_review/migrations/`
Expected: the list ends at `0005_drop_one_active_request_constraint.py`.

- [ ] **Step 3: Write the migration by hand**

`makemigrations` asks interactively whether this is a rename, which `docker exec` cannot answer, so write `0006_feedback_sent_at.py` directly, in the style of `0005`:

```python
from django.db import migrations
from django.db.models import F


def mark_unsent_rated_rows_as_sent(apps, schema_editor):
    """Rows saved under the old edit-until-read model were already visible to the reviewer."""
    Feedback = apps.get_model("peer_review", "PeerReviewFeedback")
    Feedback.objects.filter(sent_at__isnull=True, none_provided=False).update(sent_at=F("updated"))


class Migration(migrations.Migration):
    dependencies = [("peer_review", "0005_drop_one_active_request_constraint")]
    operations = [
        migrations.RenameField(model_name="peerreviewfeedback", old_name="delivered_at", new_name="sent_at"),
        migrations.RunPython(mark_unsent_rated_rows_as_sent, migrations.RunPython.noop),
    ]
```

Run: `docker exec ogs_django_1 ogs-manage makemigrations --check --dry-run peer_review`
Expected: `No changes detected in app 'peer_review'`.

- [ ] **Step 4: Apply on the local stack and verify**

Run: `docker exec ogs_django_1 ogs-manage migrate peer_review`
Expected: `Applying peer_review.0006_feedback_sent_at... OK`

Run: `docker exec ogs_django_1 ogs-manage shell -c "from ogs.peer_review.models import PeerReviewFeedback as F; print(F.objects.filter(sent_at__isnull=True, none_provided=False).count(), F.objects.filter(none_provided=True, sent_at__isnull=False).count())"`
Expected: `0 0`

- [ ] **Step 5: Commit**

```bash
git add services/django/ogs/peer_review/models.py services/django/ogs/peer_review/migrations/0006_feedback_sent_at.py
git commit -m "PeerReview: feedback is sent, not delivered"
```

(The code still references `delivered_at` until Task 2; `make django-lint` is run at the end of Task 2.)

---

### Task 2: `feedback.send()` replaces `rate()`, freeze-on-read goes (ogs)

**Files:**
- Modify: `services/django/ogs/peer_review/feedback.py` (docstring, `rate` → `send`, delete `mark_delivered`, `deliver_on_read`, `_require_reviewer`, `status_payload`)
- Modify: `services/django/ogs/peer_review/rules.py:101`
- Test: `services/django/ogs/peer_review/feedback_test.py`

**Interfaces:**
- Consumes: `PeerReviewFeedback.sent_at` from Task 1.
- Produces: `send(request_id: int, player: Player, score: Any, text: Any, now: datetime) -> PeerReviewRequest`; `rules.ERR_FEEDBACK_SENT = "peer_review_feedback_sent"`; `status_payload(...)["feedback"]["sent"]: bool`. `rate`, `mark_delivered`, `deliver_on_read` no longer exist.

- [ ] **Step 1: Rewrite the tests that change**

In `feedback_test.py`:

Replace `test_rate_creates_then_updates_and_notifies_once` with:

```python
def test_send_creates_the_row_frozen_and_notifies():
    req = _request(review_seen_at=NOW - timedelta(hours=1), feedback_due_at=NOW + timedelta(hours=47))
    p1, p2, p3 = _locked(req)
    created = PeerReviewFeedback(request=req, score=4, text="nice", sent_at=NOW)
    with (
        p1,
        p2,
        p3,
        _no_feedback(),
        patch.object(feedback, "get_cached_settings", return_value=_settings(feedback_max_chars=20)),
        patch.object(PeerReviewFeedback.objects, "create", return_value=created) as create,
        patch.object(feedback, "sendNotification") as notify,
    ):
        out = feedback.send(5, req.requester, 4, "  nice  ", NOW)
    assert create.call_args.kwargs == {"request": req, "score": 4, "text": "nice", "sent_at": NOW}
    assert notify.call_args.args[0] == "peerReviewFeedback"
    assert notify.call_args.args[1] == 9
    assert "score" not in notify.call_args.args[2]
    assert out is req
```

In `test_rate_refusals` rename to `test_send_refusals`, call `feedback.send`, and change the final `create.call_args.kwargs` assertion to `{"request": req, "score": 3, "text": "", "sent_at": NOW}`.

Replace `test_rate_refused_after_delivery_and_by_the_reviewer` with:

```python
def test_send_refused_when_already_sent_or_lodged_and_by_the_reviewer():
    req = _request(review_seen_at=NOW, feedback_due_at=NOW + timedelta(hours=1))
    p1, p2, p3 = _locked(req)
    for existing in (
        PeerReviewFeedback(request=req, score=4, text="t", sent_at=NOW),
        PeerReviewFeedback(request=req, score=None, text="", none_provided=True),
    ):
        with (
            p1,
            p2,
            p3,
            _feedback(existing),
            patch.object(feedback, "get_cached_settings", return_value=_settings()),
            patch.object(feedback, "sendNotification") as notify,
        ):
            with pytest.raises(feedback.PeerReviewError) as e:
                feedback.send(5, req.requester, 5, "", NOW)
            assert e.value.errcode == "peer_review_feedback_sent"
            notify.assert_not_called()
    with p1, p2, p3, _no_feedback(), patch.object(feedback, "get_cached_settings", return_value=_settings()):
        with pytest.raises(feedback.PeerReviewError) as e:
            feedback.send(5, req.reviewer, 5, "", NOW)
        assert e.value.http_status == 403
```

Delete `test_mark_delivered_once_and_only_by_the_reviewer`, `test_mark_delivered_without_feedback_is_a_noop` and `test_deliver_on_read_freezes_undelivered_rows_and_serves_the_frozen_copy`.

In `test_status_payload_hides_text_from_nobody_but_shows_role_fields` build the row with `sent_at=NOW` and assert `{"score": 4, "text": "secret", "none_provided": False, "sent": True}`.

- [ ] **Step 2: Run to verify they fail**

Run: `docker compose exec -T django pytest -q /ogs/services/django/ogs/peer_review/feedback_test.py`
Expected: FAIL with `AttributeError: module ... has no attribute 'send'` and the `delivered`/`sent` key mismatch in the payload test.

- [ ] **Step 3: Implement**

In `rules.py` replace `ERR_FEEDBACK_DELIVERED = "peer_review_feedback_delivered"` with `ERR_FEEDBACK_SENT = "peer_review_feedback_sent"`.

In `feedback.py`:
- Module docstring: "Requester feedback on a submitted peer review: seen, send, expire. Only a submitted request has any of this. The requester's first open of the review starts the window; sending stores the feedback already frozen and notifies the reviewer."
- `send(request_id, player, score, text, now) -> PeerReviewRequest`: same validation and window checks as `rate`; when `_existing_feedback(req)` is not `None` raise `PeerReviewError(rules.ERR_FEEDBACK_SENT, "Feedback has already been sent", 400)`; otherwise `PeerReviewFeedback.objects.create(request=req, score=value, text=body, sent_at=now)`; then the existing notification, unconditionally.
- Delete `mark_delivered`, `deliver_on_read` and `_require_reviewer` (its only caller was `mark_delivered`).
- `status_payload`: `"sent": fb.sent_at is not None` in place of `"delivered"`.

- [ ] **Step 4: Run to verify they pass**

Run: `docker compose exec -T django pytest -q /ogs/services/django/ogs/peer_review/feedback_test.py`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add services/django/ogs/peer_review/feedback.py services/django/ogs/peer_review/rules.py services/django/ogs/peer_review/feedback_test.py
git commit -m "PeerReview: send feedback once; reads no longer freeze it"
```

---

### Task 3: Views, serializer and docs follow (ogs)

**Files:**
- Modify: `services/django/ogs/peer_review/views.py` (`PeerReviewByReview.get`, `PeerReviewFeedbackView.put`, `PeerReviewerCompleted`)
- Modify: `services/django/ogs/peer_review/serializers.py:24-32`
- Modify: `docs/peer-review.md` (Feedback section, Notifications line)
- Test: `services/django/ogs/peer_review/views_test.py`, `services/django/ogs/peer_review/serializers_test.py` (create if absent)

**Interfaces:**
- Consumes: `feedback.send`, `PeerReviewFeedback.sent_at` from Tasks 1 and 2.
- Produces: `PeerReviewFeedbackSerializer` fields `("score", "text", "none_provided", "sent", "created", "updated")`.

- [ ] **Step 1: Update the tests**

In `views_test.py`:
- `test_review_lookup_returns_role_payload_or_404`: drop both `deliver_on_read` patches and their assertions; the reviewer case asserts only status 200 and `response.data == {"role": "reviewer"}`.
- `test_feedback_put_passes_score_and_text_and_maps_errors` (lines 171 and 185): patch `views.feedback.send` in place of `views.feedback.rate`.
- Delete `test_completed_reviews_page_is_frozen_before_it_is_serialised` (line 303); `test_completed_reviews_are_only_the_callers_submitted_ones` stays.

Create `serializers_test.py` (header and `NOW` as in `feedback_test.py`; no database):

```python
def test_feedback_serializer_reports_sent():
    data = PeerReviewFeedbackSerializer(PeerReviewFeedback(score=4, text="t", sent_at=NOW)).data
    assert data["sent"] is True
    assert "delivered" not in data
    assert PeerReviewFeedbackSerializer(PeerReviewFeedback(score=None, none_provided=True)).data["sent"] is False
```

- [ ] **Step 2: Run to verify they fail**

Run: `docker compose exec -T django pytest -q /ogs/services/django/ogs/peer_review/views_test.py /ogs/services/django/ogs/peer_review/serializers_test.py`
Expected: FAIL (`rate`/`deliver_on_read` attribute errors, `sent` key missing).

- [ ] **Step 3: Implement**

- `PeerReviewByReview.get`: remove the `if role == "reviewer": feedback.deliver_on_read(...)` block.
- `PeerReviewFeedbackView.put`: call `feedback.send(...)`.
- `PeerReviewerCompleted`: remove the `deliver_on_read` call; docstring "The signed-in reviewer's submitted requests with their feedback, newest first."
- Serializer: `sent = SerializerMethodField()`, `get_sent` returns `obj.sent_at is not None`, field list as in Interfaces.
- `docs/peer-review.md` Feedback section: the requester may rate 1 to 5 with optional text and sends once; the row is created frozen (`sent_at`) and the reviewer is notified then; reads change nothing; the window and `none_provided` paragraph unchanged. Notifications line: "`peerReviewFeedback` (to the reviewer, when the requester sends)".

- [ ] **Step 4: Run tests and lint**

Run: `docker compose exec -T django pytest -q /ogs/services/django/ogs/peer_review/`
Expected: all pass.

Run: `PATH=/Users/mgregory/src/OGS/ogs/.venv/bin:$PATH make django-lint`
Expected: `0 errors`, `All checks passed!`, pytest-host green.

- [ ] **Step 5: Commit**

```bash
git add services/django/ogs/peer_review/views.py services/django/ogs/peer_review/serializers.py services/django/ogs/peer_review/views_test.py services/django/ogs/peer_review/serializers_test.py docs/peer-review.md
git commit -m "PeerReview: feedback reads are plain reads; API reports sent"
```

---

### Task 4: Types, API, messages and the draft key (online-go.com)

**Files:**
- Modify: `src/views/PeerReview/types.ts:60-64`
- Modify: `src/views/PeerReview/api.ts:67-73`
- Modify: `src/lib/messages.ts:54`, `src/components/Errcode/Errcode.tsx:143-146`
- Modify: `src/lib/data_schema.ts` (the block holding `player-notes.${number}.${number}`)

**Interfaces:**
- Produces: `PeerReviewFeedback.sent: boolean` (replacing `delivered`); `sendFeedback(requestId: number, score: number, text: string): Promise<ReviewFeedbackStatus>` (replacing `saveFeedback`, same PUT); message id `peer_review_feedback_sent`; data key `` `peer-review-feedback-draft.${number}` `` of type `{ score: number | null; text: string }`.

- [ ] **Step 1: Make the changes**

- `types.ts`: `delivered` → `sent`.
- `api.ts`: rename `saveFeedback` → `sendFeedback`; body unchanged.
- `messages.ts`: `"peer_review_feedback_delivered"` → `"peer_review_feedback_sent"`.
- `Errcode.tsx`: case `peer_review_feedback_sent` returns `_("Your feedback has already been sent, so it can no longer be changed.")`.
- `data_schema.ts`: add `[peer_review_feedback_draft_key: \`peer-review-feedback-draft.${number}\`]: { score: number | null; text: string };` beside `player_notes_key`.

- [ ] **Step 2: Type-check**

Run: `yarn type-check`
Expected: errors only in `PeerReviewFeedbackPanel.tsx` and its test (`saveFeedback`, `delivered`), fixed in Task 5.

- [ ] **Step 3: Commit**

```bash
git add src/views/PeerReview/types.ts src/views/PeerReview/api.ts src/lib/messages.ts src/components/Errcode/Errcode.tsx src/lib/data_schema.ts
git commit -m "PeerReview: feedback API says sent"
```

---

### Task 5: Requester panel: open, sent, closed; local draft (online-go.com)

**Files:**
- Modify: `src/views/Game/PeerReviewFeedbackPanel.tsx`, `src/views/Game/PeerReviewFeedbackPanel.css`
- Test: `src/views/Game/PeerReviewFeedbackPanel.test.tsx`

**Interfaces:**
- Consumes: Task 4's `sendFeedback`, `PeerReviewFeedback.sent`, the draft key; `Collapsible({ summary, className?, children })`, `RatingGuidelines`, `StarRating({ value, onChange?, readOnly? })` from the site-text branch.
- Produces: module functions `feedbackSent(status): boolean` (`fb !== null && fb.sent && !fb.none_provided`) and `windowClosed(status): boolean` (`fb !== null ? fb.none_provided : feedback_due_at !== null && due <= now`). A lodged `none_provided` row is the closed state, never the sent state (spec: "Window closed unsent: unchanged").

- [ ] **Step 1: Rewrite the panel tests**

Keep the mocks and `renderPanel` helper. Rename `saveFeedback` → `sendFeedback` in the api mock. Add:

```ts
const dataStore = new Map<string, unknown>();
jest.mock("@/lib/data", () => ({
    ...jest.requireActual("@/lib/data"),
    get: (key: string, def?: unknown) => (dataStore.has(key) ? dataStore.get(key) : def),
    set: (key: string, value: unknown) => dataStore.set(key, value),
    remove: (key: string) => dataStore.delete(key),
}));
jest.mock("@/lib/misc", () => ({ ...jest.requireActual("@/lib/misc"), errorAlerter: jest.fn() }));
```

and `dataStore.clear()` in `beforeEach`. Define:

```ts
const open = {
    ...base,
    role: "requester" as const,
    review_seen_at: new Date().toISOString(),
    feedback_due_at: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString(),
};
const sentFeedback = { score: 4, text: "nice", none_provided: false, sent: true };
```

Replace `requester: marks seen once, saves a rating, then shows delivered` with:

```ts
test("requester: send is disabled until a rating is chosen, then sends once and shows the sent state", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({ ...base, role: "requester" });
    mocked.markReviewSeen.mockResolvedValue(open);
    mocked.sendFeedback.mockResolvedValue({ ...open, feedback: sentFeedback });
    renderPanel();
    await flush();
    const button = screen.getByRole("button", { name: "Send to reviewer" });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getAllByRole("radio")[3]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "nice" } });
    expect(screen.getByText("You cannot change your feedback after sending.")).toBeTruthy();
    fireEvent.click(button);
    fireEvent.click(button);
    await flush();
    expect(mocked.sendFeedback).toHaveBeenCalledTimes(1);
    expect(mocked.sendFeedback).toHaveBeenCalledWith(5, 4, "nice");
    expect(screen.getByText("Your feedback")).toBeTruthy();
    expect(screen.getByText("Sent to reviewer")).toBeTruthy();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("Rate this review")).toBeNull();
    const stars = document.querySelector(".StarRating")!;
    const toggle = screen.getByRole("button", { name: "Expand here to see the rating guidelines" });
    expect(stars.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(toggle.closest(".Collapsible")!.classList.contains("muted")).toBe(true);
});
```

Add:

```ts
test("requester: the unsent draft survives a remount and is cleared on send", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue(open);
    const first = renderPanel();
    await flush();
    fireEvent.click(screen.getAllByRole("radio")[2]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "draft" } });
    expect(dataStore.get("peer-review-feedback-draft.5")).toEqual({ score: 3, text: "draft" });
    first.unmount();
    mocked.sendFeedback.mockResolvedValue({ ...open, feedback: { ...sentFeedback, score: 3, text: "draft" } });
    renderPanel();
    await flush();
    expect(screen.getByRole("textbox")).toHaveValue("draft");
    fireEvent.click(screen.getByRole("button", { name: "Send to reviewer" }));
    await flush();
    expect(mocked.sendFeedback).toHaveBeenCalledWith(5, 3, "draft");
    expect(dataStore.has("peer-review-feedback-draft.5")).toBe(false);
});

test("requester: a draft is dropped when the server already has sent feedback", async () => {
    dataStore.set("peer-review-feedback-draft.5", { score: 1, text: "stale" });
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({ ...open, feedback: sentFeedback });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    expect(screen.getByText("Sent to reviewer")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send to reviewer" })).toBeNull();
    expect(dataStore.has("peer-review-feedback-draft.5")).toBe(false);
    expect(triggerFlow).not.toHaveBeenCalled();
});

test("requester: a send refused as already sent or closed refetches and shows the server state", async () => {
    mocked.fetchReviewFeedbackStatus
        .mockResolvedValueOnce(open)
        .mockResolvedValueOnce({ ...open, feedback: sentFeedback });
    mocked.sendFeedback.mockRejectedValue({ responseJSON: { errcode: "peer_review_feedback_sent" } });
    renderPanel();
    await flush();
    fireEvent.click(screen.getAllByRole("radio")[3]);
    fireEvent.click(screen.getByRole("button", { name: "Send to reviewer" }));
    await flush();
    await flush();
    expect(mocked.fetchReviewFeedbackStatus).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Sent to reviewer")).toBeTruthy();
});

test("requester: a closed window without feedback has no send button", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({
        ...open,
        feedback_due_at: new Date(Date.now() - 1000).toISOString(),
    });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    expect(screen.getByText("The feedback window has closed")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Send to reviewer" })).toBeNull();
    expect(triggerFlow).not.toHaveBeenCalled();
});
```

Also add `requester: a lodged none-provided row is the closed state, not sent feedback` (a `none_provided` row renders "The feedback window has closed", not "Your feedback" or "No feedback given", no send button, no intro flow) and `requester: a stored draft is neither shown nor kept once the window has closed` (a stored draft with the deadline passed: no `.star.filled`, draft text absent, draft key removed).

Update `reviewer: shows the feedback the server has already frozen` and `requester whose feedback is already delivered: pulldown present, no intro flow` to use `sent: true` (rename the latter to `requester whose feedback is already sent: pulldown present, no intro flow`).

- [ ] **Step 2: Run to verify they fail**

Run: `yarn jest src/views/Game/PeerReviewFeedbackPanel`
Expected: FAIL on the new tests (no "Send to reviewer" button, `sendFeedback` undefined, `@/lib/data` not used).

- [ ] **Step 3: Implement the requester branch**

- Replace `feedbackFrozen` with `feedbackSent` and `windowClosed` (Interfaces). Intro flow fires when requester, submitted, `!feedbackSent && !windowClosed`.
- Draft key: `const draftKey = \`peer-review-feedback-draft.${status.request_id}\` as const`. In `apply`, for the requester only: when `feedbackSent(s) || windowClosed(s)`, `data.remove(draftKey)`; when `s.feedback !== null` copy its score and text into state; otherwise, when the window is still open, load `data.get(draftKey)` into `score`/`text` if present. A closed window never shows a draft. On every star or text change, `data.set(draftKey, { score, text })` (no replication).
- `send()`: guard `busy || score === null`; `setBusy(true)`; `sendFeedback(status.request_id, score, text).then((s) => { data.remove(key); apply(s); })`. On rejection: if `err?.responseJSON?.errcode` is `peer_review_feedback_sent` or `peer_review_feedback_closed`, refetch `fetchReviewFeedbackStatus(reviewId).then(apply)` after `errorAlerter(err)`; otherwise `errorAlerter(err)`. `finally` clears busy. Remove the `saved` state.
- Render, requester:
  - sent (`feedbackSent`): `<h4>` `pgettext("Heading over a requester's own sent rating of a peer review", "Your feedback")`; `<StarRating value={fb.score} readOnly />`; `<Collapsible className="muted" summary=...guidelines...><RatingGuidelines /></Collapsible>`; `{fb.text && <p className="text">{fb.text}</p>}`; `<p className="state">{_("Sent to reviewer")}</p>`.
  - closed (`windowClosed`, including a lodged `none_provided` row): heading "Rate this review", empty read-only stars (`value={null}`), `<p className="state">{_("The feedback window has closed")}</p>`.
  - open: heading "Rate this review", the guidelines `Collapsible` above the stars as now, stars, textarea, `.row` with count, due, and `<button className="primary" disabled={busy || score === null} onClick={send}>{pgettext("Send a peer review rating to the reviewer", "Send to reviewer")}</button>`; then `<p className="note">{_("You cannot change your feedback after sending.")}</p>`; the existing `peer_review_feedback_not_open` line when `feedback_due_at === null`.
- CSS: add `.note { color: var(--shade1); font-size: var(--font-size-small); margin: 0.25rem 0 0; }` and `.Collapsible.muted .collapsible-toggle { font-size: var(--font-size-small); color: var(--shade1); }`; delete `.saved`.

- [ ] **Step 4: Run to verify they pass, then the checks**

Run: `yarn jest src/views/Game/PeerReviewFeedbackPanel`
Expected: all pass.

Run: `yarn type-check && yarn lint && yarn prettier:file src/views/Game/PeerReviewFeedbackPanel.tsx src/views/Game/PeerReviewFeedbackPanel.css src/views/Game/PeerReviewFeedbackPanel.test.tsx`
Expected: clean.

- [ ] **Step 5: Commit**

```bash
git add src/views/Game/PeerReviewFeedbackPanel.tsx src/views/Game/PeerReviewFeedbackPanel.css src/views/Game/PeerReviewFeedbackPanel.test.tsx
git commit -m "PeerReview: the requester sends feedback once"
```

---

### Task 6: Help flow item and e2e (online-go.com)

**Files:**
- Modify: `src/views/HelpFlows/PeerReviewFeedbackIntro.tsx`
- Modify: `e2e-tests/peer-review/request-claim-submit.ts:100-125`

- [ ] **Step 1: Add the fourth help item**

After part 3, a `HelpItem` on `peer-review-feedback-panel`, `top-center`, with `llm_pgettext("Help text shown to a player who has just received a peer review of their game, part 4", "When you are done, click Send to reviewer. You cannot change your feedback after that.")`.

- [ ] **Step 2: Update the e2e**

Replace the Save click and "Saved" wait with:

```ts
await panel.getByRole("button", { name: "Send to reviewer" }).click();
await expect(panel.getByText("Sent to reviewer")).toBeVisible();
await expect(panel.getByRole("textbox")).toHaveCount(0);
```

Change the reviewer comment to `// The reviewer reads it in My queue.` Delete the "Delivered feedback is frozen" block (the `toPass` reload loop).

- [ ] **Step 3: Run the e2e**

Run: `yarn test:e2e -- e2e-tests/peer-review/peer-review.spec.ts`
Expected: 2 passed. (The ogs branch must be the one the stack runs, with Task 1's migration applied.)

- [ ] **Step 4: Commit**

```bash
git add src/views/HelpFlows/PeerReviewFeedbackIntro.tsx e2e-tests/peer-review/request-claim-submit.ts
git commit -m "PeerReview: tell the requester to send; e2e sends once"
```

---

### Task 7: Final checks

- [ ] **Step 1: Full suites**

Run (ogs-ui): `yarn jest` — Expected: all pass. `yarn type-check && yarn lint` — clean. `yarn build` — succeeds.
Run (ogs): `PATH=/Users/mgregory/src/OGS/ogs/.venv/bin:$PATH make django-lint` — clean. `docker compose exec -T django pytest -q /ogs/services/django/ogs/peer_review/` — all pass.

- [ ] **Step 2: Hand check in the browser**

On a submitted request as requester: button disabled until a star; after sending the heading reads "Your feedback", the guidelines toggle sits below the stars in small muted text; reload keeps the sent state. As reviewer before sending: "Awaiting feedback".

- [ ] **Step 3: Amend this plan** where the build taught something, then commit it as its own `docs:` change if it changed.

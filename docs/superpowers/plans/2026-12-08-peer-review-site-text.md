# Peer Review Site Text Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the feature owner's Peer Review text on the Request page, the Join page and the rating panel, with the detail in collapsible sections, the operator-editable values rendered live, and a once-only Dynamic Help introduction to giving feedback.

**Architecture:** One new public GET on the ogs peer review API serves the settings the pages need. In ogs-ui a shared `Collapsible` component hides the detail; `RankTable`, `HonorificTable` and `RatingGuidelines` render the tables and the 5-to-1 list; a `usePeerReviewRules` hook fetches the settings once per session; the two pages and the panel are rewritten around them; a `PeerReviewFeedbackIntro` help flow is triggered from the panel.

**Tech Stack:** Django REST Framework (ogs), React 18 + TypeScript + PostCSS nested (ogs-ui), jest + testing-library, Playwright e2e, react-dynamic-help.

**Spec:** `docs/superpowers/specs/2026-12-08-peer-review-site-text-design.md`, with the text in `docs/superpowers/specs/2026-12-08-peer-review-site-text-copy.md` (the copy file). Every string below written as "copy: <section>" is taken from that file, in the feature owner's wording.

## Global Constraints

- All user-visible strings are translated: `pgettext(context, msgid)` for labels, headings, button text and interpolated sentences; `llm_pgettext(context, msgid)` for the prose paragraphs, one call per paragraph, with a context sentence describing where the text appears. Import from `@/lib/translate`.
- One component per file, each `.tsx` with its own `.css` beside it, PostCSS nested syntax. No `any`. No emojis. No animations on the collapsible.
- Existing button labels stay exactly: "I agree, join the pool", "Rejoin the pool", "Open my queue", "Leave the pool", "Save". Existing texts stay: "Feedback closes", "Saved", "Delivered", "Rate this review".
- Ranks in the tables use `longRankString(bucket)` from `@/lib/rank_utils` ("9 Dan", "15 Kyu").
- Placeholders from the copy ("A%") are rendered as written and marked `// Placeholder: the feature owner has this "to be determined".` in code.
- No screenshots. No nav changes. No new routes.
- ogs-ui checks before each commit: `yarn type-check`, `yarn lint`, `yarn prettier:file <files>`, `yarn jest <suite>`. `yarn build` once before the final push.
- ogs checks: `make django-lint` from the ogs root with `/Users/mgregory/src/OGS/ogs/.venv/bin` first on `PATH`; the view test runs in the container with `docker compose exec -T django pytest -q /ogs/services/django/ogs/peer_review/views_test.py`.
- Commits are in the standard checkouts on branch `peer-review-site-text` in both repos. Commit messages end with `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`.

## Review Focus

1. The rules endpoint is unreachable or returns an error: both pages must still render all their prose, with one line in place of each table. Pinned in Task 3 (hook resolves `null`) and Task 7 (page renders prose with `rules: null`).
2. `rank_restrictions` is off: the rank table must be replaced by the "whole range" line and the 9x9 bullet hidden, since the server lifts both. Pinned in Task 4 and Task 7.
3. A rank table whose keys start above `min_reviewer_rank` or include keys below it (an operator raised or lowered the cutoff): rows below the cutoff are dropped, nothing crashes on a gap. Pinned in Task 4.
4. A requester who has already given feedback (the panel re-renders after save, or the review is reopened later): the help flow must not be triggered again within the mount, and the guidelines pulldown stays available. Pinned in Task 9.
5. An anonymous visitor on the Join or Request page: the pages render, step 1 of "Requesting a Peer Review is easy" has no profile link, and the join controls say to sign in. Pinned in Task 7 and Task 8.

---

### Task 1: Public rules endpoint (ogs)

**Files:**
- Modify: `ogs/services/django/ogs/peer_review/views.py` (add a view after `PeerReviewAdminSettings`)
- Modify: `ogs/services/django/ogs/peer_review/urls.py`
- Modify: `ogs/docs/peer-review.md` (Endpoints list, Rules section)
- Test: `ogs/services/django/ogs/peer_review/views_test.py`

**Interfaces:**
- Produces: `GET /api/v1/peer_review/rules` → 200 JSON
  `{rank_restrictions: bool, min_reviewer_rank: int, claim_hours: int, grace_hours: int, cooldown_days: int, min_rank_for_9x9: int, feedback_hours: int, rank_table: {"<reviewer bucket>": <requester bucket>}, honorific_table: [{name, band, min_reviews, min_score, outreach}]}`. Anonymous allowed.

- [ ] **Step 1: Write the failing test** in `views_test.py`, after `test_admin_settings_saves_the_honorific_table_normalised`:

```python
def test_public_rules_serves_tables_and_thresholds_to_anonymous():
    row = PeerReviewSettings(enabled=False, min_reviewer_rank=15, claim_hours=48, grace_hours=24,
                             cooldown_days=7, min_rank_for_9x9=21, feedback_hours=48)
    request = APIRequestFactory().get("/api/v1/peer_review/rules")
    with patch.object(views, "get_cached_settings", return_value=row), _no_throttle():
        response = views.PeerReviewRules.as_view()(request)
    assert isinstance(response, Response)
    assert response.status_code == 200
    body = cast(dict[str, Any], response.data)
    assert body["rank_table"] == rules.default_rank_table_json()
    assert body["honorific_table"][-1]["name"] == "Welcome Rev"
    assert body["min_rank_for_9x9"] == 21
    assert body["rank_restrictions"] is True
    assert set(body) == {
        "rank_restrictions", "min_reviewer_rank", "claim_hours", "grace_hours",
        "cooldown_days", "min_rank_for_9x9", "feedback_hours", "rank_table", "honorific_table",
    }
```

The row has `enabled=False` on purpose: the endpoint serves while dark.

- [ ] **Step 2: Run it to verify it fails**

Run: `docker compose exec -T django pytest -q /ogs/services/django/ogs/peer_review/views_test.py -k public_rules`
Expected: FAIL, `AttributeError: module ... has no attribute 'PeerReviewRules'`

- [ ] **Step 3: Implement `class PeerReviewRules(views.APIView)`** in `views.py`

`permission_classes = (AllowAny,)`, `view_name = "Peer review rules"`, a `get(self, request)` returning `Response(...)` with exactly the nine keys above read from `get_cached_settings()`. Do not reuse `PeerReviewAdminSettings._payload`: it carries `enabled`, `inactive_days` and `feedback_max_chars`, which this endpoint does not serve.

- [ ] **Step 4: Route it** in `urls.py`: `re_path(r"^rules/?$", PeerReviewRules.as_view(), name="rules")`, imported with the others. Place it before the `requests/` entries.

- [ ] **Step 5: Run the test to verify it passes**

Run: the Step 2 command. Expected: `1 passed`.

- [ ] **Step 6: Update the durable doc** `ogs/docs/peer-review.md`: add `- GET peer_review/rules (public: the rank table, honorific table and thresholds the site text pages render)` to the Endpoints list after the `admin/settings` line, and one sentence at the end of the Rules section: "The Request and Join pages and the rating panel render the tables and thresholds from `GET peer_review/rules`, so an admin edit shows on those pages without a deploy."

- [ ] **Step 7: Lint and commit**

Run: `PATH=/Users/mgregory/src/OGS/ogs/.venv/bin:$PATH make django-lint` from `/Users/mgregory/src/OGS/ogs`. Expected: no errors.

```bash
git -C /Users/mgregory/src/OGS/ogs add services/django/ogs/peer_review/views.py services/django/ogs/peer_review/urls.py services/django/ogs/peer_review/views_test.py docs/peer-review.md
git -C /Users/mgregory/src/OGS/ogs commit -m "peer_review: public GET rules for the site text pages"
```

---

### Task 2: Shared `Collapsible` component (ogs-ui)

**Files:**
- Create: `src/components/Collapsible/Collapsible.tsx`, `src/components/Collapsible/Collapsible.css`
- Test: `src/components/Collapsible/Collapsible.test.tsx`

**Interfaces:**
- Produces: `export function Collapsible(props: { summary: string; defaultOpen?: boolean; className?: string; children: React.ReactNode }): React.ReactElement`. Renders `<div className="Collapsible {className}">` holding `<button type="button" className="collapsible-toggle" aria-expanded={open}>` with `<i className="fa fa-caret-right|fa-caret-down" />` and the summary text, then `<div className="collapsible-content">{children}</div>` only while open.

- [ ] **Step 1: Write the failing test**

```tsx
import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { Collapsible } from "./Collapsible";

test("closed by default: children absent, toggle not expanded", () => {
    render(<Collapsible summary="More"><p>Detail</p></Collapsible>);
    expect(screen.queryByText("Detail")).toBeNull();
    expect(screen.getByRole("button", { name: "More" }).getAttribute("aria-expanded")).toBe("false");
});

test("clicking the toggle shows the children and flips aria-expanded; clicking again hides them", () => {
    render(<Collapsible summary="More"><p>Detail</p></Collapsible>);
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.getByText("Detail")).toBeTruthy();
    expect(screen.getByRole("button", { name: "More" }).getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "More" }));
    expect(screen.queryByText("Detail")).toBeNull();
});

test("defaultOpen renders the children at once", () => {
    render(<Collapsible summary="More" defaultOpen><p>Detail</p></Collapsible>);
    expect(screen.getByText("Detail")).toBeTruthy();
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `yarn jest src/components/Collapsible` from `/Users/mgregory/src/OGS/ogs-ui`. Expected: FAIL, cannot find module `./Collapsible`.

- [ ] **Step 3: Implement `Collapsible`** as the interface says, modelled on `src/components/GobanThemePicker/ThemeAdvancedSection.tsx`. The CSS copies that file's toggle and content rules under `.Collapsible`, `.collapsible-toggle`, `.collapsible-content`, with `margin-top: 0.75rem` on the root.

- [ ] **Step 4: Run the test to verify it passes.** Expected: `3 passed`.

- [ ] **Step 5: Checks and commit**

Run: `yarn type-check`, `yarn lint`, `yarn prettier:file src/components/Collapsible/*`.

```bash
git add src/components/Collapsible
git commit -m "Collapsible: shared expand and collapse section"
```

---

### Task 3: Rules types, API call and hook (ogs-ui)

**Files:**
- Modify: `src/views/PeerReview/types.ts` (append)
- Modify: `src/views/PeerReview/api.ts` (append)
- Create: `src/views/PeerReview/usePeerReviewRules.ts`
- Test: `src/views/PeerReview/usePeerReviewRules.test.tsx`

**Interfaces:**
- Produces, in `types.ts`:

```ts
export type HonorificBand = "pro" | { min: number; max: number } | null;
export interface HonorificRow {
    name: string;
    band: HonorificBand;
    min_reviews: number;
    min_score: number | null;
    outreach: { band: "ddk" | "sdk"; share: number } | null;
}
export interface PeerReviewRules {
    rank_restrictions: boolean;
    min_reviewer_rank: number;
    claim_hours: number;
    grace_hours: number;
    cooldown_days: number;
    min_rank_for_9x9: number;
    feedback_hours: number;
    /** reviewer bucket (as a string key) -> strongest requester bucket */
    rank_table: Record<string, number>;
    honorific_table: HonorificRow[];
}
```

- Produces, in `api.ts`: `export function fetchRules(): Promise<PeerReviewRules>` calling `get("peer_review/rules")`.
- Produces, in `usePeerReviewRules.ts`: `export function usePeerReviewRules(): { rules: PeerReviewRules | null; loaded: boolean }` and `export function resetPeerReviewRulesCache(): void` (tests only). One module-level promise shared by every caller; a rejected fetch resolves the hook to `{ rules: null, loaded: true }` for the callers waiting on it and clears the shared promise, so the next mount fetches again (review bot finding on PR #4023: a transient error must not degrade every Peer Review page for the whole session).

- [ ] **Step 1: Write the failing test**

```tsx
import * as React from "react";
import { act, render, screen } from "@testing-library/react";
import * as api from "./api";
import type { PeerReviewRules } from "./types";
import { resetPeerReviewRulesCache, usePeerReviewRules } from "./usePeerReviewRules";

jest.mock("./api", () => ({ fetchRules: jest.fn() }));
const mocked = api as jest.Mocked<typeof api>;

function Probe() {
    const { rules, loaded } = usePeerReviewRules();
    return <span>{!loaded ? "loading" : rules ? `claim ${rules.claim_hours}` : "no rules"}</span>;
}
async function flush() {
    await act(async () => {
        await Promise.resolve();
    });
}
beforeEach(() => {
    jest.clearAllMocks();
    resetPeerReviewRulesCache();
});

test("two consumers share one fetch", async () => {
    mocked.fetchRules.mockResolvedValue({ claim_hours: 48 } as unknown as PeerReviewRules);
    render(<><Probe /><Probe /></>);
    await flush();
    expect(mocked.fetchRules).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText("claim 48")).toHaveLength(2);
});

test("a failed fetch resolves to null and the next mount retries", async () => {
    mocked.fetchRules.mockRejectedValueOnce(new Error("down"));
    mocked.fetchRules.mockResolvedValueOnce({ claim_hours: 48 } as unknown as PeerReviewRules);
    const first = render(<Probe />);
    await flush();
    expect(screen.getByText("no rules")).toBeTruthy();
    first.unmount();
    render(<Probe />);
    await flush();
    expect(mocked.fetchRules).toHaveBeenCalledTimes(2);
    expect(screen.getByText("claim 48")).toBeTruthy();
});
```

- [ ] **Step 2: Run it to verify it fails**

Run: `yarn jest src/views/PeerReview/usePeerReviewRules`. Expected: FAIL, cannot find module.

- [ ] **Step 3: Add the types, `fetchRules`, and the hook** per the interfaces. The hook holds `let shared: Promise<PeerReviewRules | null> | null = null` at module level; the first caller sets it to `fetchRules().catch(() => null)`; each caller `useEffect`s on the promise and sets state when it resolves, guarding against unmount.

- [ ] **Step 4: Run the test to verify it passes.** Expected: `2 passed`.

- [ ] **Step 5: Checks and commit**

Run: `yarn type-check`, `yarn lint`, `yarn prettier:file src/views/PeerReview/types.ts src/views/PeerReview/api.ts src/views/PeerReview/usePeerReviewRules.ts src/views/PeerReview/usePeerReviewRules.test.tsx`.

```bash
git add src/views/PeerReview/types.ts src/views/PeerReview/api.ts src/views/PeerReview/usePeerReviewRules.ts src/views/PeerReview/usePeerReviewRules.test.tsx
git commit -m "PeerReview: rules types, fetch and shared hook"
```

---

### Task 4: `RankTable` (ogs-ui)

**Files:**
- Create: `src/views/PeerReview/RankTable.tsx`, `src/views/PeerReview/RankTable.css`
- Test: `src/views/PeerReview/RankTable.test.tsx`

**Interfaces:**
- Consumes: `PeerReviewRules` (Task 3), `longRankString` from `@/lib/rank_utils`.
- Produces: `export function RankTable(props: { rules: PeerReviewRules }): React.ReactElement`. Renders `<table className="RankTable">` with headers "Reviewer rank" and "Strongest requester they may see", one row per `rank_table` key `>= min_reviewer_rank`, strongest reviewer first, both cells through `longRankString`. Below it `<p className="example">` with the copy's example sentence interpolated from the first and last rows. When `rules.rank_restrictions` is false, renders only `<p className="RankTable unrestricted">` saying every reviewer currently sees the whole range.
- Constant: `const WEAKEST_REQUESTER_BUCKET = 5;` (25 Kyu) in `RankTable.tsx`.

- [ ] **Step 1: Write the failing test**

```tsx
import * as React from "react";
import { render, screen } from "@testing-library/react";
import { RankTable } from "./RankTable";
import type { PeerReviewRules } from "./types";

jest.mock("@/lib/translate", () => ({
    _: (s: string) => s,
    pgettext: (_c: string, s: string) => s,
    llm_pgettext: (_c: string, s: string) => s,
    interpolate: (s: string, p: Record<string, unknown> | unknown[]) =>
        Array.isArray(p)
            ? s.replace(/%s/g, () => String(p.shift()))
            : s.replace(/{{(\w+)}}/g, (_m, k) => String((p as Record<string, unknown>)[k])),
}));

const rules = {
    rank_restrictions: true,
    min_reviewer_rank: 15,
    rank_table: { "38": 37, "15": 8, "14": 7 },
} as unknown as PeerReviewRules;

test("rows at or above the cutoff, strongest first, long rank names", () => {
    render(<RankTable rules={rules} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain("9 Dan");
    expect(rows[0].textContent).toContain("8 Dan");
    expect(rows[1].textContent).toContain("15 Kyu");
    expect(rows[1].textContent).toContain("22 Kyu");
    expect(screen.queryByText(/16 Kyu/)).toBeNull();
});

test("the example sentence uses the first and last rows", () => {
    render(<RankTable rules={rules} />);
    expect(screen.getByText(/a 9 Dan reviewer can review games from players in the 8 Dan to 25 Kyu range/)).toBeTruthy();
    expect(screen.getByText(/A 15 Kyu reviewer will be able to review games from 22 Kyu to 25 Kyu players/)).toBeTruthy();
});

test("rank restrictions off replaces the table with one line", () => {
    render(<RankTable rules={{ ...rules, rank_restrictions: false }} />);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByText(/every reviewer currently sees the whole range/)).toBeTruthy();
});
```

- [ ] **Step 2: Run it to verify it fails.** Run: `yarn jest src/views/PeerReview/RankTable`. Expected: FAIL, cannot find module.

- [ ] **Step 3: Implement `RankTable`.** Strings (all `pgettext`, contexts in the file's style):
  - headers: "Reviewer rank", "Strongest requester they may see"
  - example: "So, for example, a {{top}} reviewer can review games from players in the {{top_max}} to {{weakest}} range. A {{bottom}} reviewer will be able to review games from {{bottom_max}} to {{weakest}} players. Each reviewer can narrow the range of games they see on their own queue tab."
  - unrestricted: "Rank restrictions are switched off at the moment, so every reviewer currently sees the whole range of requests."
  CSS: `.RankTable` reuses the look of `.ReviewersTab table` (borders, cell padding); keep it under 24rem wide.

- [ ] **Step 4: Run the test to verify it passes.** Expected: `3 passed`.

- [ ] **Step 5: Checks and commit**

```bash
git add src/views/PeerReview/RankTable.tsx src/views/PeerReview/RankTable.css src/views/PeerReview/RankTable.test.tsx
git commit -m "PeerReview: RankTable rendered from the live rank table"
```

---

### Task 5: `HonorificTable` (ogs-ui)

**Files:**
- Create: `src/views/PeerReview/HonorificTable.tsx`, `src/views/PeerReview/HonorificTable.css`
- Test: `src/views/PeerReview/HonorificTable.test.tsx`

**Interfaces:**
- Consumes: `HonorificRow`, `HonorificBand` (Task 3), `longRankString`.
- Produces: `export function HonorificTable(props: { rows: HonorificRow[] }): React.ReactElement`. `<table className="HonorificTable">` with headers "Honorific", "Reviewer rank", "Reviews", "Score", "Outreach"; one row per input row in input order.
- Constants in the file: `const DDK = { min: 5, max: 20 }; const SDK = { min: 21, max: 29 };` mirroring the server's buckets.
- Formatting (exported for the test): `export function bandLabel(band: HonorificBand): string` → "Professional" | "Any rank" | "{{weak}} to {{strong}}" with `longRankString(min)` and `longRankString(max)`; `export function outreachLabel(o: HonorificRow["outreach"]): string` → "none" | "{{share}}% of reviews from {{weak}} to {{strong}} requesters" using the DDK or SDK bounds. Score cell: "none" when `min_score` is null, else the number with one decimal.

- [ ] **Step 1: Write the failing test**

```tsx
import * as React from "react";
import { render, screen } from "@testing-library/react";
import { HonorificTable, bandLabel, outreachLabel } from "./HonorificTable";
import type { HonorificRow } from "./types";

jest.mock("@/lib/translate", () => ({ /* same mock as RankTable.test.tsx */ }));

const rows: HonorificRow[] = [
    { name: "Sensei P Rev", band: "pro", min_reviews: 1, min_score: null, outreach: { band: "sdk", share: 30 } },
    { name: "DDK Rev", band: { min: 15, max: 20 }, min_reviews: 25, min_score: 3.5, outreach: null },
    { name: "Welcome Rev", band: null, min_reviews: 0, min_score: null, outreach: null },
];

test("band labels", () => {
    expect(bandLabel("pro")).toBe("Professional");
    expect(bandLabel(null)).toBe("Any rank");
    expect(bandLabel({ min: 15, max: 20 })).toBe("15 Kyu to 10 Kyu");
});

test("outreach labels", () => {
    expect(outreachLabel(null)).toBe("none");
    expect(outreachLabel({ band: "sdk", share: 30 })).toBe("30% of reviews from 9 Kyu to 1 Kyu requesters");
    expect(outreachLabel({ band: "ddk", share: 30 })).toBe("30% of reviews from 25 Kyu to 10 Kyu requesters");
});

test("one row per honorific in table order with the formatted cells", () => {
    render(<HonorificTable rows={rows} />);
    const body = screen.getAllByRole("row").slice(1);
    expect(body.map((r) => r.children[0].textContent)).toEqual(["Sensei P Rev", "DDK Rev", "Welcome Rev"]);
    expect(body[1].textContent).toContain("3.5");
    expect(body[2].textContent).toContain("none");
});
```

- [ ] **Step 2: Run it to verify it fails.** Run: `yarn jest src/views/PeerReview/HonorificTable`. Expected: FAIL.

- [ ] **Step 3: Implement `HonorificTable`, `bandLabel`, `outreachLabel`** per the interfaces. CSS mirrors `RankTable.css`.

- [ ] **Step 4: Run the test to verify it passes.** Expected: `3 passed`.

- [ ] **Step 5: Checks and commit**

```bash
git add src/views/PeerReview/HonorificTable.tsx src/views/PeerReview/HonorificTable.css src/views/PeerReview/HonorificTable.test.tsx
git commit -m "PeerReview: HonorificTable rendered from the live honorific table"
```

---

### Task 6: Static copy components `PeerReviewIntro` and `RatingGuidelines` (ogs-ui)

**Files:**
- Create: `src/views/PeerReview/PeerReviewIntro.tsx`, `.css`
- Create: `src/views/PeerReview/RatingGuidelines.tsx`, `.css`

**Interfaces:**
- Produces: `export function PeerReviewIntro(): React.ReactElement` — the six intro paragraphs (copy: Request a Peer Review, from "OGS users can now request" to "a feeling of community among players"), one `<p>` each, each through `llm_pgettext("Introduction paragraph on the peer review request and join pages", ...)`.
- Produces: `export function RatingGuidelines(): React.ReactElement` — `<ol className="RatingGuidelines" reversed>` with five `<li>`, 5 first. Each item is `<li><strong>{label}</strong>: {sentence}</li>`, the colon outside the `<strong>`, so the label is matchable on its own. Labels via `pgettext`: "5 Excellent", "4 Great", "3 Average", "2 Poor", "1 Inappropriate or Offensive". Sentences via `llm_pgettext` (copy: Rating guidelines, with "left the Reviewer slightly confused" read as "Requester").

No unit tests: these components only restate fixed copy. They are covered by the page tests in Tasks 7 and 8 rendering them.

- [ ] **Step 1: Create both components** from the copy file. Do not paraphrase.

- [ ] **Step 2: Checks and commit**

Run: `yarn type-check`, `yarn lint`, `yarn prettier:file src/views/PeerReview/PeerReviewIntro.* src/views/PeerReview/RatingGuidelines.*`.

```bash
git add src/views/PeerReview/PeerReviewIntro.tsx src/views/PeerReview/PeerReviewIntro.css src/views/PeerReview/RatingGuidelines.tsx src/views/PeerReview/RatingGuidelines.css
git commit -m "PeerReview: intro prose and rating guidelines components"
```

---

### Task 7: Request page (ogs-ui)

**Files:**
- Modify: `src/views/PeerReview/RequestInfoPage.tsx` (rewrite the body), `RequestInfoPage.css`
- Test: `src/views/PeerReview/RequestInfoPage.test.tsx` (new)

**Interfaces:**
- Consumes: `Collapsible` (Task 2), `usePeerReviewRules` (Task 3), `PeerReviewIntro` (Task 6), `longRankString`, `useUser`, `AvailabilityNotice`.

Structure, in order inside `<div className="RequestInfoPage container">`:

1. `<h2>` "Request a peer review" (existing string), `<AvailabilityNotice />`.
2. `<PeerReviewIntro />`.
3. `<h3>` copy "Requesting a Peer Review is easy:" then `<ol>` of the four steps (copy). Step 1 wraps "Go to your OGS Profile Page" in `<Link to={/user/view/${user.id}}>` when signed in, plain text when anonymous.
4. `<p>` "You can request one review every {{days}} days." (`npgettext`, singular "every day") then "You will receive a site notification when your review is claimed, and another when it is complete." with `cooldown_days`; while `rules` is null: "You can request one review at a time. You will receive ..." (the one-at-a-time rule is unconditional).
5. `<p>` "Take a look at the <Link to="/peer-review">Peer Review Queue</Link> for current wait times."
6. `<Collapsible summary="Expand here for more information">` with `<p>` copy "In order to request a peer review, your game must meet the following criteria:" and `<ul>`:
   - copy: "Be A% complete. We want to give our reviewers enough moves to work with." (placeholder comment)
   - when `rules` is null or `rules.rank_restrictions`: "Reviews of 9x9 games are available for {{rank}} and above. If you are a beginner trying to improve at 9x9, please try some <Link to="/puzzles">Life and Death Puzzles</Link> so you can learn how to make Life and find your Vital Point." with `longRankString(rules.min_rank_for_9x9)`; while `rules` is null the rank reads "B kyu" (placeholder comment). Hidden when `rank_restrictions` is false.
   - "Be played on a 9x9, 13x13 or 19x19 board, against a human, and not be a private game."
   - "Be your only request waiting: you can have one request in the queue at a time."

Remove the existing "Go to my games" and "See the queue" links; their jobs are covered by step 1 and item 5.

- [ ] **Step 1: Write the failing test**

```tsx
import * as React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { RequestInfoPage } from "./RequestInfoPage";
import * as hook from "./usePeerReviewRules";
import type { PeerReviewRules } from "./types";

jest.mock("@/lib/translate", () => ({ /* RankTable.test.tsx mock */ }));
jest.mock("./usePeerReviewRules", () => ({ usePeerReviewRules: jest.fn() }));
jest.mock("./AvailabilityNotice", () => ({ AvailabilityNotice: () => null }));
const mockUser = { anonymous: false, id: 42 };
jest.mock("@/lib/hooks", () => ({ useUser: () => mockUser }));
const mockedHook = hook as jest.Mocked<typeof hook>;
const live = { rank_restrictions: true, cooldown_days: 7, min_rank_for_9x9: 21 } as unknown as PeerReviewRules;

function renderPage() {
    return render(<MemoryRouter><RequestInfoPage /></MemoryRouter>);
}

test("live values in the cooldown line and the 9x9 criterion, inside the pulldown", () => {
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: live, loaded: true });
    renderPage();
    expect(screen.getByText(/one review every 7 days/)).toBeTruthy();
    expect(screen.queryByText(/9x9 games are available/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand here for more information" }));
    expect(screen.getByText(/9x9 games are available for 9 Kyu and above/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to your OGS Profile Page" }).getAttribute("href")).toBe("/user/view/42");
});

test("rank restrictions off hides the 9x9 criterion", () => {
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: { ...live, rank_restrictions: false }, loaded: true });
    renderPage();
    fireEvent.click(screen.getByRole("button", { name: "Expand here for more information" }));
    expect(screen.queryByText(/9x9 games are available/)).toBeNull();
    expect(screen.getByText(/A% complete/)).toBeTruthy();
});

test("without rules the prose still renders and the 9x9 line keeps its placeholder", () => {
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: null, loaded: true });
    renderPage();
    expect(screen.getByText(/On the board, we are adversaries/)).toBeTruthy();
    expect(screen.getByText(/one review at a time/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Expand here for more information" }));
    expect(screen.getByText(/available for B kyu and above/)).toBeTruthy();
});

test("anonymous: step 1 is plain text", () => {
    mockUser.anonymous = true;
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: live, loaded: true });
    renderPage();
    expect(screen.queryByRole("link", { name: "Go to your OGS Profile Page" })).toBeNull();
    expect(screen.getByText("Go to your OGS Profile Page")).toBeTruthy();
    mockUser.anonymous = false;
});
```

- [ ] **Step 2: Run it to verify it fails.** Run: `yarn jest src/views/PeerReview/RequestInfoPage`. Expected: FAIL on the first assertion (old page has no cooldown sentence in this form).

- [ ] **Step 3: Rewrite `RequestInfoPage`** to the structure above. CSS: keep `max-width: 40rem`; `ol` and `ul` with `padding-left: 1.5rem`.

- [ ] **Step 4: Run the test to verify it passes.** Expected: `4 passed`.

- [ ] **Step 5: Checks and commit**

```bash
git add src/views/PeerReview/RequestInfoPage.tsx src/views/PeerReview/RequestInfoPage.css src/views/PeerReview/RequestInfoPage.test.tsx
git commit -m "PeerReview: Request page carries the site text with a criteria pulldown"
```

---

### Task 8: Join page (ogs-ui)

**Files:**
- Modify: `src/views/PeerReview/JoinPage.tsx` (rewrite the JSX; keep the state, `join`, `leave`, and the four button branches as they are), `JoinPage.css`
- Test: `src/views/PeerReview/JoinPage.test.tsx` (new)

**Interfaces:**
- Consumes: `Collapsible`, `usePeerReviewRules`, `PeerReviewIntro`, `RankTable`, `HonorificTable`, `RatingGuidelines`, existing `fetchMyProfile`/`joinPool`/`patchProfile`.

Structure inside `<div className="JoinPage container">`:

1. `<h2>` "Become a peer reviewer", `<AvailabilityNotice />`, `<PeerReviewIntro />`.
2. `<h3>` copy "Becoming a Peer Reviewer is easy:" and `<ol>`: "Read through the Peer Review Guide below", "Click the Join button at the bottom". (The copy's "Click LEARN MORE" step is dropped: the guide is on this page.)
3. `<h3>` "Peer review guide".
   - `<h4>` "1. Rank differential", `<p>` copy paragraph, `<Collapsible summary="Expand to see the rank table">`: `<RankTable rules={rules} />` when rules, else `<p>` "The current rank table could not be loaded."
   - `<h4>` "2. Peer review guide", `<p>` copy paragraph, `<Collapsible summary="Expand here to see the DOs and DON'Ts">`: `<h5>` "DO", the six DO paragraphs, `<h5>` "DON'T", the four DON'T paragraphs (copy). The second DO paragraph is three sentences, the first and last pluralised with `npgettext` on the count: "Please complete each review within {{hours}} hour(s)." / "The site will show you a clock on your My queue tab." / "If you go over the limit, you will have {{grace}} hour(s) before your review times out and returns to the queue." with `claim_hours` and `grace_hours`; while rules is null use 48 and 24 (the copy's numbers). The copy says "on your OGS user page", but the claim clock lives on the My queue tab, so the page says that.
4. `<h3>` "Become a peer reviewer", `<p>` copy "When you are ready, please click the Join button below. ..." with its closing "updated in real time" dropped (the queue loads on demand; there is no live update), then the existing join controls block unchanged (anonymous text, "I agree, join the pool", "Rejoin the pool", "Open my queue" + "Leave the pool").
5. `<Collapsible summary="Expand here to learn about the review rating and honorific system">`: `<h4>` "Reviewer feedback and rank system", the copy's two-form paragraph and bullet pair, `<p>` "These are the rating guidelines provided to requesters:", `<RatingGuidelines />`, the two "Reviewer Rank is the average" and "Reviewer Honorific" paragraphs, `<p>` "The honorifics are awarded in the following manner:", `<HonorificTable rows={rules.honorific_table} />` when rules, else the could-not-load line.

Remove the old three-bullet guidelines list and the old intro paragraph.

- [ ] **Step 1: Write the failing test**

```tsx
// mocks: translate (RankTable style), ./usePeerReviewRules, ./AvailabilityNotice,
// ./api ({ fetchMyProfile: jest.fn(), joinPool: jest.fn(), patchProfile: jest.fn() }),
// @/lib/hooks useUser -> mockUser, @/lib/ogsHistory browserHistory.push jest.fn()
const live = {
    rank_restrictions: true, min_reviewer_rank: 15, claim_hours: 48, grace_hours: 24,
    rank_table: { "38": 37, "15": 8 },
    honorific_table: [{ name: "Welcome Rev", band: null, min_reviews: 0, min_score: null, outreach: null }],
} as unknown as PeerReviewRules;

test("not yet joined: the agree button is present and the rank table opens from its pulldown", async () => {
    mocked.fetchMyProfile.mockRejectedValue(new Error("404"));
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: live, loaded: true });
    renderPage();
    await flush();
    expect(screen.getByRole("button", { name: "I agree, join the pool" })).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Expand to see the rank table" }));
    expect(screen.getByText("9 Dan")).toBeTruthy();
});

test("claim and grace hours come from the rules", async () => {
    mocked.fetchMyProfile.mockRejectedValue(new Error("404"));
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: { ...live, claim_hours: 72, grace_hours: 12 }, loaded: true });
    renderPage();
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Expand here to see the DOs and DON'Ts" }));
    expect(screen.getByText(/within 72 hours/)).toBeTruthy();
    expect(screen.getByText(/12 hours before your review times out/)).toBeTruthy();
});

test("honorific pulldown shows the live table", async () => {
    mocked.fetchMyProfile.mockRejectedValue(new Error("404"));
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: live, loaded: true });
    renderPage();
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Expand here to learn about the review rating and honorific system" }));
    expect(screen.getByText("Welcome Rev")).toBeTruthy();
    expect(screen.getByText("5 Excellent")).toBeTruthy();
});

test("anonymous: sign-in line, no join button, prose present", async () => {
    mockUser.anonymous = true;
    mockedHook.usePeerReviewRules.mockReturnValue({ rules: null, loaded: true });
    renderPage();
    await flush();
    expect(screen.getByText("Sign in to join the reviewer pool.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "I agree, join the pool" })).toBeNull();
    expect(screen.getByText(/On the board, we are adversaries/)).toBeTruthy();
    mockUser.anonymous = false;
});
```

- [ ] **Step 2: Run it to verify it fails.** Run: `yarn jest src/views/PeerReview/JoinPage`. Expected: FAIL (no "Expand to see the rank table" button).

- [ ] **Step 3: Rewrite the JSX of `JoinPage`** to the structure above, leaving the hooks and handlers as they are. CSS: keep `.joined`; add `h4, h5 { margin-bottom: 0.25rem }`.

- [ ] **Step 4: Run the test to verify it passes.** Expected: `4 passed`.

- [ ] **Step 5: Checks and commit**

```bash
git add src/views/PeerReview/JoinPage.tsx src/views/PeerReview/JoinPage.css src/views/PeerReview/JoinPage.test.tsx
git commit -m "PeerReview: Join page carries the guide with rank, DO/DON'T and honorific pulldowns"
```

---

### Task 9: Rating panel: guidelines pulldown and the help trigger (ogs-ui)

**Files:**
- Modify: `src/views/Game/PeerReviewFeedbackPanel.tsx`
- Modify: `src/views/Game/PeerReviewFeedbackPanel.test.tsx`

**Interfaces:**
- Consumes: `Collapsible`, `RatingGuidelines`, `DynamicHelp.Api` from `react-dynamic-help` (`registerTargetItem`, `triggerFlow`).
- Produces: help target id `"peer-review-feedback-panel"` on the requester branch's root `div`; flow id `"peer-review-feedback-intro"` triggered once per mount when `status.role === "requester" && status.state === "submitted"`.

- [ ] **Step 1: Write the failing tests.** First wrap every existing `render(<PeerReviewFeedbackPanel .../>)` in the file in a `renderPanel(triggerFlow = jest.fn())` helper that provides `<DynamicHelp.Api.Provider value={helpApi(triggerFlow)}>` with the `helpApi` double from `GameStateHeader.test.tsx`. Then add:

```tsx
test("requester: has the rating guidelines pulldown and triggers the intro flow once", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({ ...base, role: "requester" });
    mocked.markReviewSeen.mockResolvedValue({ ...base, role: "requester", review_seen_at: "x", feedback_due_at: null });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    expect(screen.getByRole("button", { name: "Expand here to see the rating guidelines" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Expand here to see the rating guidelines" }));
    expect(screen.getByText("5 Excellent")).toBeTruthy();
    expect(triggerFlow).toHaveBeenCalledTimes(1);
    expect(triggerFlow).toHaveBeenCalledWith("peer-review-feedback-intro");
});

test("reviewer: no guidelines pulldown and no flow", async () => {
    mocked.fetchReviewFeedbackStatus.mockResolvedValue({ ...base, role: "reviewer", feedback: null });
    const triggerFlow = jest.fn();
    renderPanel(triggerFlow);
    await flush();
    expect(screen.queryByRole("button", { name: "Expand here to see the rating guidelines" })).toBeNull();
    expect(triggerFlow).not.toHaveBeenCalled();
});
```

The first test's `markReviewSeen` resolution re-applies status after the first; the `toHaveBeenCalledTimes(1)` pins Review Focus 4. A third test gives a requester whose feedback is already `delivered` and asserts the flow is not triggered: the intro is for a review the requester can still rate, so the trigger condition also requires the feedback not to be frozen.

- [ ] **Step 2: Run them to verify they fail.** Run: `yarn jest src/views/Game/PeerReviewFeedbackPanel`. Expected: the two new tests FAIL, the four existing ones PASS.

- [ ] **Step 3: Implement.** In the component: `const { registerTargetItem, triggerFlow } = React.useContext(DynamicHelp.Api); const { ref: panelRef } = registerTargetItem("peer-review-feedback-panel");` and `const introShown = React.useRef(false);`. An effect on `status`: when requester and submitted and `!introShown.current`, set it and `triggerFlow("peer-review-feedback-intro")`. In the requester branch, `ref={panelRef}` on the root div and, directly under the `<h4>`, `<Collapsible summary={pgettext("Toggle for the peer review rating guidelines", "Expand here to see the rating guidelines")}><RatingGuidelines /></Collapsible>`.

- [ ] **Step 4: Run the tests to verify they pass.** Expected: `6 passed`.

- [ ] **Step 5: Checks and commit**

```bash
git add src/views/Game/PeerReviewFeedbackPanel.tsx src/views/Game/PeerReviewFeedbackPanel.test.tsx
git commit -m "PeerReviewFeedbackPanel: rating guidelines pulldown and the feedback intro trigger"
```

---

### Task 10: `PeerReviewFeedbackIntro` help flow (ogs-ui)

**Files:**
- Create: `src/views/HelpFlows/PeerReviewFeedbackIntro.tsx`
- Modify: `src/views/HelpFlows/HelpFlows.tsx` (import and render after `<EscapingJudgementToolIntro />`)

**Interfaces:**
- Consumes: target `"peer-review-feedback-panel"` (Task 9).
- Produces: `export function PeerReviewFeedbackIntro(): React.ReactElement` → `<HelpFlow id="peer-review-feedback-intro" showInitially={false} description={pgettext("Name of a dynamic help flow", "Peer Review Feedback Intro")}>` with three `<HelpItem target="peer-review-feedback-panel" position="top-center">`:
  1. copy: "Once you have received your completed Review, we ask that you take the time to provide feedback to the Reviewer, as this will create their reputation in the system over time."
  2. "This feedback comes in two forms: a rating on a 5 to 1 scale with 5 being highest (required), and a comment only your reviewer will see (optional)."
  3. "Not sure what the numbers mean? Open \"Expand here to see the rating guidelines\" above the stars."

Pattern: `src/views/HelpFlows/EscapingAppealHelp.tsx`. No unit test: the flow is declarative and react-dynamic-help is tested upstream. Verified by hand in Task 11.

- [ ] **Step 1: Create the flow and register it.**

- [ ] **Step 2: Checks and commit**

Run: `yarn type-check`, `yarn lint`, `yarn prettier:file src/views/HelpFlows/PeerReviewFeedbackIntro.tsx src/views/HelpFlows/HelpFlows.tsx`.

```bash
git add src/views/HelpFlows/PeerReviewFeedbackIntro.tsx src/views/HelpFlows/HelpFlows.tsx
git commit -m "HelpFlows: once-only introduction to peer review feedback"
```

---

### Task 11: e2e assertion, live check, final checks (ogs-ui)

**Files:**
- Modify: `e2e-tests/peer-review/request-claim-submit.ts` (after the `setupSeededUser(... "/peer-review/join")` call, before the join button locators)

- [ ] **Step 1: Add the assertion**

```ts
const rankTableToggle = await expectOGSClickableByName(reviewerPage, "Expand to see the rank table");
await rankTableToggle.click();
await expect(reviewerPage.locator(".RankTable")).toContainText("9 Dan");
```

Import `expectOGSClickableByName` from `@helpers/matchers` if the file does not already.

- [ ] **Step 2: Run the e2e test against the local stack**

Precondition: the Task 1 endpoint is running in the local Django container (the `ogs` checkout is on the same branch; `make django-hup` from the ogs root if the route 404s). Run from the ogs-ui root:
`yarn test:e2e -- e2e-tests/peer-review/peer-review.spec.ts`
Expected: both tests in the peer review spec pass. (A `--grep "peer review"` matches only the
first of them.)

- [ ] **Step 3: Check by hand in the browser at http://localhost:8080**: `/peer-review/request` and `/peer-review/join` show the prose with the pulldowns collapsed; expanding the rank table shows the long rank names; open a submitted peer review as its requester and confirm the help flow appears once, and does not appear on reload.

- [ ] **Step 4: Full checks** from the ogs-ui root: `yarn type-check`, `yarn lint`, `yarn jest src/views/PeerReview src/views/Game/PeerReviewFeedbackPanel src/components/Collapsible`, `yarn build`. Expected: all clean.

- [ ] **Step 5: Commit**

```bash
git add e2e-tests/peer-review/request-claim-submit.ts
git commit -m "e2e: peer review join page shows the rank table from its pulldown"
```

- [ ] **Step 6: Amend the plan and spec** in place if anything built differs from what they say, as a `docs:` commit.

Pull requests are opened only when the user asks. The ogs-ui description must contain `Depends on online-go/ogs#<n>.` naming the Task 1 pull request.

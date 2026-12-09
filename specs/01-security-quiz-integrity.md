# Spec 01 — Quiz security & integrity (HackerEarth-style)

**Status:** Draft  
**Workstream:** Security  
**Product:** EcoGyaan  
**Depends on:** Existing timed teacher assignments (`/api/student/assignments/*`), account sessions, adaptive quiz ownership checks  
**Related:** [`02-features-new.md`](./02-features-new.md), [`03-backend-frontend-wiring-stale-pages.md`](./03-backend-frontend-wiring-stale-pages.md)

---

## 1. Purpose

Introduce a **configurable integrity layer** for EcoGyaan assessments so timed teacher question assignments (and optionally secure adaptive sessions) behave closer to platforms such as HackerEarth: server-authoritative timing, one-way progression, browser-event monitoring, anti-exfiltration controls, and an auditable integrity report for teachers—without turning the default learning check-in into a high-stakes exam.

## 2. Problem statement

Today the product already has several integrity primitives:

- Server-side per-question `deadlineAt` for teacher question assignments
- No return to earlier assignment questions
- Session ownership checks (`ownerId` / `userId`)
- Retry-safe adaptive answers and `Cache-Control: no-store` on many APIs
- Quarantine/replacement for reported questions

Gaps relative to secure online assessments:

| Gap | Risk |
| --- | --- |
| No tab/window blur or fullscreen leave tracking | Easy collaboration / second-device lookup |
| Client can be left while timer continues, but no integrity signal is recorded | Teachers cannot distinguish honest disconnects from abuse patterns |
| Copy/paste, print, and context menu are unrestricted on questions | Question bank leakage |
| Correct answers and explanations appear immediately after submit for assignments | Students can share keys mid-cohort if due windows overlap |
| Adaptive quiz payloads are not integrity-mode aware | Mixed high-stakes vs learning UX |
| No teacher-facing integrity summary | No operational response to suspicious attempts |
| Shared staff admin key still exists for review workspace | Separate from quiz integrity but in-scope for hardening notes |

## 3. Goals

1. **Server is source of truth** for time remaining, current question, and final score.
2. **Integrity mode is explicit** per assignment (or campus default), not forced on every educational check-in.
3. **Detect and record** common browser integrity events at a HackerEarth-like baseline.
4. **Reduce question leakage** during an active secure attempt.
5. **Give teachers a clear integrity report** without exposing other students’ answers.
6. **Preserve accessibility**: keyboard use, screen readers, and reduced-motion remain supported; controls that break a11y require documented exceptions and alternatives.

## 4. Non-goals (this release)

- Continuous webcam / microphone / screen-share proctoring
- Face recognition, ID document scanning, or biometric matching
- Lockdown browser installers or OS-level kiosk agents
- Detecting all forms of collusion (e.g. phone calls, external monitors)
- Replacing institutional SSO / exam policy
- Applying full secure mode to the default 35-question adaptive learning flow without teacher/campus opt-in

## 5. Integrity modes

| Mode | When used | Behavior summary |
| --- | --- | --- |
| `learning` (default) | Adaptive check-in; non-secure teacher posts | Current soft UX: explanations during practice, resume allowed, no blur penalties |
| `secure` | Teacher question assignment with integrity enabled | Full controls below |
| `secure_strict` | Optional later / campus pilot | Same as `secure` plus auto-submit after N critical violations |

Mode is stored on the classroom post / assignment metadata:

```json
{
  "integrity": {
    "mode": "secure",
    "requireFullscreen": true,
    "blockCopyPaste": true,
    "trackFocusLoss": true,
    "maxFocusLossWarnings": 3,
    "autoSubmitOnMaxViolations": false,
    "revealAnswers": "after_due",
    "shuffleOptions": true,
    "watermark": true
  }
}
```

Defaults when `integrity` is omitted: `mode: "learning"`.

## 6. Threat model (concise)

### Assets

- Question prompts, options, correct keys, explanations
- Attempt answers and scores
- Student account session cookies
- Teacher integrity reports

### Adversaries / misuse

1. Student collaborates via second device or chat while timer runs
2. Student copies questions to share with classmates still in the due window
3. Student manipulates client clock or crafted API calls to extend time
4. Student answers wrong `questionId` / replays previous question
5. Automated scraping of assignment endpoints while authenticated
6. Teacher account takeover via weak passwords (auth hardening adjacent)

### Trusted components

- Express API + MongoDB attempt documents
- HTTP-only session cookie after sign-in
- Server deadline computation (`deadlineAt`)

### Untrusted components

- Browser DOM, DevTools, extensions, local clock
- Any client-only “disable right click” (deterrent only)

## 7. Functional requirements

### 7.1 Server-authoritative timing (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| SEC-T1 | Per-question deadline remains computed only on the server | Changing client clock does not extend `deadlineAt` |
| SEC-T2 | Answer after deadline stores `null` (skip/timeout), advances index | Smoke + unit tests already partially cover; extend for secure mode |
| SEC-T3 | Client displays remaining time from server `deadlineAt` and server time skew | Response includes `serverNow` ISO timestamp; client offsets local clock |
| SEC-T4 | Leaving/reloading the page does not pause the timer | Documented in UI; resume returns same `deadlineAt` |
| SEC-T5 | Optional assignment-level overall deadline (`dueAt`) rejects starts after due | `POST .../start` returns 403 with clear message |

### 7.2 One-way navigation & anti-replay (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| SEC-N1 | Cannot revisit previous questions in secure mode | UI has no back-to-previous; API rejects answers for non-current `questionId` (already 409) |
| SEC-N2 | Optimistic concurrency on attempt `index` | Concurrent answers for same index: one wins; other gets refreshed state |
| SEC-N3 | Completed attempts cannot be restarted | `POST .../start` returns existing results |
| SEC-N4 | Adaptive secure sessions (if enabled) keep retry-safe answer semantics | Same choice → replay; different choice → 409 |

### 7.3 Browser integrity telemetry (P0 for `secure`)

Record **integrity events** from the client; server validates session ownership and rate-limits.

| Event code | Trigger | Severity |
| --- | --- | --- |
| `focus_lost` | `window` `blur` / `visibilitychange` → hidden | warning |
| `focus_restored` | focus / visible again | info |
| `fullscreen_exit` | exited fullscreen while question active | warning |
| `fullscreen_denied` | user declined fullscreen when required | warning |
| `copy_attempt` | copy/cut on question surface | warning |
| `paste_attempt` | paste into answer UI | info |
| `context_menu` | right-click / contextmenu on question | info |
| `print_attempt` | beforeprint | warning |
| `devtools_suspect` | optional heuristic (window size delta); never sole evidence | info |
| `heartbeat_miss` | client missed N heartbeats while attempt active | warning |
| `multi_tab_suspect` | BroadcastChannel / `navigator.locks` detects second tab | critical |
| `violation_threshold` | warnings exceeded configured max | critical |

Storage (per attempt):

```json
{
  "integrityEvents": [
    {
      "code": "focus_lost",
      "at": "2026-12-09T04:42:00.000Z",
      "questionIndex": 2,
      "meta": { "hiddenMs": 4200 }
    }
  ],
  "integritySummary": {
    "focusLossCount": 2,
    "fullscreenExitCount": 0,
    "copyAttemptCount": 1,
    "criticalCount": 0,
    "score": 92
  }
}
```

| ID | Requirement | Acceptance |
| --- | --- | --- |
| SEC-E1 | Client posts events to `POST /api/student/assignments/:postId/integrity` | Auth + ownership required; invalid codes rejected |
| SEC-E2 | Server ignores events for completed attempts except late `heartbeat` cleanup | 409 or silent no-op with documented status |
| SEC-E3 | Integrity score starts at 100; deductions configured per event class | Deterministic unit tests |
| SEC-E4 | Teacher can view summary + timeline for their own posts only | No cross-teacher leakage |
| SEC-E5 | Students see a soft banner listing warnings during the attempt | No raw teacher scoring formula required on student UI |

### 7.4 Fullscreen & focus policy (P0 for `secure`)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| SEC-F1 | On start, prompt for fullscreen when `requireFullscreen` | Attempt proceeds if denied but records `fullscreen_denied` |
| SEC-F2 | Each exit from fullscreen records `fullscreen_exit` | Count visible in teacher report |
| SEC-F3 | Focus loss longer than `graceMs` (default 1500) increments warning | Short alt-tab flicker under grace does not warn |
| SEC-F4 | When `autoSubmitOnMaxViolations` and warnings ≥ max | Server finalizes remaining answers as timeouts |
| SEC-F5 | Accessibility: fullscreen is never the only way to take the quiz | Campus can set `requireFullscreen: false`; keyboard path documented |

### 7.5 Anti-exfiltration UX (P1; deterrent, not cryptographic)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| SEC-X1 | Disable copy/cut/context menu on question prompt and options in secure mode | Events still logged if attempted |
| SEC-X2 | CSS / selection restrictions on question card | User-select none on prompt/options; inputs remain operable |
| SEC-X3 | Optional visible watermark with student email + attempt id | Watermark present in secure mode screenshots of UI |
| SEC-X4 | `revealAnswers`: `immediate` \| `after_submit` \| `after_due` | Default for secure: `after_due`; learning: current immediate explanations for adaptive practice |
| SEC-X5 | Secure assignment results hide correct keys until policy allows | API omits `correct` / `explanation` until reveal gate passes |
| SEC-X6 | Response headers: keep `Cache-Control: no-store` on all attempt payloads | Verified in tests |

### 7.6 Question delivery hardening (P1)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| SEC-Q1 | Public question payload never includes answer index or misconception map keys that reveal correctness | Already true for adaptive `publicQuestion`; mirror for assignments |
| SEC-Q2 | Optional per-attempt option shuffle with stored permutation | Grading uses original answer index via permutation map server-side |
| SEC-Q3 | Optional question order shuffle at start | Fixed order stored on attempt; resume restores same order |
| SEC-Q4 | Rate-limit answer + integrity endpoints per user | e.g. 60 req/min; 429 with Retry-After |

### 7.7 Heartbeats & multi-tab (P1)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| SEC-H1 | Client sends heartbeat every 15s during active secure attempt | Server updates `lastSeenAt` |
| SEC-H2 | Use `navigator.locks` or BroadcastChannel so a second tab is detected | Second tab shows blocking “already open” message; event logged |
| SEC-H3 | Missed heartbeats (≥ 45s) recorded but do **not** auto-fail by default | Avoid punishing flaky mobile networks |

### 7.8 Auth & transport (P0 adjacent)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| SEC-A1 | All assignment/integrity routes require signed-in student | 401 otherwise |
| SEC-A2 | Session cookie remains HTTP-only; Secure in production | Existing middleware behavior retained |
| SEC-A3 | CSRF: same-site lax cookie + same-origin Vite/API routing is baseline; document risk if split origins | If `CLIENT_ORIGIN` is cross-site, add CSRF token plan before pilot |
| SEC-A4 | Do not log question text, answers, or passwords | Align with existing generator request-id logging practice |
| SEC-A5 | Teacher self-signup remains a known risk; document invitation/approval as campus follow-up | Called out in README Current boundaries |

## 8. API additions

### 8.1 Start / state responses

Extend assignment state:

```http
GET /api/student/assignments/:postId
```

```json
{
  "assignment": {
    "postId": "...",
    "title": "...",
    "integrity": { "mode": "secure", "requireFullscreen": true, "revealAnswers": "after_due" }
  },
  "serverNow": "2026-12-09T04:42:00.000Z",
  "attempt": {
    "index": 0,
    "total": 5,
    "deadlineAt": "...",
    "question": { "questionId": "...", "prompt": "...", "options": ["..."] },
    "integritySummary": { "focusLossCount": 0, "score": 100 }
  },
  "results": null
}
```

### 8.2 Integrity ingest

```http
POST /api/student/assignments/:postId/integrity
Content-Type: application/json

{
  "events": [
    { "code": "focus_lost", "clientAt": "2026-12-09T04:42:01.000Z", "questionId": "...", "meta": { "hiddenMs": 2000 } }
  ]
}
```

Response: updated `integritySummary` + optional `action: "continue" | "warn" | "finalize"`.

### 8.3 Heartbeat

```http
POST /api/student/assignments/:postId/heartbeat
```

Or fold into integrity with `code: "heartbeat"`. Prefer one endpoint to reduce surface area.

### 8.4 Teacher integrity view

```http
GET /api/teacher/posts/:postId/integrity
```

Returns de-identified-enough rows for the teacher’s roster of submissions:

- student display name / email (teacher already knows class members)
- score, completedAt
- integritySummary
- event timeline (cap length, e.g. latest 200 events)

Must enforce post ownership.

## 9. Data model changes

### `ClassroomPost` / assignment document

Add optional `integrity` object (schema as in §5).

### `AssignmentAttempt`

Add:

- `integrityEvents: [...]`
- `integritySummary: {...}`
- `lastSeenAt: Date`
- `optionPermutation: [number]` (optional)
- `questionOrder: [string]` (optional)
- `finalizeReason: "completed" | "due" | "violations" | null`

### Adaptive `QuizSession` (optional phase 2)

Only if campus enables secure adaptive mode: same event array + policy flag on start body.

## 10. Frontend requirements

### Student assignment UI (`StudentQuestionAssignment.jsx`)

1. Read `assignment.integrity.mode`.
2. If `secure` / `secure_strict`:
   - Enter secure shell (fullscreen prompt, watermark, copy blockers)
   - Subscribe to blur/visibility/fullscreen/copy/paste/print
   - Flush events in batches (≤ 2s or 10 events)
   - Show warning count and remaining threshold
   - Block second tab
   - Compute remaining time with `serverNow` skew
3. On visibility restore, **refetch** assignment state (ties to stale-page spec).
4. Respect `revealAnswers` when rendering results.

### Teacher UI

1. Toggle integrity mode when publishing a question assignment (`AssignmentBuilder.jsx`).
2. Show integrity column on submissions / workspace.
3. Detail drawer: timeline + summary score.

### Adaptive quiz UI

No secure shell unless start options request it. Keep PRODUCT principle: avoid default time pressure.

## 11. Accessibility & fairness

- Never rely solely on mouse-only gestures.
- Provide text alternatives for watermark (aria-hidden decorative).
- Focus loss from assistive tech / OS permission dialogs: grace period + “I am still here” acknowledge button that pauses warning accrual for 30s (logged as `accessibility_ack`).
- Document that integrity scores are **signals**, not academic misconduct verdicts; human review required before punitive action.
- Color alone must not indicate violation state.

## 12. Privacy

- Integrity events are student personal data linked to the account.
- Retention: follow `SESSION_RETENTION_DAYS` / campus policy; include in deletion when student deletes related records where applicable.
- Do not put raw integrity timelines into aggregate campus analytics.
- Opt-in aggregate quiz consent remains separate from integrity logging (integrity is operational for the assignment the student chose to start).

## 13. Testing plan

| Layer | Cases |
| --- | --- |
| Unit | Integrity score deductions; reveal gate; permutation grading |
| API | Deadline timeout; integrity POST auth; teacher ownership; rate limit |
| Smoke | Start → focus loss → answer → complete → teacher summary |
| UI | Fullscreen deny path; second tab block; server skew display |
| Regression | Learning-mode assignments unchanged; adaptive quiz unchanged |

Extend `server/scripts/smoke-question-assignment.js` and add `server/test/assignment-integrity.test.js`.

## 14. Rollout

1. Ship data model + API + learning-mode default (no UX change).
2. Enable secure mode behind teacher toggle for question assignments only.
3. Pilot with one class; tune grace periods and score weights.
4. Consider `secure_strict` auto-finalize only after pilot evidence.

## 15. Open questions for campus

1. Is integrity telemetry allowed under the institution’s privacy notice as-is?
2. Should teachers see student email on integrity reports or only opaque attempt ids?
3. What integrity score threshold warrants outreach vs ignore?
4. Are overlapping due windows acceptable when `revealAnswers` is `after_submit`?

## 16. Definition of done

- [ ] Teacher can publish a question assignment with `integrity.mode = secure`
- [ ] Server-side timer + skew + no-store verified by tests
- [ ] Focus/fullscreen/copy events recorded and shown to teacher
- [ ] Correct answers hidden until reveal policy allows
- [ ] Learning-mode adaptive flow remains unchanged by default
- [ ] Accessibility grace path documented and implemented
- [ ] Specs cross-linked from README; security tests green

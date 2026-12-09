# Spec 03 — Backend ↔ frontend wiring & stale-page fixes

**Status:** Draft  
**Workstream:** Wiring / freshness  
**Product:** EcoGyaan  
**Depends on:** Existing Express API + React SPA (`src/App.jsx`, `StudentQuestionAssignment.jsx`, `TeacherDashboard.jsx`, `StaffReview.jsx`)  
**Related:** [`01-security-quiz-integrity.md`](./01-security-quiz-integrity.md), [`02-features-new.md`](./02-features-new.md)

---

## 1. Purpose

Make the SPA and API **contractually consistent and temporally fresh** so students, teachers, and staff never act on stale classroom posts, expired assignment timers, orphaned localStorage session IDs, or cached auth state—especially as Specs 01–02 add integrity telemetry and richer teacher/student flows.

## 2. Problem statement

Observed gaps in the current React/Express prototype:

| Gap | Evidence | User impact |
| --- | --- | --- |
| Student classroom fetch only on mount | `StudentDashboard` `useEffect(..., [])` for `GET /api/classroom` | Teacher publishes while student sits on dashboard → empty/old list until full remount |
| Completions refresh is partial | Completions load on `user.userId`; no visibility refetch | Mark-done / scored results elsewhere can diverge until remount |
| No `visibilitychange` / `pageshow` (bfcache) / `focus` refetch | Nowhere in `src/` | Mobile tab switch, bfcache restore, and alt-tab leave UI frozen |
| Assignment timer uses local `Date.now()` vs `deadlineAt` without `serverNow` | `StudentQuestionAssignment.jsx` | Clock skew can show wrong remaining seconds; expiry refetch exists but resume after long hide can flash stale question until effect runs |
| Dual session ID sources | `localStorage` `ACTIVE_SESSION_KEY` / `SAVED_SESSION_IDS_KEY` vs `GET /api/quiz/mine` | Orphan IDs after other-device delete or retention cleanup; resume 404 noise |
| Auth `/me` only at boot | `App` `useEffect` once | Expired session cookie → UI still shows signed-in until a failing write |
| Teacher workspace load once | `TeacherDashboard` `useEffect(..., [])` | Submission counts stale while teacher keeps tab open |
| Fragmented client HTTP helpers | `api` in `App.jsx`, `request` in assignment, `teacherRequest`, staff `request` | Inconsistent credentials (`credentials` default), error shape, and future CSRF headers |
| Incomplete `Cache-Control: no-store` | Present on many student/teacher/auth routes; **missing** on several quiz mutating/read paths (`POST /start`, `GET .../resume`, `POST .../answer`, etc.) | Intermediary/browser can serve stale quiz JSON |
| Spec 01/02 contracts not yet reflected in client types | N/A (docs) | Implementers risk wiring integrity/submissions ad hoc |

## 3. Goals

1. **Server is authoritative** for classroom lists, completions, quiz sessions, assignment attempts, and auth user.
2. **Refetch on return to the page** (visibility, bfcache pageshow, window focus) for live student/teacher surfaces.
3. **Single shared client API helper** with credentials, no-store-aware errors, and optional 401 → sign-out.
4. **Consistent `Cache-Control: no-store`** on all authenticated or attempt-bearing JSON responses.
5. **Document and implement contracts** needed by Specs 01 and 02 so UI and API ship in lockstep.
6. Keep refetch polite: debounce, abort in-flight, avoid storms on rapid focus events.

## 4. Non-goals

- Full realtime (WebSocket / SSE) fan-out for classroom posts (P2 optional)
- Service worker / offline-first PWA
- Changing Mongo persistence model
- Implementing Spec 01 integrity product UI in this workstream beyond the refetch hooks it requires
- CDN cache tuning for static Vite assets (only API JSON is in scope)

---

## 5. Freshness model

### 5.1 Data classes

| Class | Examples | Freshness rule |
| --- | --- | --- |
| **Live feed** | Classroom posts, teacher workspace posts/submission counts, staff candidate queues | Refetch on mount + on `visibilitychange→visible` + `pageshow` (incl. `persisted`) + optional `focus` (debounced) |
| **Owned progress** | Completions, `/api/quiz/mine`, active assignment attempt | Same as live feed while the owning view is mounted; always refetch before acting on timer expiry |
| **In-attempt critical** | Current assignment question + `deadlineAt` | Refetch on visibility restore **immediately**; do not trust paused UI timer alone |
| **Session auth** | `/api/auth/me` | Boot + visibility restore (debounced ≥30s) + after 401 |
| **Static-ish** | `/api/quiz/meta`, curriculum | Mount / staff refresh; Cache-Control may be short private cache later; default no-store until measured |

### 5.2 Event wiring (client)

```text
document.visibilitychange → if visibilityState === "visible" → scheduleRefetch("visibility")
window.pageshow → if event.persisted OR always for safety → scheduleRefetch("pageshow")
window.focus → scheduleRefetch("focus")  // debounce 2s; coalesce with visibility
```

`scheduleRefetch` must:

1. No-op if document still hidden.
2. Debounce 300–500ms; coalesce bursts.
3. `AbortController` cancel prior in-flight refetch of same resource.
4. Skip if a mutation (`busy`) is in flight for that resource (queue one trailing refresh).

### 5.3 Surfaces & resources

| Surface | Resources to refresh |
| --- | --- |
| `StudentDashboard` | `GET /api/classroom`, `GET /api/student/completions` |
| Adaptive quiz parent (`App`) | `GET /api/quiz/mine` when dashboard visible; `GET /api/auth/me` |
| `StudentQuestionAssignment` | `GET /api/student/assignments/:postId` (full state) |
| `TeacherDashboard` | `GET /api/teacher/workspace` |
| `StaffReview` | Existing `refresh()` on visibility when authorized |

---

## 6. Concrete bug fixes (requirements)

### 6.1 Student classroom & completions (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| WIRE-C1 | Replace mount-only classroom fetch with a reusable `loadClassroom()` callable from mount + freshness events | Publishing a post in another tab appears after return without hard reload |
| WIRE-C2 | Completions use the same freshness scheduler | Marks and scored `results` update after return |
| WIRE-C3 | After assignment `onSubmitted`, refresh completions **and** classroom (submission may change badges) | Already partially via `onSubmitted`; ensure list not stale |
| WIRE-C4 | Show non-blocking “Updated just now” / last-refreshed only if refresh fails then succeeds—prefer silent success | Errors remain `role="alert"` |

### 6.2 Assignment timer resume vs stale UI (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| WIRE-A1 | Every assignment state response includes `serverNow` (ISO) | Client computes `skew = serverNow - Date.now()` once per payload |
| WIRE-A2 | Displayed remaining = `deadlineAt - (Date.now() + skew)` | Unit-testable helper |
| WIRE-A3 | On visibility/pageshow while attempt active, refetch assignment state before accepting answers | Prevents answering a question the server already timed out |
| WIRE-A4 | Keep expiry auto-refetch when `remaining === 0` | Existing effect retained; must use shared request helper |
| WIRE-A5 | If refetch shows `results`, transition to results view without requiring manual retry | |
| WIRE-A6 | Secure mode (Spec 01): visibility restore also flushes pending integrity events then refetches | Order: flush → refetch → update warnings |

### 6.3 Quiz session IDs: localStorage vs `/api/quiz/mine` (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| WIRE-Q1 | `/api/quiz/mine` is the **canonical** list for dashboard cards | Render from server sessions only |
| WIRE-Q2 | localStorage active ID is a resume **hint** only | On boot: if hint ∉ mine list, clear hint |
| WIRE-Q3 | On resume 404/409, remove ID from localStorage **and** local React saved list | Already mostly true; extend to mine sync |
| WIRE-Q4 | After successful mine fetch, prune `SAVED_SESSION_IDS_KEY` to ⊆ server IDs | No orphan multi-ID accumulation |
| WIRE-Q5 | Cross-device: new browser with cookie sees mine; empty localStorage still works | Documented |
| WIRE-Q6 | Do not invent sessions from localStorage alone | Never call resume in a loop over stale saved IDs without mine |

### 6.4 Auth /me refresh (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| WIRE-U1 | Shared helper treats HTTP 401 on any `/api/*` (except signin/signup) as session loss | Clear user, clear student quiz local state, route to landing/auth with notice |
| WIRE-U2 | Debounced `/api/auth/me` on visibility restore | Signed-out elsewhere → UI updates within one return-to-tab |
| WIRE-U3 | Role mismatch guards remain (student ↔ teacher view) | Existing effect kept; re-run after me refresh |

### 6.5 Cache-Control: no-store (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| WIRE-H1 | All JSON responses under `/api/auth/*`, `/api/quiz/*` (authenticated), `/api/student/*`, `/api/teacher/*`, `/api/classroom`, `/api/admin/*` set `Cache-Control: no-store` | Integration test or middleware assertion |
| WIRE-H2 | Prefer a small Express middleware `res.set("Cache-Control", "no-store")` for `/api` rather than per-handler copies | Reduces drift |
| WIRE-H3 | `204` deletions also send no-store | |
| WIRE-H4 | Spec 01 integrity/heartbeat endpoints included | |

**Known misses today (fix):** `POST /api/quiz/start`, `GET /api/quiz/:sessionId/resume`, `POST /api/quiz/:sessionId/answer`, `POST /api/quiz/:sessionId/report`, `GET /api/quiz/meta` (optional), some teacher POST responses—verify full audit at implementation time.

### 6.6 Shared client API helper (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| WIRE-F1 | Introduce `src/apiClient.js` (name flexible) exporting `api(path, options)` | Used by App, StudentQuestionAssignment, TeacherDashboard, StaffReview (staff adds `x-admin-key`) |
| WIRE-F2 | Always `credentials: "same-origin"` (or `include` if split origin is configured) | Session cookie sent consistently |
| WIRE-F3 | Normalize errors: `{ message, status, payload }` | Assignment “no longer current” handling preserved |
| WIRE-F4 | Optional `signal` for AbortController | Freshness refetches cancel cleanly |
| WIRE-F5 | Staff helper wraps shared client + admin header | One JSON parse path |

Sketch:

```js
export async function api(path, { method = "GET", body, headers, signal, adminKey } = {}) {
  const response = await fetch(path, {
    method,
    credentials: "same-origin",
    signal,
    headers: {
      "Content-Type": "application/json",
      ...(adminKey ? { "x-admin-key": adminKey } : {}),
      ...headers,
    },
    body: body != null ? JSON.stringify(body) : undefined,
  });
  // 204 → null; else JSON; throw on !ok with status
}
```

---

## 7. Contracts required by Specs 01 & 02

These fields/endpoints must be agreed here so features and security do not invent parallel shapes.

### 7.1 Assignment state (student)

```http
GET /api/student/assignments/:postId
Cache-Control: no-store
```

```json
{
  "assignment": {
    "postId": "...",
    "title": "...",
    "body": "...",
    "teacher": "...",
    "dueAt": null,
    "questionCount": 5,
    "timeLimitsSeconds": [60, 60, 45],
    "integrity": { "mode": "learning" }
  },
  "serverNow": "2026-12-09T04:42:00.000Z",
  "attempt": {
    "index": 0,
    "total": 5,
    "deadlineAt": "2026-12-09T04:43:00.000Z",
    "question": {
      "questionId": "...",
      "prompt": "...",
      "options": ["A", "B", "C", "D"],
      "timeLimitSeconds": 60
    },
    "integritySummary": { "focusLossCount": 0, "score": 100 }
  },
  "results": null
}
```

Rules:

- `attempt` and `results` are mutually exclusive for display (both null = not started).
- Public question never includes `correct` / misconception keying that reveals the answer.
- When `revealAnswers` blocks student review, `results.items[]` omit or null `correct` / `explanation` until gate passes (Spec 01).

### 7.2 Integrity ingest (Spec 01)

```http
POST /api/student/assignments/:postId/integrity
Cache-Control: no-store
```

Client must use shared `api()` + same freshness/ownership errors (401/403/409).

### 7.3 Classroom list

```http
GET /api/classroom
Cache-Control: no-store
```

```json
{
  "posts": [
    {
      "postId": "...",
      "kind": "assignment",
      "title": "...",
      "body": "...",
      "teacher": "...",
      "topic": "waste",
      "dueAt": null,
      "createdAt": "...",
      "questionCount": 5,
      "hasQuestions": true
    }
  ]
}
```

Additive fields (`hasQuestions`, `integrity.mode` summary) allowed; do not remove existing fields without a migration note.

### 7.4 Completions

```http
GET /api/student/completions
→ { "postIds": ["..."], "results": { "<postId>": { "score", "total", "items"? } } }

PUT /api/student/completions/:postId
Body: { "completed": true }
```

Scored question assignments that auto-complete via attempt must appear in `postIds` / `results` without requiring a separate mark-done (current server behavior—preserve and test).

### 7.5 Quiz mine

```http
GET /api/quiz/mine
Cache-Control: no-store
→ {
  "sessions": [
    {
      "sessionId": "...",
      "phase": "baseline|learning|post|complete",
      "index": 3,
      "total": 35,
      "createdAt": "...",
      "results": {}
    }
  ]
}
```

### 7.6 Auth me

```http
GET /api/auth/me
Cache-Control: no-store
→ { "user": { "userId", "email", "name", "role" } | null }
```

### 7.7 Teacher workspace & submissions (Spec 02)

```http
GET /api/teacher/workspace
→ { "questions": [...], "posts": [{ ..., "submissionCount": 0, "integrity": {...} }] }

GET /api/teacher/posts/:postId/submissions
GET /api/teacher/posts/:postId/integrity
```

Workspace refetch on visibility keeps `submissionCount` honest without websockets.

---

## 8. Server implementation notes

1. **Middleware:** `app.use("/api", (_req, res, next) => { res.set("Cache-Control", "no-store"); next(); })` early in `server/src/index.js`, after security headers if any.
2. **`serverNow`:** helper `const serverNow = () => new Date().toISOString()` included in assignment GET/start/answer/integrity responses.
3. **Idempotent reads:** GET classroom/completions/mine/assignment must remain safe to spam at human focus rates; optional light rate limit still returns 200 for GETs preferentially (429 only if abuse).
4. **ETag (P2):** optional weak ETags for classroom list to short-circuit JSON parse—**not** required for P0 if no-store + refetch is enough.

---

## 9. Frontend architecture notes

### 9.1 `useFreshData` hook (suggested)

```js
function useFreshData(load, { enabled = true, debounceMs = 400 } = {}) {
  // mounts load(); subscribes visibility/pageshow/focus; returns { reload, loading, error }
}
```

Use in StudentDashboard, TeacherDashboard, assignment session, and auth bootstrap—not inside every leaf component.

### 9.2 Assignment component

- Remove local duplicate `request`; import shared `api`.
- On `postId` change: abort prior load.
- Keep local `now` ticker; derive remaining with skew from last payload.
- Expose Retry button bound to `reloadProgress` (exists).

### 9.3 Testing hooks

- `data-freshness="classroom"` attributes optional for smoke.
- Deterministic skew tests with mocked `serverNow`.

---

## 10. Acceptance criteria (workstream DoD)

- [ ] Student on `/dashboard` with tab backgrounded ≥1 min sees new teacher assignment after return without hard reload
- [ ] Active timed assignment after backgrounding shows server-correct question and remaining time (skew-aware)
- [ ] Expiring a question while hidden finalizes/skips on next visible refetch
- [ ] localStorage session hint never shows a card absent from `/api/quiz/mine`
- [ ] Signing out in another tab → this tab loses authed chrome within one visibility cycle or next API call
- [ ] Single client helper used by student assignment + teacher + staff paths
- [ ] Automated check that sampled authenticated API responses include `Cache-Control: no-store`
- [ ] Spec 01 integrity refetch order documented in code comments near assignment visibility handler
- [ ] No product feature regressions in smoke-live / smoke-question-assignment

---

## 11. Testing plan

| Layer | Cases |
| --- | --- |
| Unit | Remaining-time skew helper; localStorage prune against mine list |
| API | Middleware sets no-store on quiz start/resume/answer; assignment payload has `serverNow` |
| Component | Mock visibilitychange triggers load spy once (debounced) |
| Smoke | Publish as teacher → student focus refresh → post visible |
| Manual | iOS Safari bfcache back-navigation restores assignment without stale prompt |

---

## 12. Rollout

1. Shared `api` helper + 401 handling (low risk).
2. Express `/api` no-store middleware + `serverNow` on assignment routes.
3. `useFreshData` on StudentDashboard + TeacherDashboard.
4. Assignment visibility refetch + skew.
5. Mine ↔ localStorage reconciliation.
6. Hook Spec 01 integrity flush into the same visibility path when secure mode lands.

---

## 13. Open questions

1. Is `window.focus` refetch too aggressive on desktop multi-monitor? (Mitigation: debounce + require `document.visibilityState === "visible"`.)
2. Should classroom polling exist as a 60s safety net while tab visible, or only event-driven?
3. Split CLIENT_ORIGIN deployments: confirm cookie `SameSite` + CSRF plan before `credentials: "include"`.

---

## 14. Definition of done

All P0 WIRE-* requirements implemented or explicitly waived with rationale; Specs 01–02 can rely on these contracts without inventing parallel client fetch stacks; smoke scripts green; stale classroom and stale timer bugs closed with regression tests.

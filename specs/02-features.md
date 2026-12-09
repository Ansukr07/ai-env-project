# Spec 02 — New product features (students, teachers, staff)

**Status:** Draft  
**Workstream:** Features  
**Product:** EcoGyaan  
**Depends on:** Current adaptive quiz, teacher workspace, classroom posts, staff review prototype  
**Related:** [`03-security.md`](./03-security.md), [`01-frontend-backend-fixes.md`](./01-frontend-backend-fixes.md)  
**Grounded in:** `PRODUCT.md`, `campus-environmental-awareness-prd.md`, `README.md`, and the React/Express app (`src/App.jsx`, `StudentQuestionAssignment.jsx`, `TeacherDashboard.jsx`, `AssignmentBuilder.jsx`, `StaffReview.jsx`, `server/src/routes/*`)

---

## 1. Purpose

Define the next product capability layer for EcoGyaan beyond the existing prototype: richer student learning loops, teacher class operations (including secure assignments from Spec 03), and staff quality/privacy workflows—without claiming certification, LMS replacement, or unvalidated learning outcomes.

## 2. Current baseline (what already ships)

| Area | Today |
| --- | --- |
| Student adaptive quiz | 35-item flow: 15 baseline (3/category) → 5 adaptive practice with feedback → 15 post-check; weak areas from baseline only |
| Student dashboard | Overview, assignments, announcements, topics, resources; account-bound completion marks; resume via `/api/quiz/mine` + localStorage shortcut |
| Teacher question assignments | Timed per-question attempts, one-way navigation, scored results with immediate explanations |
| Teacher publishing | Assignments (manual/CSV/saved questions), announcements, HTTPS resources; archive; self-selected teacher role |
| Staff review | Shared `ADMIN_API_KEY`: sources, generate/approve candidates, reports/quarantine, classroom publish, aggregate analytics with cohort suppression |
| Privacy | Optional aggregate consent at quiz start; min cohort 10; retention via `SESSION_RETENTION_DAYS` when set |

## 3. Problem statement

The PRD and PRODUCT promise adaptive assessment, grounded campus guidance, personal profiles, and privacy-safe coordinator views. Gaps that block a credible pilot:

| Gap | Who feels it |
| --- | --- |
| No clear pre/post narrative or delayed follow-up check-in | Students / evaluation |
| Assignment vs adaptive “check-in” language and progress UX are easy to confuse | Students |
| Teachers lack roster-level submission review, due-window controls, and integrity settings | Teachers |
| Teacher role is self-selected; no invitation / campus approval path | Campus ops |
| Staff key is shared; no per-reviewer identity for audit attribution | Staff |
| Profile uncertainty, misconception patterns, and resources are present but under-surfaced after results | Students |
| No student-facing “what changed after practice” summary that separates baseline from post | Students / research |
| Example/demo assignments still appear when no teacher posts exist—fine for demo, unclear for pilot | Students |

## 4. Goals

1. **Students** can complete learning check-ins and teacher assignments with clear purpose, resume, privacy controls, and understandable category profiles.
2. **Teachers** can author, schedule, monitor, and (optionally) harden timed question assignments, and publish announcements/resources without the staff key.
3. **Staff / coordinators** can maintain approved sources and question quality, and view suppressed aggregates—moving toward named staff accounts where campus policy requires it.
4. Features remain **evaluation-honest**: score change is a prototype signal unless equivalent forms and study design are campus-approved.
5. New UI and APIs stay consistent with Spec 01 freshness/wiring rules so published posts and attempt state do not go stale in the SPA.

## 5. Non-goals (this release)

- Formal course grades, transcripts, or LMS gradebook sync
- Webcam proctoring / biometric identity (see Spec 03)
- Fully autonomous publication of AI questions without human attestations
- Public leaderboards or identifiable student comparisons for coordinators
- Multilingual localization beyond documenting P1 follow-up (PRD FR-16)
- Replacing institutional SSO; invitation flow may still use email/password initially

---

## 6. Personas & jobs

| Persona | Job | Success |
| --- | --- | --- |
| Student | Understand campus sustainability topics and what to learn next | Completes check-in or assignment; sees category strengths/gaps with uncertainty; can resume or delete own data |
| Teacher | Assign timed questions and share class updates | Publishes assignment; sees submission count + optional integrity summary; archives outdated posts |
| Staff reviewer | Keep sources and generated items trustworthy | Approves/rejects with checklist; quarantines bad items; audit shows who/what/when |
| Sustainability coordinator | Spot awareness gaps without identifying students | Aggregate overview + evaluation CSV with suppression |

---

## 7. Feature packages

Priorities: **P0** pilot-critical, **P1** next, **P2** later.

### 7.1 Students — Learning check-in & profile (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-S1 | Onboarding copy states duration (~10–15 min), five topics, privacy/consent, and that this is educational not graded | Visible before `POST /api/quiz/start`; accessible |
| FEAT-S2 | Consent for aggregate analytics remains opt-in and stored on the session (`consented`) | Unchecked by default; staff analytics exclude non-consented |
| FEAT-S3 | Resume unfinished check-ins from dashboard using server `/api/quiz/mine` as source of truth | localStorage is shortcut only (Spec 01) |
| FEAT-S4 | Results profile shows per-category baseline mastery, post scores when complete, uncertainty / “more questions needed”, misconception tags (≥2 misses), and learning links from approved sources | Matches existing `resultSummary` + resources contract; no peer ranking |
| FEAT-S5 | Explicit “starting-point weak areas” section uses **only** baseline answers | Copy and data fields never mix practice feedback into weak-area prediction |
| FEAT-S6 | Skip + optional confidence continue to work; skips do not count as incorrect | Documented in UI; scores use scored items only |
| FEAT-S7 | Student can delete a saved session (answers + reports) | `DELETE /api/quiz/:sessionId` + dashboard refresh |
| FEAT-S8 | Report unclear questions from quiz/feedback | Quarantine pipeline remains staff-owned |

**API (existing, contract locked):**

- `GET /api/quiz/meta`, `POST /api/quiz/start`, `POST /api/quiz/:id/answer`, `GET /api/quiz/:id/resume`, `GET /api/quiz/mine`, `DELETE /api/quiz/:id`, `POST /api/quiz/:id/report`

**UI surfaces:** Landing → Auth → Dashboard overview / topics / resources; Quiz → Feedback → Results.

### 7.2 Students — Classroom feed & activity completion (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-S9 | Dashboard lists published assignments, announcements, and HTTPS resources from `GET /api/classroom` | Freshness per Spec 01 |
| FEAT-S10 | Distinguish **question assignments** (scored attempt) from **activity posts** (mark done) | Different CTAs: “Open questions” vs “Mark done” |
| FEAT-S11 | Activity completion persists to account via completions API | Not a teacher grade; teacher does not receive per-student activity marks in P0 |
| FEAT-S12 | When zero published assignments exist, show clearly labeled **example** activities | Demo copy must say examples are not teacher-assigned |
| FEAT-S12b | Topic chart must not mix `demoTopicScores` into real results | Today `App.jsx` uses `demoTopicScores[id]` whenever there is no completed check-in, including for topics missing from `latestAssignmentResult.topicScores`. Show demo numbers only when the student has neither a check-in nor an assignment topic score, and label that chart “Example data” |
| FEAT-S13 | Deep link `/dashboard/assignments/:postId` opens question assignment session | Back returns to assignments list |

### 7.3 Students — Timed teacher question assignments (P0 + Spec 03)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-S14 | Start/resume/answer flow remains server-authoritative for `deadlineAt` | Timer continues across leave/reload |
| FEAT-S15 | One attempt per student per post; completed attempts show score review | No restart after complete |
| FEAT-S16 | Secure mode UI when `integrity.mode` is `secure` / `secure_strict` | Implements Spec 03 student shell |
| FEAT-S17 | Reveal policy respected (`immediate` / `after_submit` / `after_due`) | Learning default may keep immediate explanations; secure default `after_due` |
| FEAT-S18 | Mobile-friendly one-question layout; keyboard operable | WCAG 2.2 AA target |

**API (extend):** existing student assignment routes + Spec 03 integrity/heartbeat + `serverNow` skew field.

### 7.4 Students — Post-session learning & follow-up (P1)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-S19 | After results, show short “what to do on campus” actions tied to weak categories | Links only to approved in-date sources or generic label |
| FEAT-S20 | Optional delayed follow-up check-in (PRD FR-17): invite after N days | New session; equivalent-form intent documented; not same item IDs as prior pre |
| FEAT-S21 | “Change since last complete check-in” delta view when ≥2 completed consented sessions exist | Private to student; not shown to teachers |

### 7.5 Teachers — Publishing workspace (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-T1 | Publish assignment / announcement / resource without staff key | Existing teacher routes |
| FEAT-T2 | Assignment builder: details, default timer, per-question timer, manual add, CSV import (≤50), saved question reuse, review-then-publish | Current `AssignmentBuilder.jsx` behavior retained and extended |
| FEAT-T3 | Integrity settings on publish (Spec 03): mode, fullscreen, revealAnswers, etc. | Defaults `learning`; secure opt-in |
| FEAT-T4 | Due date optional; after `dueAt`, new starts rejected (403) when enforced | Align SEC-T5 |
| FEAT-T5 | Archive removes from student feed; past attempts remain for owner | Student list excludes archived |
| FEAT-T6 | Workspace shows submission counts per owned post | Already partially present |

**Publish payload sketch:**

```json
{
  "kind": "assignment",
  "title": "Campus waste sorting",
  "body": "Answer each timed question. You cannot go back.",
  "topic": "waste",
  "dueAt": "2026-12-20",
  "defaultTimeLimitSeconds": 60,
  "integrity": {
    "mode": "secure",
    "requireFullscreen": true,
    "revealAnswers": "after_due",
    "trackFocusLoss": true
  },
  "questions": [ /* existing question objects */ ]
}
```

### 7.6 Teachers — Submissions & integrity review (P0/P1)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-T7 | List submissions for owned assignment: student display name/email, score, completedAt | Teacher ownership enforced |
| FEAT-T8 | Detail view shows per-item selected vs correct for the owning teacher even while the assignment is open | Student `revealAnswers` still hides keys from students until the policy allows |
| FEAT-T9 | Integrity summary column + timeline drawer | Spec 03 §8.4 |
| FEAT-T10 | Export CSV of scores for one post (P1) | No other students’ adaptive quiz data |

```http
GET /api/teacher/posts/:postId/submissions
GET /api/teacher/posts/:postId/integrity
GET /api/teacher/posts/:postId/submissions.csv
```

### 7.7 Teachers — Question bank hygiene (P1)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-T11 | Saved practice questions remain reusable across assignments | Archive stops new adaptive selection |
| FEAT-T12 | Teacher can preview a question as students will see it (no answer key in preview chrome) | Preview mode |
| FEAT-T13 | Soft duplicate warning when prompt similarity is high within own bank | Non-blocking warning |

### 7.8 Teachers — Account trust (P1 campus)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-T14 | Invitation or admin-approved teacher role replaces open self-signup for pilot | Document migration; demo accounts may remain for local |
| FEAT-T15 | Teachers cannot access staff admin routes | Role checks unchanged |

### 7.9 Staff — Content quality & sources (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-R1 | Source draft → approve/revoke with effective/review dates | Only in-date approved sources ground campus-specific claims |
| FEAT-R2 | Generate candidates with structured validation; pending until checklist attestations | Source support, one defensible answer, clarity |
| FEAT-R3 | Stale queue when source expires/changes | Dependent candidates not served |
| FEAT-R4 | Student reports → review / quarantine / restore | Quarantined items stop serving; sessions get replacement path |
| FEAT-R5 | Audit log of moderation actions | No student answer payloads in audit |

### 7.10 Staff / coordinators — Analytics (P0)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-R6 | Overview aggregates only opted-in complete sessions; suppress below 10 | Cells and complementary cells suppressed |
| FEAT-R7 | Adaptation replay aggregate | Policy version visible |
| FEAT-R8 | Evaluation CSV export with item/version grouping and exposure thresholds | Restricted research data; no session IDs/timings/PII |
| FEAT-R9 | Staff classroom publish remains available until teacher-only ops fully cover campus demos | Prefer teachers for class posts in pilot guidance |

### 7.11 Staff — Identity hardening (P1)

| ID | Requirement | Acceptance |
| --- | --- | --- |
| FEAT-R10 | Replace or wrap shared `ADMIN_API_KEY` with named staff accounts / IdP | Per-actor audit attribution |
| FEAT-R11 | Rate-limit invalid staff auth remains | Existing 20/15min baseline retained |

---

## 8. Cross-cutting product rules

1. **Grounding:** Campus-specific claims require approved current sources; otherwise label as general environmental knowledge (`PRODUCT.md`).
2. **Adaptation honesty:** Weak-area labels need ≥3 scored baseline items per category or show “more questions needed.”
3. **Privacy:** Individual results private; coordinator views aggregate-only; integrity events are operational for assignments (Spec 03) and excluded from campus aggregates.
4. **Accessibility:** No default time pressure on adaptive check-in; timed teacher assignments disclose timers before start; keyboard and screen-reader support.
5. **Fallback:** Generation outage must not block completion while approved bank coverage exists.
6. **Demo vs pilot:** Example assignments and built-in bank are demonstration content until campus review replaces them.

---

## 9. UX outline (by role)

### Student

1. Land → Start now / Sign in → Dashboard overview (counts + CTA to check-in or assignments).
2. Check-in: consent → baseline (no teaching) → practice with explanations → post → profile.
3. Assignments: list → intro (timer + integrity notice) → one question → results (gated) → back.
4. Announcements/resources: read-only feed; resources open HTTPS in new tab.

### Teacher

1. Sign in → `/teacher` overview stats → Assignments builder → publish.
2. Monitor submissions / integrity → archive when done.
3. Announcements & resources forms unchanged in structure; add refresh-on-focus (Spec 01).

### Staff

1. Staff review with key (or future named login) → Sources → Generate → Approve → Reports.
2. Analytics & CSV when cohort eligible.
3. Optional classroom publish for bootstrap content.

---

## 10. Data model additions (feature-facing)

| Entity | Additions |
| --- | --- |
| `ClassroomPost` | `integrity` object (Spec 03); optional `closesAt` alias of due enforcement |
| `AssignmentAttempt` | integrity fields; optional `finalizeReason` |
| `User` | optional `teacherStatus: "self" \| "invited" \| "approved"` (P1) |
| `QuizSession` | unchanged core; optional `followUpOfSessionId` (P1) |
| Completions | unchanged; keep activity marks separate from scored attempts |

---

## 11. Analytics & evaluation hooks

Features must not break PRD measures:

| Measure | Feature implication |
| --- | --- |
| Question quality | Staff checklist + quarantine remain mandatory for generated items |
| Adaptation fidelity | Keep versioned `adaptationTrace`; staff replay |
| Learning gain | Pre/post equivalent forms; UI must not present demo score deltas as validated learning |
| Weak-area F1 | Baseline-only labels; evaluator JSON remains de-identified |
| Completion / time | Instrument start→complete durations server-side (no PII in exports) |

---

## 12. Testing plan

| Layer | Coverage |
| --- | --- |
| API | Teacher publish with integrity; due rejection; submissions ownership; quiz mine vs foreign session 404 |
| Smoke | Student check-in E2E; teacher assignment start→timeout→complete; staff quarantine replacement |
| UI | Example vs real assignments copy; secure shell toggle; results reveal gate |
| Privacy | Analytics suppression at n&lt;10; non-consented exclusion |
| Regression | Adaptive length 35; CSV import ≤50; completions toggle |

Extend existing smoke scripts (`smoke-live.js`, `smoke-question-assignment.js`) rather than replacing them.

---

## 13. Rollout

1. **Docs/contracts** (this PR): Specs 01–03 aligned.
2. **Wiring freshness** (Spec 01): stop stale classroom/auth/session UI before larger feature UX.
3. **Teacher submissions + integrity settings**: unlock Spec 03 secure mode.
4. **Student profile polish + follow-up (P1)**.
5. **Named staff / invited teachers** when campus identity policy is ready.

---

## 14. Open questions

1. Should activity “mark done” remain student-private forever, or should teachers see completion rates only (aggregates)?
2. Pilot: voluntary orientation vs course-required? Affects consent copy.
3. Who is the campus source owner of record for each category?
4. Minimum cohort size confirmation (default 10)?
5. Are teacher-visible emails acceptable on submission lists under campus FERPA/privacy rules?

---

## 15. Definition of done

- [ ] Requirements FEAT-S1–S18 and FEAT-T1–T9 and FEAT-R1–R8 accepted or explicitly deferred with ticket IDs
- [ ] Integrity feature flags default to learning mode (no surprise secure UX)
- [ ] Spec 01 contracts for classroom, quiz mine, auth/me, and assignment state implemented or scheduled in same milestone
- [ ] Accessibility review of timed assignment intro + secure shell grace path
- [ ] No application claim of validated learning gain from demo forms
- [ ] Cross-links from `specs/README.md` remain accurate

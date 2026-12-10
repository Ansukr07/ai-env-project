# Features still to build or finish

**Audit date:** 2026-12-08. **Scope:** Source and documentation review of the current prototype. This is a product backlog, not a claim that every feature was tested in a deployed environment. P0 = needed for a trustworthy campus pilot, P1 = next product release, P2 = later expansion. Checkboxes mean outstanding work; an existing partial implementation is called out explicitly.

## What already exists

The app already has student and teacher email/password accounts; a student dashboard with assignments, announcements, topics, resources, saved practice and charts; a teacher publishing workspace; timed, scored question assignments; a 35-question baseline/adaptive/post practice flow; personal results; and a staff-key-gated source, candidate, report and aggregate review workspace. The API has persistence with MongoDB, question versioning, moderation, aggregate suppression, consent on practice sessions, and some retention/deletion support. These are prototypes or partial flows where noted below. See `README.md`, `PRODUCT.md`, and `01-frontend-backend-fixes.md`.

## P0 — Access, roles, and production readiness

- [ ] **Institutional identity and role approval.** Replace self-selected teacher signup with invitations, verified institutional accounts, or administrator approval. Give staff reviewers and coordinators individual accounts and separate permissions; record who performed each action. Student, teacher, reviewer, coordinator, and system-admin access must be enforced by the API, not only the UI.
- [ ] **Complete administrator workspace.** Add a durable `/admin` route and authenticated overview for user/role management, content review, source health, question quality, aggregate trends, audit history, and operational status. The existing Staff review screen covers only part of this and currently uses a shared key in the browser.
- [ ] **Reliable route and session restoration.** Give staff, quiz, feedback, results, teacher subsections, and student subsections direct-loadable URLs. Refresh and browser Back/Forward should restore the correct screen and server-backed session. The existing staff entry is not a durable route.
- [ ] **Deployment verification.** Configure and verify MongoDB, session cookies, production origin, CSRF protection, `MONGODB_URI`, `ADMIN_API_KEY` migration, and optional generator hosting. Run sign-in, student, teacher, staff, refresh and resume flows against staging; show useful 503/readiness errors.
- [ ] **Production retention and privacy policy.** Obtain campus-approved retention periods, consent wording, deletion/export process, and cohort threshold. Ensure serverless cleanup deletes expired sessions and associated reports, and that administrative access and exports follow the approved policy.
- [ ] **Replace demo content before pilot.** Supply campus-approved sources, resources, bin labels and collection guidance; review and replace built-in demonstration questions. Current pre/post forms are examples rather than validated equivalent assessments.

## P0 — Student dashboard and learning journey

- [ ] **Real-data dashboard states.** Remove illustrative scores and example activity counts from signed-in analytics, or confine them to an explicit demo mode. Show clear empty, loading, error and retry states for each panel. Keep practice sessions distinct from teacher assignments in labels and counts.
- [ ] **Unified progress view.** Show separately: assigned teacher quizzes, activity posts, in-progress adaptive practice, completed practice, due dates, and latest results. Each item should open its own saved state and display whether it is complete, overdue, unavailable or archived.
- [ ] **Student onboarding and privacy explanation.** Explain purpose, expected time, optional aggregate consent, general versus campus-specific content, accessibility options, and how to delete data before starting a real assessment. Preserve consent state and allow the campus-approved withdrawal flow.
- [ ] **Personal learning plan.** Turn weak categories, repeated misconceptions and approved resources into actionable next steps; explain uncertainty and minimum question coverage. Let students revisit results and distinguish baseline knowledge from immediate post-practice change.
- [ ] **Announcements and resources experience.** Add sorting/filtering by topic and recency, clear read/open states where useful, and expired or withdrawn content handling. Confirm that linked campus resources remain current.
- [ ] **Assignment due-date behavior.** Decide whether `dueAt` is informational or blocks starts/submissions. Make API behavior, dashboard status, teacher copy and late-result handling agree.

## P0 — Teacher workspace and classroom management

- [ ] **Classes and enrollment.** Basic teacher-owned classes, join codes, code rotation, student join/leave, enrollment checks, and class-targeted publication are implemented. Finish institutional roster import, multiple teacher membership, teacher-managed enrollment removal/transfers, and migration or archival of older global teacher posts before a campus pilot.
- [ ] **Assignment management.** Add draft, preview, edit, schedule, publish, close, archive and restore states; specify what changes are allowed after a student begins. Provide a clear archived/history view and preserve completed attempts when source questions or posts change.
- [ ] **Submission review and teacher analytics.** Let teachers see only their enrolled class's submissions, completion, question-level outcomes and aggregate topic gaps under the campus access policy. Current teacher overview counts published posts/questions but does not show student attempts or outcomes.
- [ ] **Question bank management.** Let teachers search, filter, preview, edit/version, archive and reuse their own questions. Show CSV row validation errors and duplicate warnings before import. Clarify whether teacher-authored items may enter adaptive practice and what review standard applies.
- [ ] **Refresh and error recovery.** Provide explicit refresh or tab-focus revalidation, loading/empty states, and retry for teacher workspace data. Remove dead form branches and align publication confirmation with actual server state.
- [ ] **Assignment contract.** Define timed-question expiry, skip behavior, retries, archived posts, due dates, and immutable question snapshots; test the teacher-to-student lifecycle. Current timed assignments are single-attempt, auto-skip on timeout, and scored, but the whole lifecycle needs a stable contract.

## P0 — Quiz and assessment types

- [ ] **Validated baseline assessment.** Build a reviewed anchor bank with balanced category and difficulty coverage, no teaching feedback until baseline completion, skip/confidence handling, and adequate item availability. The current 15-item baseline is a prototype.
- [ ] **Adaptive practice as a distinct mode.** Make the five-question adaptive segment clearly separate from baseline and post-check, with visible progress, selection rationale, approved fallback items and explicit handling when a category cannot be covered. Audit the selection policy against a fixed-quiz baseline.
- [ ] **Equivalent-form post-assessment.** Create independently reviewed, matched-difficulty, non-repeating post items; counterbalance forms where needed. Report score change with sample size and uncertainty, without implying durable learning from one sitting.
- [ ] **Teacher quizzes with configurable rules.** Extend current timed multiple-choice assignments with explicit settings for per-question/whole-quiz time, attempts, availability window, randomization, feedback release, passing criteria and accommodations. Keep scoring and saved results server authoritative.
- [ ] **Question feedback quality.** For each mode, define when correct answers, explanations, distractor explanations, source links and misconception labels appear. Ensure baseline and post items do not teach before the comparison is complete.
- [ ] **Assessment accessibility.** Verify keyboard, screen-reader, focus, timer announcements, reduced motion, color contrast, mobile layouts and pause/extra-time accommodations. Do not impose default time pressure on the personal assessment.

## P0 — Admin, review, analytics, and content safety

- [ ] **Coordinator dashboard.** Expand the existing aggregate overview into category trends, baseline/post change, completion, skipped-response share, item quality, adaptation coverage and source freshness, with clear sample sizes and suppression. No coordinator drill-down to identifiable student answers.
- [ ] **Privacy-safe filtering and exports.** Add approved cohort/time filters only after minimum-cell and complementary suppression rules are set. Keep restricted exports auditable and aligned with consent and retention.
- [ ] **Full moderation lifecycle.** Give reviewers searchable queues for source drafts, generated candidates, question reports, stale items and quarantined items; support edit, approve/reject, reason, restore and audit history. Ensure a quarantined or expired item stops serving immediately.
- [ ] **Source governance.** Assign an owner and review cadence to each campus source, alert before expiry, show dependent questions, and require re-review after source changes. Avoid campus-specific claims when current approved material is absent.
- [ ] **Generator operating state.** Show generator/provider readiness in staff UI, disable Generate with an actionable reason when unavailable, monitor validation rejection and provider failure, and verify approved-bank fallback under outage.
- [ ] **Operational monitoring.** Track API latency, failed sign-ins, session errors, item reports, question coverage, source age, generation failure/cost and data cleanup. Provide request IDs without logging private answers or source excerpts.

## P1 — More quiz formats and learning features

- [ ] **Topic practice quizzes.** Offer a short quiz for each of the five categories, with clear distinction from the balanced assessment and no misleading weak-area claim from too few answers.
- [ ] **Diagnostic and revision modes.** Add a concise placement quiz and a weak-topic revision quiz that sample different validated items, preserve coverage rules, and explain what each score means.
- [ ] **Delayed follow-up quiz.** Invite students to an equivalent short assessment after an approved interval to measure retention beyond immediate recall.
- [ ] **Multiple question formats.** Consider true/false, multiple select, matching, scenario-based questions and ordering only after each type has validated scoring, accessibility, review, and export support. Current system is multiple-choice only.
- [ ] **Teacher quiz templates.** Let teachers duplicate a reviewed quiz, mix bank and custom items, preview student view, and publish to a selected class. Keep question versions fixed for existing attempts.
- [ ] **Learning resources and campaigns.** Map approved resources to concepts and weak areas; track stale links. Recommend campus activities from sufficiently large aggregate evidence, with human approval.
- [ ] **Multilingual support.** Localize UI, questions, explanations and campus terminology with human review before publication; preserve the original and translated item versions.

## P1 — Evaluation and research

- [ ] **Independent weak-area validation.** Collect de-identified, independently reviewed paired reference assessments and run the existing evaluator. Report per-category precision/recall/F1, macro F1, calibration and unclassified rate; no accuracy claim is possible from code alone.
- [ ] **Learning-impact study.** Agree on protocol, sample size, consent and static-quiz comparison; analyze equivalent pre/post forms, confidence intervals, effect sizes, attrition and delayed retention.
- [ ] **Question-quality study.** Have two reviewers rate a stratified sample for factual accuracy, campus relevance, one defensible answer, clarity and fairness; track disagreement and critical errors.
- [ ] **Fairness and accessibility pilot.** Test with representative students and assistive technologies; inspect wording complexity, skips and differential item performance only where consent and sample sizes allow.

## P1 — Engineering completion

- [ ] **Shared frontend API client.** Standardize credentials, response parsing, timeouts, 401 handling, retries and request IDs across student, teacher, auth and staff screens.
- [ ] **Browser end-to-end coverage.** Cover direct URLs, Back/Forward, role redirects, timed assignment expiry, practice resume, teacher publication, review/quarantine, empty states and retry paths.
- [ ] **Staging load and outage tests.** Verify approved-bank response time, Mongo reconnect, generator outage fallback, session persistence across redeploys, and cleanup jobs with realistic data.
- [ ] **Documentation and data contracts.** Update README after route/auth decisions; document assignment snapshots, API permissions, environment setup, troubleshooting, and pilot limitations. Keep generated artifacts out of routine source commits.

## P2 — Later product expansion

- [ ] **Institution integrations.** Add approved single sign-on, course roster import or LMS integration only when a campus provides identity and data-sharing requirements.
- [ ] **Longitudinal learning history.** Show changes across separate assessment dates while distinguishing different quiz forms, uncertainty and consent status.
- [ ] **Campaign effectiveness views.** Compare aggregate awareness before and after specific campus campaigns with appropriate study design and privacy suppression.
- [ ] **Notifications.** Add opt-in reminders for due assignments, follow-up assessments and newly approved resources, with user controls and institutional delivery policy.

## Decisions needed before a campus pilot

1. Campus source owners, authoritative URLs/materials, languages and review dates.
2. Identity provider, teacher verification, staff/coordinator roles, and class enrollment model.
3. Participation/consent wording, minimum aggregate cohort, retention period, deletion/export workflow and data processor approval.
4. Whether teacher quiz due dates and timers are enforceable, and what accommodations are required.
5. Pilot evaluation protocol, validated item bank, sample size and deployment target.

## Pilot completion criteria

All five categories have sufficient reviewed, source-traceable items; student, teacher, reviewer and coordinator routes work after refresh; roles and class scope are enforced by the API; no demo scores appear as real results; baseline/adaptive/post forms behave as specified; completed work persists across redeploys; approved fallback works when generation is unavailable; privacy suppression and deletion pass tests; and the accessibility, security and evaluation gates above are documented with observed results.

# EcoGyaan product requirements document

**Status:** Draft for product and campus review

**Date:** 10 December 2026

**Scope:** Student learning, classrooms, assessments, content operations, and evaluation

## 1. Product purpose

EcoGyaan helps college students learn campus environmental practices and helps educators see which topics need clearer teaching. The five topics are waste and recycling, water, energy, e-waste, and single-use plastics. The core assessment is voluntary learning practice, not a grade, compliance decision, or remotely proctored exam.

The product has four connected experiences: a student dashboard and learning assessment; teacher classes, posts, questions, and assignments; staff source and question review; and privacy-safe aggregate evaluation. A separate graded-exam prototype exists in the codebase. It requires a distinct institutional policy and is outside the core learning assessment release decision.

## 2. Users and outcomes

| User | Job | Expected outcome |
| --- | --- | --- |
| Student | Learn campus practices and revisit weak topics | Complete a clear assessment, get explanations, and access assigned resources |
| Teacher | Organize a class and learning activities | Publish scoped posts and questions, review submissions, and manage materials |
| Staff reviewer | Keep guidance and generated questions trustworthy | Approve sources and candidates, resolve reports, and remove stale content |
| Sustainability coordinator | Find aggregate awareness gaps | See trends only where cohort privacy rules are met |
| Evaluation team | Check whether the assessment works | Replay decisions and compare weak-area labels with independent references |

## 3. Release scope and priorities

**P0 — pilot foundation:** accounts and roles; class enrollment; dashboard; reviewed learning content; 35-item learning session; deterministic adaptation; teacher assignments; content review; deletion and consent-aware aggregates; accessibility and outage fallback.

**P1 — content and learning improvement:** teacher material intake, retrieval-grounded advisory, more reviewed items, richer teacher feedback, and delayed follow-up assessment.

**Separate decision:** graded exams, campus-network restrictions, timers, focus or fullscreen incident handling, and any camera or microphone feature. These are not prerequisites for EcoGyaan learning practice. Their purpose, consent, accessibility, retention, and institutional authority require a separate PRD and approval before real student use.

## 4. Student journey and requirements

| ID | Requirement | Acceptance criterion |
| --- | --- | --- |
| ST-01 | Account and dashboard | Students can sign in, see their classes, assignments, announcements, topics, and resources; direct links enforce the same access rules as navigation |
| ST-02 | Class membership | A student joins with a teacher-provided code, can leave, and loses access to class posts while outside the class; code rotation invalidates the old code without removing members |
| ST-03 | Learning session | Serve 15 balanced baseline items, 5 adaptive practice items, and 15 distinct post-check items; each baseline and post-check has three items per topic |
| ST-04 | Response handling | Save answers, skips, and optional confidence; retrying the same answer is safe, while a conflicting retry is rejected; a session resumes after refresh |
| ST-05 | Feedback | Practice feedback explains the answer and links only to current, reviewed guidance; students can report unclear items |
| ST-06 | Results | Show topic scores, small-sample uncertainty, suggested study areas, and pre/post change with an explicit caveat that the forms are not psychometrically validated |
| ST-07 | Student control | Students can delete saved learning sessions; consent for aggregate analytics is explicit and excluded data stays out of reports |
| ST-08 | Access | Keyboard and screen-reader paths work; mobile layouts remain usable; skips do not count as incorrect answers |

Starting-point weak-area labels use only baseline responses. Fewer than three scored baseline responses for a topic yields “more questions needed.” A repeated misconception is shown only after the same allowed tag is missed twice. Student question payloads never contain an answer index or per-option misconception tags.

## 5. Teacher and classroom requirements

| ID | Requirement | Acceptance criterion |
| --- | --- | --- |
| TC-01 | Identity | Production teacher accounts are institution-provisioned; teacher-only actions require a signed-in teacher |
| TC-02 | Classes | Teachers create classes and rotate join codes; new teacher content is tied to a class and visible only to enrolled students |
| TC-03 | Posts | Teachers publish and archive announcements, HTTPS resources, activities, and question assignments; enrolled students with an existing attempt can finish an archived assignment |
| TC-04 | Questions | Teachers add individual questions or import up to 50 from CSV; saved teacher questions may be reused in an assignment as independent content snapshots |
| TC-05 | Submissions | Teachers view submissions for their own classes and see aggregate measures only above the privacy threshold |
| TC-06 | Materials | Teachers submit text, an HTTPS URL, or a PDF for review; the signed-in identity is supplied by the API; material remains outside retrieval until staff approval |

Teacher-authored questions are separate from model-generated candidates. They must still meet classroom content and access rules.

## 6. Assessment and AI requirements

The fixed baseline and post-check bank is separate from generated practice content. The API scores answers and selects practice questions with a deterministic, versioned policy. It ranks eligible questions by low topic score, sparse evidence, low optional confidence, and recent-topic coverage, then chooses difficulty near the target level. Every selection records the policy version, pool evidence, selected topic and difficulty, and reason. The same responses and candidate pool must replay to the same item. Changing the rule requires a new policy version.

Staff-triggered question generation sends at most five approved, in-date excerpts to the generator. The model returns one structured candidate with a defensible answer, citations from the supplied set, and permitted misconception tags. The generator and API both validate shape, metadata, citations, and near-duplicates. A candidate stays `pending_review` until a reviewer records source support, one defensible answer, and appropriate wording. Expired, revoked, or edited sources make dependent candidates stale. Model output never approves or publishes itself, and live quiz answers never call the generator.

The Bloom RAG service retrieves approved chunks for question-generation and advisory workflows. It analyzes completed response summaries and may provide study advice. The public result keeps the summary and study lines, omits retrieved chunk text, and still returns when the AI service is down. Its model provider is configured separately from the older generator. An available service with no provider key must report degraded capability rather than imply live model generation is working.

Source excerpts, uploads, and student reports are untrusted data. They cannot alter system instructions, scoring, answer keys, or approval state. Provider keys, prompts, and excerpts must stay out of logs and student payloads.

## 7. Staff content operations

Staff can draft, approve, revoke, and date-limit sources; generate and review candidates; review student item reports; quarantine or restore items; review teacher uploads; and inspect an audit trail. Quarantined content stops serving in new selections. Existing responses retain the item version needed for interpretation. Staff actions require a provisioned role and are attributable to a staff account.

The built-in question bank is demonstration content. Before a campus pilot, subject-matter reviewers must replace or approve local claims and independently review the baseline and post-check forms. Teacher materials must remain outside retrieval until staff approval.

## 8. Data, privacy, and reliability

- Store only data needed for accounts, classes, session progress, content review, and consented evaluation. Restrict individual results to the learner and authorized educational roles.
- Aggregate analytics include only opted-in completed sessions, suppress cohorts below 10, omit quarantined items, and require at least 10 exposures for an item row. Evaluation exports exclude session IDs, dates, and answer timings.
- Retention duration is a campus policy decision; configure it before a real pilot. Deletion must remove saved session answers and associated reports.
- Keep API, generator, and AI service behind defined roles and service boundaries. Browser traffic enters through Express; Python services are private dependencies.
- If a model provider, generator, or advisory service fails, learning sessions continue with approved content and clear degraded status. Never serve an unvalidated item to satisfy latency.
- Target WCAG 2.2 AA, responsive phone use, and durable answer state. Measure approved-bank question load at p95 under pilot load.

## 9. Evaluation and success criteria

These are proposed pilot gates, not claims about the current demo.

| Measure | Proposed gate | Evidence needed |
| --- | --- | --- |
| Question quality | At least 95% factually correct and 90% campus-relevant; no unresolved critical published error | Independent expert review of a stratified sample |
| Adaptive replay | At least 90% of eligible decisions match the documented policy | Versioned traces and replay against saved candidate pools |
| Weak-area labels | Macro F1 at least 0.80, with per-topic precision, recall, unclassified rate, and calibration | Independent balanced reference cases, de-identified and complete across five topics |
| Learning change | Proposed mean immediate gain of 10 percentage points | Equivalent reviewed forms, sample sizes, confidence intervals, effect sizes, and preferably a static-quiz comparison |
| Experience | At least 75% completion and 80% understandable-feedback rating | Consented pilot telemetry and student feedback |
| Privacy | No unauthorized disclosure; threshold suppression verified | Access-control and export checks |

No campus accuracy or learning-effect claim is justified until a pilot dataset and independent reference are collected. A paired score comparison or t-test alone would not establish durable learning; form equivalence, attrition, uncertainty, and a comparison group matter.

## 10. Release readiness and open decisions

The pilot can start only when campus source owners approve guidance, fixed forms have independent review, staff and teacher accounts use an institutional provisioning process, retention and consent are approved, accessibility checks pass, and the intended model providers are configured and exercised with a live smoke test. Provider-free operation remains a supported degraded mode for approved-bank learning.

The campus sponsor must decide: authoritative sources and owners; participation and consent model; languages; retention period; authorized staff roles; pilot sample and comparison design; and whether the separate graded-exam prototype should be pursued under its own policy.

## 11. Current implementation note

As checked on 10 December 2026, the API, generator, and Bloom RAG service are connected and healthy at the service level. The running Compose stack has 1,031 indexed AI chunks, but neither model-backed service has a provider credential, so live generation is degraded. Automated checks passed: 73 API tests, 17 generator tests, and 51 AI service tests. These checks do not replace campus content review, accessibility testing, or a real-provider smoke test.

This document supersedes the feature descriptions in the [earlier assessment PRD](campus-environmental-awareness-prd.md) where they differ. The earlier document remains useful for its original research proposal and historical targets.

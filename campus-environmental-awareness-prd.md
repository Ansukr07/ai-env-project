# Product Requirements Document

## Generative AI-Based Adaptive Environmental Awareness Assessment for College Campuses

**Status:** Draft 1.0  
**Date:** 2 October 2026  
**Product type:** Responsive web application  
**Primary users:** College students, sustainability coordinators, and faculty administrators

## 1. Executive summary

Colleges run sustainability campaigns, but a uniform quiz reveals little about what each student misunderstands or which campus practices need clearer communication. This product assesses awareness of campus waste segregation, water and energy conservation, e-waste disposal, and single-use plastics. It uses a reviewed campus knowledge base and generative AI to create contextual questions, adapts the next question to the learner's performance, explains mistakes, and recommends short learning resources. A private student profile shows strengths and gaps; an aggregate dashboard shows campus-wide awareness trends without exposing individual responses.

The product is an educational assessment tool. Its central claim is measurable: adaptive assessment and targeted feedback should identify weak categories accurately and improve post-assessment scores. Question quality and adaptation must be evaluated independently of learner satisfaction.

## 2. Problem and opportunity

### Current problem

- Static quizzes present the same questions regardless of prior knowledge, creating repetition for knowledgeable students and insufficient support for students with misconceptions.
- A single total score hides category-level gaps and provides little guidance about what to learn next.
- Generic environmental questions may conflict with local bin labels, collection points, or campus policies.
- Sustainability teams lack reliable, privacy-conscious evidence about which topics need better communication.

### Product opportunity

Use a campus-approved source library to generate varied, answerable questions; select subsequent questions according to demonstrated knowledge and uncertainty; and connect every result to an explanation and relevant campus action.

### Non-goals for the first release

- Certifying environmental compliance or replacing formal coursework grades.
- Giving authoritative advice on hazardous waste, local law, or health and safety beyond approved campus guidance.
- Inferring personal behavior, values, or environmental impact from quiz answers.
- Fully autonomous publication of new questions or campus policy claims without quality controls.
- Comparing identifiable students, departments, or small groups in public reports.

## 3. Users and jobs to be done

| User | Need | Successful outcome |
| --- | --- | --- |
| Student | Discover what I know and what I should do on my campus | Completes a short, accessible assessment and receives specific explanations and resources |
| Sustainability coordinator | Find awareness gaps and evaluate campaigns | Sees category trends, pre/post change, and question-quality signals without identifiable student data |
| Faculty/admin reviewer | Ensure content reflects campus practice | Approves source material and reviews questionable generated items |
| Research/evaluation team | Test whether adaptation works | Exports consented, de-identified evaluation data and reproducible metrics |

## 4. Goals and success measures

Targets below are **proposed pilot acceptance criteria**, to be confirmed after a baseline study. Report confidence intervals and sample sizes; do not treat a small or self-selected pilot as proof of campus-wide impact.

| Goal | Measure | Pilot target / test |
| --- | --- | --- |
| Valid, relevant questions | Expert reviewers score a stratified sample for factual correctness, campus relevance, one defensible answer, and clarity | At least 95% factually correct and at least 90% campus-relevant; zero unresolved critical safety/policy errors in published items |
| Genuine adaptation | Compare question topic/difficulty traces against a fixed-quiz baseline and predefined selection rules | At least 90% of eligible next-question decisions match the adaptive policy; show category targeting and difficulty shifts |
| Better learning | Difference in equivalent-form pre/post category and total scores; compare with a static-quiz group where feasible | Statistically and educationally meaningful gain, with effect size and uncertainty reported; pilot target of at least 10 percentage points mean gain |
| Weak-area identification | Agreement between predicted weak categories and an independent, balanced reference assessment | Macro F1 at least 0.80, plus per-category precision/recall; calibrate thresholds before deployment |
| Useful completion | Completion rate and time for a standard session | At least 75% completion; median assessment time 10–15 minutes |
| Trust and safety | Student-reported clarity, reviewer escalations, privacy incidents | At least 80% say feedback is understandable; zero unauthorized disclosure incidents |

## 5. Scope and assumptions

### Initial campus scope

One pilot campus, with five categories: waste segregation, water conservation, energy conservation, e-waste disposal, and single-use plastics. Each category has a curriculum map of concepts, common misconceptions, approved actions, and current campus sources. Campus-specific statements are enabled only where verified material exists. Otherwise, the system asks general questions and labels them as general.

### Assumptions to validate

- Campus staff can supply and maintain approved policies, bin labels, collection locations, and links.
- Students can access the product on a phone or shared computer.
- A consent and privacy review permits de-identified assessment analytics.
- Sufficient reference items can be authored or reviewed to evaluate weak-area classification independently of generated questions.

## 6. Core experience

1. **Onboard:** Student sees purpose, expected duration, privacy notice, voluntary participation/consent where applicable, and accessibility options. A pseudonymous identifier allows an optional return visit.
2. **Pre-assessment:** A balanced set of validated anchor questions samples all five categories and a range of difficulty. The system records answers and confidence optionally, without teaching feedback until the baseline is complete.
3. **Adaptive assessment:** After each answer, the system updates category mastery and uncertainty. It selects a topic and difficulty, then serves an approved cached question or generates a candidate grounded in approved sources. The student sees one clear question at a time, may skip, and can report ambiguity.
4. **Feedback:** After answering, the student sees the correct answer, a concise explanation, why plausible distractors are wrong, and a source or campus action. The system distinguishes a misconception from a single mistake and avoids overconfident labels.
5. **Personalized profile:** At session end, the student sees category scores with uncertainty, concepts to revisit, explanations, and targeted learning links. No peer ranking is shown.
6. **Learning and post-assessment:** Student reviews short resources, then answers equivalent but non-identical validated items. The product shows change with a caveat that one session does not establish durable learning.
7. **Aggregate review:** Authorized coordinators see sufficiently large, de-identified cohorts, trends, coverage, quality flags, and source freshness.

## 7. Functional requirements

Priorities: **P0** required for pilot, **P1** next release, **P2** later.

| ID | Priority | Requirement | Acceptance criterion |
| --- | --- | --- | --- |
| FR-01 | P0 | Manage campus knowledge sources with title, owner, URL/file, category, effective date, review date, and status | Only active approved sources can support campus-specific questions; expired sources are excluded |
| FR-02 | P0 | Define category/concept taxonomy and learning objectives | Every served question maps to one primary concept, one category, and a difficulty level |
| FR-03 | P0 | Produce MCQ questions with 3–4 options, one correct answer, explanation, source citation, misconception tags, and difficulty metadata | Candidate fails validation if any required field is absent or answer is unsupported |
| FR-04 | P0 | Validate generated items before serving | Automated checks reject recent near-duplicates, unknown source citations, metadata mismatches, malformed/duplicate options, and invalid answer indexes; every generated candidate remains unavailable until a reviewer records source-support, one-defensible-answer, and clarity/appropriateness checks |
| FR-05 | P0 | Maintain an approved question bank and generation cache | Serving continues from approved items when generation fails or times out; item versions and source versions are retained |
| FR-06 | P0 | Capture responses, skips, timestamps, question versions, and optional confidence | Each response links to a content-derived item version and assessment policy version; generated items also retain model, prompt, and source versions; retries do not create duplicate answers |
| FR-07 | P0 | Update category-level mastery and uncertainty after each response | Deterministic replay of a response sequence produces the same state and next-topic decision |
| FR-08 | P0 | Select next topic and difficulty using mastery, uncertainty, coverage, and recent repetition | Trace records why each item was chosen; all categories receive minimum coverage before any is declared strong |
| FR-09 | P0 | Stop or continue using configured length and confidence rules | Session has a hard maximum; early stopping cannot omit required category coverage |
| FR-10 | P0 | Show explanations and learning resources after assessment responses | Feedback cites approved material and distinguishes observed error from inferred misconception |
| FR-11 | P0 | Show a personal profile with strengths, weak areas, and uncertainty | Starting-point weak-area labels use only pre-learning answers; a category with fewer than three scored baseline items displays “more questions needed,” not a definitive label |
| FR-12 | P0 | Provide equivalent-form pre/post assessment | Post items do not repeat pre items; each form samples three items per category at matched difficulty levels |
| FR-13 | P0 | Provide role-based aggregate dashboard | Suppress cohorts below the approved minimum size; no student-level drill-down for coordinators |
| FR-14 | P0 | Allow students to report a question and reviewers to quarantine it | Quarantined items stop serving immediately; prior results remain traceable and can be excluded from analysis |
| FR-15 | P0 | Provide consent, deletion, retention, and export controls aligned with campus policy | Withdrawal/deletion request follows documented workflow; analytics respect consent status |
| FR-16 | P1 | Support multilingual questions and explanations | Human review of localized campus terminology before publication |
| FR-17 | P1 | Offer a short follow-up assessment after a delay | Improvement can be measured beyond immediate recall |
| FR-18 | P2 | Recommend campus activities or campaigns based on aggregate gaps | Recommendations cite observed aggregate evidence and approved campus resources |

## 8. Adaptive assessment design

### Mastery model

For the pilot, use an interpretable per-category estimate rather than an opaque model. Initialize each category with a modest prior; update it from scored responses, weighted by item difficulty and quality. Track uncertainty separately. A more advanced item-response or knowledge-tracing model can be evaluated later against this baseline.

### Selection policy

At each step:

1. Exclude recently seen concepts, invalid/quarantined items, and items unsupported by current sources.
2. Enforce minimum coverage across categories and difficulty levels.
3. Prioritize categories with low estimated mastery **and** categories with high uncertainty. Avoid repeatedly targeting one weak category at the expense of the others.
4. Choose difficulty near the learner's estimated ability: increase after sustained correct responses, decrease after sustained incorrect responses, and keep periodic medium-level checks.
5. Select an approved item or generate and validate a new candidate. If no suitable item is available, use an approved fallback or end the session with an explicit coverage limitation.

The policy is configurable and versioned. The product logs the candidate pool, selected category, chosen difficulty, and reason codes so adaptation can be audited. A “weak area” requires a minimum number of valid responses and a confidence threshold; otherwise the profile reports uncertainty.

### Example

A learner misses two questions about which materials belong in campus recycling bins. The system selects another waste-segregation concept at an easier level, with an explanation grounded in the campus bin guide. After improvement, it tests a medium-level application scenario and then returns to other categories to preserve coverage.

## 9. Generative AI and content quality requirements

- **Grounding:** Generation receives only approved, relevant source excerpts and taxonomy metadata. Every campus-specific claim must point to a source passage or be rejected.
- **Structured output:** Require a typed schema for question, options, answer key, rationale, source IDs, category, concept, difficulty, and misconception tags. Reject invalid output.
- **Validation:** Run format checks, option uniqueness, answer/rationale consistency, semantic duplicate detection, source support checks, and policy/safety rules. A separate model check may assist reviewers but is not the sole authority.
- **Human review:** Review all initial items and every item with a policy-sensitive claim. Every generated item requires an explicit approval checklist for source support, one defensible answer, and clarity/appropriateness before publication. Sample routine new items continuously. Reviewers can edit, approve, reject, or quarantine with a recorded reason.
- **Versioning:** Store model/prompt version, generation parameters, source versions, review decision, and item version. A changed source triggers re-review of dependent items.
- **Fallback:** If model service is unavailable, source retrieval fails, or validation rejects candidates, serve previously approved questions. Never show an unvalidated item to meet latency targets.
- **Prompt-injection resistance:** Treat uploaded sources and free-text reports as data. They cannot alter system instructions, scoring rules, or publication status.
- **Fairness:** Review question wording for language complexity and cultural assumptions unrelated to the target concept. Compare item performance across consenting groups only when sample sizes and privacy rules permit.

## 10. Data and privacy

### Core records

Campus; approved source/version; category and concept; question/version; review decision; pseudonymous learner; consent state; session; response; mastery snapshot; learning resource; aggregate metric; audit event.

### Data rules

- Collect the minimum data needed for assessment. Name, email, department, and demographic attributes are optional unless a campus-approved use case requires them.
- Keep student profiles private to the learner and authorized support roles. Coordinators receive aggregate results only.
- Set a campus-approved minimum cohort size for dashboard cells and exports; suppress complementary cells that could reveal a small group by subtraction.
- Define retention periods before pilot launch. Remove or anonymize raw responses after the approved period; preserve only permitted aggregate statistics.
- Encrypt data in transit and at rest, restrict roles, log administrative access, and review service-provider data handling before sending responses to an AI API.
- Report learning outcomes using de-identified data with consent where required. Do not use quiz answers for disciplinary decisions.

## 11. Non-functional requirements

| Area | Pilot requirement |
| --- | --- |
| Accessibility | Keyboard operable, screen-reader labels, visible focus, readable contrast, no time pressure by default; target WCAG 2.2 AA |
| Mobile usability | Responsive at common phone widths; one question per screen; progress and save/resume behavior clear |
| Performance | Approved-bank question loads within 2 seconds at p95 under pilot load; generation occurs ahead of need where possible |
| Reliability | Session answers persist after refresh/network interruption; generation outage does not prevent completion while bank coverage exists |
| Security | Role-based access, secure authentication for staff, rate limiting, audit log, reviewed third-party integrations |
| Observability | Monitor generation failures, validation rejections, item reports, latency, category coverage, and source age |
| Reproducibility | Version policy, content, prompts, and evaluation datasets so outcomes can be reproduced |

## 12. Evaluation plan

### Study design

Run a pilot with a representative, consented sample across relevant student groups. Use an independently reviewed question set for pre/post and weak-area ground truth. Where feasible, randomize participants to adaptive quiz plus targeted feedback versus a static quiz with equivalent content and time. Use equivalent forms, counterbalance form order, and keep post-assessment items unseen during instruction. Record attrition and baseline differences.

### Analyses

- **Question quality:** Two subject-matter reviewers independently rate a stratified sample of generated items. Report agreement, defect types, category and difficulty coverage, and acceptance rate.
- **Adaptation:** Replay response traces against the configured selection policy. Report correct policy decisions, changes in difficulty after answer streaks, topic targeting, and coverage violations. Compare engagement and information gained with the static baseline.
- **Learning:** Report total and category-level pre/post change, confidence intervals, effect sizes, and comparison with control. Separate immediate gain from delayed retention if follow-up is available.
- **Weak-area accuracy:** Compare predicted weak categories with results from the independent balanced assessment. Report macro F1, per-category precision/recall, calibration, and uncertain/unclassified rate.
- **Quality and equity:** Examine skip, report, and differential item-functioning signals; investigate flagged items before interpreting group differences.

### Failure criteria

Pause new item publication if a critical campus-policy or safety error is found. Rework the adaptive policy if it repeatedly under-covers categories or performs no better than the fixed baseline. Do not claim learning benefit if the study is underpowered or score gains are explainable by repeated items.

## 13. Dependencies and risks

| Risk/dependency | Impact | Mitigation |
| --- | --- | --- |
| Outdated campus guidance | Wrong answers or advice | Source owner, review dates, expiry, dependent-item re-review |
| Plausible but wrong AI output | Misconceptions reinforced | Grounding, structured validation, human review, reporting/quarantine |
| Too few items per concept | Repetition and weak adaptation | Seed reviewed bank before pilot; generation pipeline and coverage dashboard |
| Sparse responses | False weak-area labels | Minimum evidence threshold and explicit uncertainty |
| Practice effect in pre/post | Inflated learning estimate | Equivalent forms, control group, delayed assessment |
| Privacy leakage in small cohorts | Re-identification | Threshold suppression, role limits, privacy review |
| Unequal access or language demands | Biased measurement | Accessible design, pilot usability testing, item analysis |
| API outage or cost growth | Interrupted sessions or budget overrun | Cached approved bank, quotas, monitoring, fallback |

## 14. Delivery plan

| Phase | Deliverable | Exit criterion |
| --- | --- | --- |
| 0. Discovery | Campus source inventory, taxonomy, privacy review, research protocol, baseline item set | Source owners and assessment criteria approved |
| 1. Content foundation | Approved source library, reviewer workflow, seeded item bank, validation pipeline | Each category has sufficient reviewed items at multiple difficulty levels |
| 2. Student MVP | Onboarding, pre-assessment, adaptive session, feedback, profile, post-assessment | End-to-end session works on mobile and assistive technology; fallback verified |
| 3. Coordinator pilot | Aggregate dashboard, audit trail, quality monitoring, data export | Privacy thresholds and access tests pass |
| 4. Evaluation | Controlled pilot and analysis | Measures in Section 4 reported with limitations and go/no-go decision |

## 15. Open decisions for the campus sponsor

1. Which campus policies, locations, and learning resources are authoritative, and who maintains them?
2. Is participation voluntary, part of a course, or part of an orientation program? This affects consent and retention.
3. Which languages and accessibility accommodations are needed for the pilot?
4. What minimum cohort size and retention period does the campus privacy office require?
5. What sample size and evaluation design are feasible for a credible comparison with a static quiz?
6. Should students be able to revisit their profile after the session, and if so, how will identity be handled?

## 16. Definition of done for the pilot

The pilot is ready when approved campus sources and a reviewed question bank cover all five categories; every served item has a traceable answer and source; adaptive decisions are auditable; students receive accurate, appropriately uncertain profiles and usable feedback; staff see privacy-safe aggregates; accessibility and fallback paths work; and the evaluation protocol can measure question quality, adaptation, learning gain, and weak-area accuracy independently.

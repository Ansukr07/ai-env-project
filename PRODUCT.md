# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

MERN stack for the web application and API, with a FastAPI service for grounded question generation.

## Users

College students assessing their environmental awareness; sustainability coordinators reviewing privacy-safe aggregate gaps; and campus reviewers maintaining approved guidance.

## Product Purpose

Help college students understand their environmental awareness across waste segregation, water conservation, energy conservation, e-waste disposal, and single-use plastics. Adapt assessment topics and difficulty from prior responses, explain mistakes, recommend learning resources, and show individual category-level results. Give coordinators de-identified aggregate signals about campus awareness gaps.

## Positioning

An adaptive environmental awareness assessment tied to reviewed campus guidance, with question relevance, adaptation, learning improvement, and weak-area accuracy evaluated as product outcomes.

## Operating Context

Students complete a short assessment on a phone or computer, receive explanations and resources, and may take an equivalent post-assessment. Coordinators review aggregated results. Reviewers maintain authoritative campus sources and question quality.

## Capabilities and Constraints

- Initial assessment categories: waste segregation, water conservation, energy conservation, e-waste disposal, and single-use plastics.
- A learner profile should report category scores, uncertainty, misconceptions, and targeted learning links.
- Campus-specific claims require approved, current sources. Until provided, examples are general environmental knowledge and must be labeled as such.
- Generated questions require structured validation and human review for novel or policy-sensitive content. Approved questions provide an outage fallback.
- Individual results are private; coordinator views use aggregate data with small-cohort suppression.
- The student assessment, staff source/candidate review, question report/quarantine, and aggregate analytics flows are implemented as a prototype. Institutional deployment still depends on campus-approved content, identity/access policy, and privacy decisions.
- The student dashboard also shows staff-published assignments and teacher announcements. Assignment completion is kept on the student’s browser; it is not a teacher submission or account-level record. The staff key gates publishing until institutional teacher accounts exist.
- Campus identity, approved source material, privacy retention periods, and deployment target remain undecided.

## Evidence on Hand

The project PRD is `campus-environmental-awareness-prd.md`. No campus policies, official learning materials, visual brand assets, or outcome data have been supplied. Do not fabricate them.

## Product Principles

- Ground campus instructions in current approved sources.
- Adapt to demonstrated knowledge while maintaining balanced category coverage.
- Sample three baseline questions per category before any teaching feedback, and base starting-point weak-area labels only on that pre-learning evidence.
- Explain answers and communicate uncertainty clearly.
- Keep personal results private and aggregate reporting de-identified.
- Evaluate learning and question validity independently of engagement.

## Accessibility & Inclusion

The responsive web experience should target WCAG 2.2 AA, support keyboard and screen-reader use, and avoid default time pressure.

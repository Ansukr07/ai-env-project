# EcoGyaan workstream specs

These documents define three coordinated implementation workstreams for EcoGyaan (campus environmental awareness assessment). They are written against the current MERN + FastAPI codebase and the product constraints in `PRODUCT.md` and `campus-environmental-awareness-prd.md`.

| Spec | Focus | Primary surfaces |
| --- | --- | --- |
| [`01-security-quiz-integrity.md`](./01-security-quiz-integrity.md) | HackerEarth-style quiz integrity for timed teacher assignments and optional secure adaptive sessions | `server/src/routes/student.js`, assignment attempt model, student assignment UI |
| [`02-features-new.md`](./02-features-new.md) | New product features for students, teachers, and staff | Dashboard, teacher workspace, adaptive quiz, classroom posts |
| [`03-backend-frontend-wiring-stale-pages.md`](./03-backend-frontend-wiring-stale-pages.md) | API/UI contracts, cache freshness, and fixing stale SPA pages | `src/App.jsx`, client fetch helpers, Express `Cache-Control`, resume/refetch |

## Reading order

1. Security (integrity policy and threat model)
2. Features (what new capability ships)
3. Wiring / stale pages (how client and API stay consistent while delivering 1 and 2)

## Shared non-goals

- Not a replacement for campus LMS proctoring vendors or formal graded certification.
- No webcam or biometric identity verification in the first integrity release unless campus policy and consent review explicitly approve it.
- Adaptive learning check-ins remain low-pressure by default; secure mode is opt-in per teacher assignment or campus policy.

## Status

Draft for implementation planning. Acceptance criteria in each file are the definition of done for that workstream.

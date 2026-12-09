# EcoGyaan workstream specs

These documents define three coordinated implementation workstreams for EcoGyaan (campus environmental awareness assessment). They are written against the current MERN + FastAPI codebase and the product constraints in `PRODUCT.md` and `campus-environmental-awareness-prd.md`.

| Spec | Focus | Primary surfaces |
| --- | --- | --- |
| [`03-security.md`](./03-security.md) | HackerEarth-style quiz integrity for timed teacher assignments and optional secure adaptive sessions | `server/src/routes/student.js`, assignment attempt model, student assignment UI |
| [`02-features.md`](./02-features.md) | New product features for students, teachers, and staff | Dashboard, teacher workspace, adaptive quiz, classroom posts |
| [`01-frontend-backend-fixes.md`](./01-frontend-backend-fixes.md) | API/UI contracts, cache freshness, and fixing stale SPA pages | `src/App.jsx`, client fetch helpers, Express `Cache-Control`, resume/refetch |

## Reading order

1. `01-frontend-backend-fixes.md` — keep the SPA aligned with the API and stop stale pages
2. `02-features.md` — student, teacher, and staff features
3. `03-security.md` — HackerEarth-style integrity for timed question assignments

## Shared non-goals

- Not a replacement for campus LMS proctoring vendors or formal graded certification.
- No webcam or biometric identity verification in the first integrity release unless campus policy and consent review explicitly approve it.
- Adaptive learning check-ins remain low-pressure by default; secure mode is opt-in per teacher assignment or campus policy.

## Status

Draft for implementation planning. Acceptance criteria in each file are the definition of done for that workstream.

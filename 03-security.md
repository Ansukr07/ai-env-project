# Security and exam integrity for graded assessments

**Status:** Proposed specification, 2026-12-08. This document describes the controls required before EcoGyaan can carry BTech course marks. It does not claim that the current prototype implements them. Institutional exam rules, privacy policy, accessibility accommodations, and campus network details require approval before deployment.

**Implementation progress:** A separate `/api/graded-exams` API now supports teacher publication with a supplied student roster, campus-network admission, server deadlines, sequential answer writes, incident capture and review, and mark release after the window closes and all incident signals are cleared. Browser writes check the configured origin. Student attempt and teacher review screens are present. The mode requires MongoDB and a configured campus egress allowlist. It is not a deployable exam system: verified course enrollment and teacher provisioning, accommodations, independent misconduct and appeal workflow, validated exam content, and operational verification remain outstanding. The teacher UI intentionally does not offer publication until a trusted roster source exists; the publication API must also be restricted to approved course membership before official use.

## 1. Scope and trust model

EcoGyaan currently offers adaptive environmental-awareness practice and timed teacher assignments. Introduce a separate **graded exam mode** with its own permissions, question bank, attempt lifecycle, scoring, retention, and review process. Practice remains available under its existing learning rules; practice scores must never be silently treated as course marks.

Protect: student identity, unpublished questions and answer keys, live responses, grades, proctor evidence, teacher actions, and audit history. Assume a student can inspect and change browser code, use another device, switch networks, share answers, use AI tools, or lose connectivity. The browser reports signals; the server decides eligibility, timing, accepted answers, and marks. A web page alone cannot prove that a student did not consult another screen or device.

## 2. Exam policy set before publication

For every exam, a teacher creates an immutable published policy: course and roster; exam type and marks; start/end window; duration; attempts allowed; question pool and versions; randomization; navigation and answer-change rules; permitted materials/tools; AI policy; feedback release; tab-switch thresholds; connectivity grace period; network requirement; accommodations; proctor mode; and incident review owner. Show the applicable rules to students before entry and record their acknowledgement. Version the policy; later edits affect only future attempts unless an authorized administrator records an explicit exception.

Default graded mode: one active attempt per enrolled student, one active device session, server-enforced timer, no answer or explanation release before exam close, no AI assistance unless explicitly permitted, and human review before any misconduct penalty. Teachers may use a less restrictive open-book mode when appropriate, clearly labeled on the exam.

## 3. Identity, roles, and admission

- Use college SSO or institution-verified accounts and a roster import. Disable self-selected teacher registration for production. Require an individually assigned teacher, proctor, exam-admin, reviewer, and student role; enforce course scope on every API operation.
- Require recent reauthentication before a graded attempt. For in-person exams, a proctor checks college ID against the roster at entry. Remote identity checks need an approved campus policy; do not assume a selfie or webcam alone proves identity.
- Bind an attempt to the authenticated user and a server-issued, short-lived exam session. A second login or device cannot start or advance the same attempt without a logged proctor reset. Show the active session and provide a controlled recovery path.
- Admit only enrolled students during the authorized window, with accommodation overrides recorded against the student and exam. Deny direct API access even if the UI hides a button.
- Rate-limit login and exam endpoints, protect against account enumeration, use secure HTTP-only cookies with `Secure` and appropriate `SameSite`, CSRF protection, session rotation, and revocation on sign-out or account suspension.

## 4. College Wi-Fi and network restriction

For exams marked **campus network required**, the API checks the request's public source IP against an institution-maintained allowlist of college egress IP/CIDR ranges, or accepts an authenticated campus VPN or network-gateway assertion approved by IT. IT must supply and maintain those ranges and verify that the exam service sees the true client path. Trust forwarded IP headers only from configured reverse proxies; never accept a client-supplied IP, SSID, JavaScript Wi-Fi name, or geolocation as proof. Network admission is checked at start and on every answer/save/heartbeat request, not just page load.

This proves traffic reached the service through an approved route, **not** that the student's device is physically on campus or that no other connection or device is in use. Shared NAT, VPN, proxies, mobile hotspots, IPv6, captive portals, and changing egress IPs must be tested. Prefer a managed campus gateway or supervised lab for high-stakes exams. If Wi-Fi drops, preserve locally entered unsent text only as a draft, mark it unsaved, retry within the configured grace period, and let a proctor authorize resume after network restoration. The server must never accept a backdated answer or extend time automatically based on a client clock.

## 5. Proctored exam controls

### Browser signals

During an active graded attempt, request full screen where browser support permits, and listen for `visibilitychange`, window blur/focus, full-screen exit, page unload, copy/paste, and repeated reconnects. Record timestamped signals with attempt ID and server receipt time; show a visible warning and incident count. A tab switch or focus loss is a **signal**, not proof of cheating: notifications, accessibility tools, OS dialogs, and network issues can cause it. Do not silently deduct marks or auto-fail on one event. Configure thresholds for warning, proctor alert, and optional temporary pause; only a human reviewer can impose an integrity consequence.

Browser events cannot reliably detect split screens, a second monitor, a second device, or all AI use. Blocking keyboard shortcuts or clipboard can harm accessibility and is bypassable; use it only under a reviewed exam policy and provide accommodations. Do not promise a “HackerRank-like” lock-down from ordinary web code. For stronger controls, use a campus-managed kiosk/secure exam browser and supervised seating, after compatibility and accessibility testing.

### Human and optional media proctoring

For invigilated campus exams, provide a proctor dashboard with roster, admission state, heartbeat, warnings, incident timeline, and controlled pause/resume or extra-time actions. Record the proctor identity and reason for every override. If webcam, microphone, screen recording, or face matching is proposed, make it a separate institution-approved mode with a documented legal basis, accessibility alternative, conspicuous notice, limited retention, restricted access, and human review. No covert recording or automated face-based penalty.

## 6. AI answers and collusion

- State clearly what AI tools are permitted. In closed-book exams, prohibit external AI assistance in the student rules and use supervised lab or managed device controls where feasible. A browser cannot detect every external AI interaction.
- Do not use an “AI detector” score as sole evidence or as an automatic grade penalty. Such scores are unreliable for short or formulaic answers and can disadvantage students. Flag suspicious patterns for review alongside stronger evidence: near-identical unusual responses, shared errors, improbable timing, item exposure, and proctor observations.
- Maintain a reviewed, sufficiently large question bank; randomize order and parameterize equivalent items where validity allows. Keep comparable difficulty and accessibility. Use server-side selection and return only the current question and allowed metadata. Never send answer keys or future items to the browser before release.
- For written or coding work, consider a brief supervised explanation or viva for flagged submissions under a consistent, published process. Preserve the student's original submission and let them respond before a misconduct decision.
- Restrict teacher/staff access to unpublished items, log item views and exports, rotate compromised items, and prevent active graded items from appearing in adaptive practice, feedback, or generated-content prompts.

## 7. Authoritative attempt and scoring lifecycle

Model attempts as `scheduled → admitted → active → submitted | expired | interrupted → scored → released`, with separate `under_review` and `voided` decisions. Store server timestamps, policy version, question-version snapshots, answer revisions, accommodations, and incident references. Use a unique enrollment/exam/attempt constraint and an idempotency key for each answer write. The API verifies current question, allowed navigation, deadline, attempt ownership, and network status; it rejects stale or out-of-order writes. Persist each accepted answer before acknowledging it. Return the server's saved-answer status and remaining time.

Use server time exclusively. Define exact behavior for per-question expiry, whole-exam expiry, skipped answers, late saves, reconnects, submission, and exam-close jobs. Expiry must finalize even if the browser disappears. Autosave and explicit submission must be idempotent. Never trust browser `elapsedMs`, a client score, or a completion flag for marks. Score against immutable approved item versions with a versioned rubric; keep raw responses, scoring inputs, overrides, and a recalculation trail. Release marks only after the configured close/review gate. Separate formative explanations from graded answer disclosure.

## 8. Security engineering

- Enforce authorization and course/roster scoping on every route, including result, export, question, teacher, and proctor endpoints. Add object-level authorization tests for cross-student and cross-course IDs.
- Use TLS end to end; encrypt database volumes/backups and sensitive evidence at rest; keep secrets in a managed secret store. Restrict production DB access and separate development, staging, and production data.
- Validate request bodies and file imports; limit payload size; use parameterized queries; set a restrictive Content Security Policy and security headers. Sanitize rendered teacher content and source links. Review dependency and container vulnerabilities.
- Set `Cache-Control: no-store` on exam content, answers, marks, and proctor views. Prevent logs, analytics, error reports, and browser storage from capturing answer text or session tokens.
- Protect answer keys in a separate privileged data path. Never expose them through public question serializers, page bundles, source maps, debug endpoints, or premature feedback.
- Make audit records append-only or tamper-evident: actor, role, action, target, server time, request ID, outcome, and reason. Limit audit access and alert on mass exports, unusual item access, role changes, repeated failed admission, and scoring overrides.
- Back up and restore test exam data; define incident response for account compromise, leaked questions, network outage, and suspected tampering. A grade correction needs two-person approval or a documented independent review.

## 9. Privacy, fairness, and student rights

Minimize collection: record exam signals needed for integrity, not a continuous history of unrelated browsing. Publish what is monitored, who can see it, the retention period, and the appeal process before the exam. Obtain campus-approved retention and deletion rules, including any statutory academic-record obligations. Restrict access by role; audit evidence views and exports; delete raw proctor media promptly under the approved schedule. Aggregate coordinator reports must keep small-cohort suppression.

Provide reasonable accommodations for screen readers, keyboard navigation, extra time, assistive technology, breaks, and intermittent connectivity. Test full-screen and focus rules with these tools. A student must be able to report a false alert or technical failure during the exam; the proctor can annotate and resolve it. Give students notice of any adverse decision, the evidence considered, an opportunity to respond, and an independent appeal path. Keep technical incidents distinct from academic misconduct.

## 10. Operational playbook

Before exam day: approve policy and item bank; verify roster, accommodations, campus IP/VPN ranges, TLS, capacity, backups, monitoring, proctor staffing, and fallback; run a student practice check on the same network and devices. Freeze the item and policy versions before admission. For the exam: monitor errors, heartbeat and save acknowledgements; post a visible incident banner if service degrades; let proctors grant logged recovery actions. Afterward: reconcile admitted and submitted attempts, review incidents, verify score reproducibility, approve release, and retain an exportable audit packet for appeals.

For a campus outage, use a predefined policy: pause server-side for the affected cohort or reschedule with a fresh equivalent form. Do not rely on a student's local clock or browser storage to reconstruct marks. Document who declared the outage, the affected attempts, and the remedy.

## 11. Implementation priorities and acceptance checks

**P0, required before marks:** institutional identity and roster; server role and object authorization; separate graded mode; immutable exam policy and item snapshots; server timer, autosave, idempotent finalization, scoring, and release; campus network gateway/allowlist verification; audit and proctor incident workflow; accommodations; privacy/appeal rules; staging outage and load tests.

**P1, enhanced proctoring:** focus/full-screen event collection with false-positive review; managed kiosk integration if the college supplies devices; optional approved media proctoring; collusion review tooling; richer proctor dashboard.

Acceptance checks include: an off-network request cannot start or save in a restricted exam; spoofed forwarding headers do not bypass the network gate; a non-enrolled student or unrelated teacher cannot access attempts or marks; two devices cannot advance one attempt; timer and expiry hold after refresh or clock tampering; duplicate answer requests produce one saved revision; answer keys never appear before release; tab-switch signals create reviewable incidents without automatic penalties; network loss and accessibility accommodations follow the published policy; score recalculation matches the released mark; an appeal can retrieve the exact policy, item versions, answers, incidents, and overrides.

## 12. Decisions the college must supply

1. Whether graded exams are campus-only, remote-proctored, or both; exact network topology, approved egress IPs, IPv6/VPN behavior, and IT owner.
2. Official identity provider, course roster source, invigilator assignment, and gradebook/LMS integration.
3. Exam rules: permitted resources and AI, tab-switch thresholds, grace period, retakes, feedback release, misconduct review, and appeal authority.
4. Accessibility accommodations, privacy notice, evidence retention, regional legal requirements, and whether any recording is authorized.
5. Validated question bank, marking rubric, moderation process, contingency form, and operational owner for exam-day support.

Until these are approved and the P0 checks pass, label the current timed assignments **practice or formative work only**, not secure proctored exams carrying official marks.

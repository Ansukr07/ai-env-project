# Automated person presence checks for graded exams

## Scope

Add a **local, on-device person presence check** to proctored exam screens: graded exams (`src/StudentGradedExams.jsx`) and teacher assignments in `secure` or `secure_strict` mode (`src/StudentQuestionAssignment.jsx`), including the demo exam. This feature answers only whether a face is visible in the camera frame often enough to prompt the student to correct camera position. It must not identify the student, infer attention or intent, recognize emotions, or decide whether cheating occurred. The voluntary 35-item learning assessment remains outside this flow.

Both proctored exam paths now perform a local face-presence check during an active attempt. They show a status beside the camera preview and send no presence events or media to the server. Before-start detection, accessibility alternatives, and validation across real student devices remain rollout work.

## Proposed behavior

1. Before a graded exam starts, ask for camera and microphone permission and show the existing preview. Display a short notice that on-device software checks whether a face is in view. Explain what status is sent to the server, if any.
2. Run a face detector in the browser on low-resolution frames from the preview. Do not upload frames, audio, face landmarks, embeddings, or biometric templates. Do not compare faces with an enrollment photo.
3. Report three local states: `present` (one face consistently detected), `not-visible` (no face consistently detected), and `uncertain` (multiple faces, poor lighting, occlusion, or detector failure). A single missed frame must not trigger a warning.
4. Show an actionable prompt such as “Move into the camera view” or “Improve the lighting.” Keep the exam timer visible. Let the student retry device access after a disconnect.
5. Keep camera and microphone status separate. Face detection uses video only; a live microphone track does not prove speech, identity, or presence.
6. Stop processing and release media tracks when the attempt ends, the student leaves the exam, or the component unmounts.

## Implementation steps

1. **Detector module:** Add a browser-only module under `src/` that loads a reviewed, version-pinned, locally hosted face-detection model. Verify its license, model source, browser support, and performance before choosing a package. Do not load model code or weights from a third-party CDN during an exam.
2. **Sampling loop:** Start only after `getUserMedia` succeeds. Sample a scaled frame periodically (for example, every 1–2 seconds) using a video element and canvas. Avoid processing every animation frame. Pause work when the page is hidden, and dispose of model and canvas resources on cleanup.
3. **State machine:** Require several consecutive usable samples before changing state. Treat low confidence, zero video dimensions, a stalled stream, and detector errors as `uncertain`. Use a short grace period before displaying `not-visible`. Restore `present` only after sustained detection. Make these timing values configurable and test them with a fake detector and fake clock.
4. **Student UI:** Put the presence status beside the camera preview in `StudentGradedExams.jsx`. Use text and an accessible live region, not color alone. Explain that a presence warning can be caused by lighting or camera placement.
5. **Exam integration:** If the product needs server-side review, add a narrowly defined `presence-status` event to `server/src/routes/gradedExams.js` and `GradedAttempt`, with a timestamp and state only. Validate allowed states, rate-limit reports, and cap retained events. Do not add it to `warningKinds` or the three-warning auto-submit path. Display it separately in `TeacherGradedExams.jsx` as an unverified camera signal.
6. **Privacy and retention:** Keep raw media in browser memory and never put it in logs or analytics. Document who can see status events, how long they remain, and how students can dispute an incorrect signal. If no review process is needed, keep all presence results local and omit the server event entirely.
7. **Rollout:** Gate the check to graded exams with a clear policy and an accessibility alternative for students who cannot use a camera. Test with students using varied lighting, skin tones, camera quality, glasses, head coverings, and assistive technology before making it a start requirement.

The initial implementation uses `@mediapipe/tasks-vision` 1.3.0 (Apache-2.0) and a locally hosted BlazeFace short-range model (Apache-2.0). Model SHA-256: `B4578F35940BF5A1A655214A1CCE5CAB13EBA73C1297CD78E1A04C2380B0152F`. The model and runtime assets are under `public/face-presence/`. The status is local only and is never added to `warningKinds`.

## Acceptance checks

- One face steadily in view becomes `present`; a brief missed frame does not change the state.
- No face for the configured grace period becomes `not-visible`; returning to view clears the prompt.
- Multiple faces, dark frames, model failure, and stalled video become `uncertain`, never a misconduct conclusion.
- Device permission denial has a clear retry path; an active exam remains recoverable after reconnecting.
- No image, audio, face geometry, or identity data appears in network requests, storage, logs, or teacher review.
- Presence states do not alter answers, scores, the existing incident warning count, or automatic submission.
- The ordinary baseline, practice, and post-check quiz flow is unaffected.

## Limits

Face detection cannot establish identity, attention, or academic integrity. Camera angle, lighting, occlusion, device quality, and model bias create false signals. Human review and a documented accommodation path are required before any consequence is considered.

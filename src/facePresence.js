export const PRESENCE_SAMPLE_MS = 1500;
export const PRESENCE_MISSING_MS = 6000;

// Only consecutive, usable samples can establish a state. Ambiguous frames
// never become an accusation or a server-side exam incident.
export function createPresenceTracker({ missingMs = PRESENCE_MISSING_MS, presentSamples = 2 } = {}) {
  let state = "uncertain";
  let firstMissingAt = null;
  let consecutivePresent = 0;
  return {
    sample(result, now) {
      if (result === "one-face") {
        firstMissingAt = null;
        consecutivePresent += 1;
        if (consecutivePresent >= presentSamples) state = "present";
      } else if (result === "no-face") {
        consecutivePresent = 0;
        firstMissingAt ??= now;
        if (now - firstMissingAt >= missingMs) state = "not-visible";
      } else {
        consecutivePresent = 0;
        firstMissingAt = null;
        state = "uncertain";
      }
      return state;
    },
  };
}

export async function createLocalFaceDetector() {
  const { FaceDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const assetBase = `${import.meta.env.BASE_URL}face-presence/`;
  const files = await FilesetResolver.forVisionTasks(assetBase);
  return FaceDetector.createFromOptions(files, {
    baseOptions: { modelAssetPath: `${assetBase}blaze_face_short_range.tflite` },
    runningMode: "VIDEO",
    minDetectionConfidence: 0.6,
  });
}

import { useEffect, useState } from "react";
import { createLocalFaceDetector, createPresenceTracker, PRESENCE_SAMPLE_MS } from "./facePresence.js";

const message = {
  present: "One face is in view.",
  "not-visible": "No face is in view. Move into the camera view and check the lighting.",
  uncertain: "Presence is unclear. Check the camera angle and lighting.",
};

export default function FacePresenceStatus({ videoRef, active }) {
  const [state, setState] = useState("uncertain");
  const [detail, setDetail] = useState("Checking camera view…");

  useEffect(() => {
    if (!active) { setState("uncertain"); return undefined; }
    let cancelled = false;
    let timer;
    let detector;
    const tracker = createPresenceTracker();
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    let previousVideoTime = -1;
    let stalledSamples = 0;

    async function initialize() {
      try {
        detector = await createLocalFaceDetector();
        if (cancelled) { detector.close(); return; }
        setDetail("");
        timer = window.setInterval(sample, PRESENCE_SAMPLE_MS);
        sample();
      } catch {
        if (!cancelled) setDetail("Presence check is unavailable on this browser. Your exam is not penalized.");
      }
    }
    function sample() {
      const video = videoRef.current;
      if (document.visibilityState === "hidden") return;
      if (!video || !context || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        setState(tracker.sample("uncertain", performance.now()));
        return;
      }
      if (video.currentTime === previousVideoTime) stalledSamples += 1;
      else stalledSamples = 0;
      previousVideoTime = video.currentTime;
      if (stalledSamples >= 2) { setState(tracker.sample("uncertain", performance.now())); return; }
      try {
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let brightness = 0;
        for (let i = 0; i < pixels.length; i += 64) brightness += (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
        brightness /= pixels.length / 64;
        if (brightness < 18) { setState(tracker.sample("uncertain", performance.now())); return; }
        const count = detector.detectForVideo(canvas, performance.now()).detections.length;
        setState(tracker.sample(count === 1 ? "one-face" : count === 0 ? "no-face" : "uncertain", performance.now()));
      } catch {
        setState(tracker.sample("uncertain", performance.now()));
        setDetail("Presence check is unavailable. Your exam is not penalized.");
        window.clearInterval(timer);
      }
    }
    void initialize();
    return () => { cancelled = true; window.clearInterval(timer); detector?.close(); };
  }, [active, videoRef]);

  return <p className={`graded-exam-presence is-${state}`} role="status" aria-live="polite">Presence check: {detail || message[state]} <span>This is a camera signal, not an integrity decision.</span></p>;
}

import { useEffect, useRef, useState } from "react";
import { createLocalFaceDetector, createPresenceTracker, PRESENCE_SAMPLE_MS } from "./facePresence.js";

const message = {
  present: "One face is in view.",
  "not-visible": "Camera covered or no face in view. Uncover the lens and look at the camera.",
  uncertain: "Presence is unclear. Check the camera angle and lighting.",
};

export default function FacePresenceStatus({ videoRef, active, onChange }) {
  const [state, setState] = useState("uncertain");
  const [detail, setDetail] = useState("Checking camera view…");
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!active) {
      setState("uncertain");
      onChangeRef.current?.({ state: "uncertain", detectorReady: false });
      return undefined;
    }
    let cancelled = false;
    let timer;
    let detector;
    let detectorReady = false;
    const tracker = createPresenceTracker();
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 240;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    let previousVideoTime = -1;
    let stalledSamples = 0;

    function publish(result) {
      const next = tracker.sample(result, performance.now());
      setState(next);
      onChangeRef.current?.({ state: next, detectorReady });
    }

    async function initialize() {
      try {
        detector = await createLocalFaceDetector();
        if (cancelled) { detector.close(); return; }
        detectorReady = true;
        setDetail("");
      } catch {
        if (!cancelled) setDetail("Face detection is unavailable in this browser. A covered lens is still checked from the picture.");
      }
      if (cancelled) return;
      timer = window.setInterval(sample, PRESENCE_SAMPLE_MS);
      sample();
    }
    function sample() {
      const video = videoRef.current;
      if (document.visibilityState === "hidden") return;
      if (!video || !context || video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
        publish("uncertain");
        return;
      }
      if (video.currentTime === previousVideoTime) stalledSamples += 1;
      else stalledSamples = 0;
      previousVideoTime = video.currentTime;
      try {
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let brightness = 0;
        let samples = 0;
        for (let i = 0; i < pixels.length; i += 64) {
          brightness += (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
          samples += 1;
        }
        brightness = samples ? brightness / samples : 0;
        if (stalledSamples >= 2) {
          publish("uncertain");
          return;
        }
        if (brightness < 28) {
          publish("dark");
          return;
        }
        if (!detector) {
          publish("uncertain");
          return;
        }
        const count = detector.detectForVideo(canvas, performance.now()).detections.length;
        publish(count === 1 ? "one-face" : count === 0 ? "no-face" : "uncertain");
      } catch {
        publish("uncertain");
        setDetail("Presence check is unavailable. A covered lens is still checked when the picture goes dark.");
      }
    }
    void initialize();
    return () => { cancelled = true; window.clearInterval(timer); detector?.close(); };
  }, [active, videoRef]);

  return <p className={`graded-exam-presence is-${state}`} role="status" aria-live="polite">Presence check: {detail || message[state]}</p>;
}

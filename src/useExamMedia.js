import { useCallback, useEffect, useRef, useState } from "react";

export function useExamMedia() {
  const streamRef = useRef(null);
  const videoRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  const attachVideo = useCallback((node) => {
    videoRef.current = node;
    if (node) node.srcObject = streamRef.current;
  }, []);
  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setReady(false);
  }, []);
  const enable = useCallback(async () => {
    setError("");
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera and microphone access requires HTTPS or localhost.");
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      stop();
      streamRef.current = stream;
      stream.getTracks().forEach((track) => {
        track.onended = () => {
          stop();
          setError("A camera or microphone disconnected. Reconnect both devices.");
        };
      });
      if (videoRef.current) videoRef.current.srcObject = stream;
      setReady(true);
      return true;
    } catch {
      setError("Allow camera and microphone access in your browser, then try again.");
      return false;
    }
  }, [stop]);
  useEffect(() => () => { streamRef.current?.getTracks().forEach((track) => track.stop()); }, []);

  const live = ready && streamRef.current?.getVideoTracks().some((track) => track.readyState === "live")
    && streamRef.current?.getAudioTracks().some((track) => track.readyState === "live");
  return { videoRef, attachVideo, enable, stop, ready: Boolean(live), error };
}

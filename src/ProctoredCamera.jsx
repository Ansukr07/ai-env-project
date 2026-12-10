import FacePresenceStatus from "./FacePresenceStatus.jsx";

export default function ProctoredCamera({ media, active = false, onPresence, pip = false }) {
  return <div className={`graded-exam-media${active ? " graded-exam-media-active" : ""}${pip ? " exam-camera-pip" : ""}`}>
    <strong>{media.ready ? "Camera on · Microphone on" : "Camera and microphone"}</strong>
    {!active && <p>Turn both devices on before starting. Keep your face in view. Covering the camera raises an exam alert and is recorded. The check stays on this device: it does not identify you, record media, or upload audio or video.</p>}
    <button type="button" onClick={media.enable}>{media.ready ? "Reconnect devices" : "Turn on camera and microphone"}</button>
    {media.error && <p role="alert">{media.error}</p>}
    <video ref={media.attachVideo} autoPlay muted playsInline aria-label="Your camera preview" />
    {media.ready && <FacePresenceStatus videoRef={media.videoRef} active onChange={onPresence} />}
  </div>;
}

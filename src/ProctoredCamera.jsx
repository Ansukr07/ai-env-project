import FacePresenceStatus from "./FacePresenceStatus.jsx";

export default function ProctoredCamera({ media, active = false }) {
  return <div className={`graded-exam-media${active ? " graded-exam-media-active" : ""}`}>
    <strong>Camera and microphone</strong>
    {!active && <p>Turn on both devices before starting. On-device software checks whether a face stays in view. It does not identify you, record media, or upload audio or video. A camera signal does not affect your score or proctoring warnings.</p>}
    <button type="button" onClick={media.enable}>{media.ready ? "Reconnect devices" : "Turn on camera and microphone"}</button>
    {media.ready && <p role="status">Camera on · Microphone on</p>}
    {media.error && <p role="alert">{media.error}</p>}
    <video ref={media.attachVideo} autoPlay muted playsInline aria-label="Your camera preview" />
    {active && <FacePresenceStatus videoRef={media.videoRef} active={media.ready} />}
  </div>;
}

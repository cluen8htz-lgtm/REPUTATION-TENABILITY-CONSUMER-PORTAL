import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Zap, ZapOff } from "lucide-react";
import { detectQuad, FULL_QUAD, type Quad } from "@/lib/scan/core";
import { grayFrame } from "@/lib/scan/image";

/**
 * Live viewfinder: the page outline is found a few times a second and drawn
 * in gold; the shutter captures a full-resolution frame with those corners.
 * Calls onUnavailable when the browser can't open the camera (the caller then
 * falls back to the phone's own camera app).
 */
export function LiveCamera({ count, lastThumb, multiple, onCapture, onDone, onClose, onUnavailable }: {
  count: number;
  lastThumb: string | null;
  multiple: boolean;
  onCapture: (photo: Blob, quad: Quad) => void;
  onDone: () => void;
  onClose: () => void;
  onUnavailable: (reason: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const quadRef = useRef<Quad | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [size, setSize] = useState({ w: 16, h: 9 });
  const [torch, setTorch] = useState<boolean | null>(null);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) { onUnavailable("This browser can't show a live camera."); return; }
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
        if (cancelled) { s.getTracks().forEach((t) => t.stop()); return; }
        stream.current = s;
        const v = video.current!;
        v.srcObject = s;
        await v.play();
        setSize({ w: v.videoWidth, h: v.videoHeight });
        const track = s.getVideoTracks()[0];
        const caps = track.getCapabilities?.() as { torch?: boolean } | undefined;
        if (caps?.torch) setTorch(false);
        // Edge detection loop (~6 per second) on a small grayscale copy of the frame.
        const tick = () => {
          if (cancelled) return;
          if (v.readyState >= 2 && v.videoWidth) {
            const { gray, w, h } = grayFrame(v, v.videoWidth, v.videoHeight, 200);
            const q = detectQuad(gray, w, h);
            quadRef.current = q;
            setQuad(q);
          }
          timer = window.setTimeout(tick, 160);
        };
        tick();
      } catch (error) {
        const name = error instanceof DOMException ? error.name : "";
        onUnavailable(name === "NotAllowedError" ? "Camera permission was declined." : "The camera couldn't be opened.");
      }
    })();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      stream.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function toggleTorch() {
    const track = stream.current?.getVideoTracks()[0];
    if (!track || torch === null) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: !torch } as MediaTrackConstraintSet] });
      setTorch(!torch);
    } catch { setTorch(null); }
  }

  function shoot() {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    const corners = quadRef.current ?? FULL_QUAD;
    setFlash(true); window.setTimeout(() => setFlash(false), 120);
    c.toBlob((b) => { if (b) onCapture(b, corners); }, "image/jpeg", 0.92);
  }

  const pts = quad?.map((p) => `${p.x * size.w},${p.y * size.h}`).join(" ");
  return <div className="live-camera" role="dialog" aria-modal="true" aria-label="Camera">
    <div className="live-top">
      <button type="button" className="icon-btn" onClick={onClose} aria-label="Close camera"><ArrowLeft /></button>
      <span className="live-hint">{quad ? "Page found. Hold steady." : "Fit the page in the frame"}</span>
      {torch !== null
        ? <button type="button" className="icon-btn" onClick={toggleTorch} aria-label={torch ? "Turn flash off" : "Turn flash on"} aria-pressed={torch}>{torch ? <Zap /> : <ZapOff />}</button>
        : <span className="icon-btn placeholder" />}
    </div>
    <div className="live-view">
      <video ref={video} playsInline muted />
      <svg viewBox={`0 0 ${size.w} ${size.h}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <g className="thirds">
          <line x1={size.w / 3} y1={0} x2={size.w / 3} y2={size.h} /><line x1={(2 * size.w) / 3} y1={0} x2={(2 * size.w) / 3} y2={size.h} />
          <line x1={0} y1={size.h / 3} x2={size.w} y2={size.h / 3} /><line x1={0} y1={(2 * size.h) / 3} x2={size.w} y2={(2 * size.h) / 3} />
        </g>
        {pts && <polygon className="edge" points={pts} />}
      </svg>
      {flash && <div className="live-flash" />}
    </div>
    <div className="live-bottom">
      <span className="live-slot" />
      <button type="button" className="shutter" onClick={shoot} aria-label="Take photo"><span /></button>
      <span className="live-slot">
        {multiple && count > 0 && <>
          <span className="live-thumb">{lastThumb && <img src={lastThumb} alt="" />}<span className="count-badge">{count}</span></span>
          <button type="button" className="next-pill" onClick={onDone}>Next</button>
        </>}
      </span>
    </div>
  </div>;
}

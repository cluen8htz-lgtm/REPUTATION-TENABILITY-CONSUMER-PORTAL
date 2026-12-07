import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Play, RotateCcw, Square } from "lucide-react";
import { type Scene, VIDEO_DISCLAIMER } from "@contracts/lawsuit";

/**
 * The client's personal lawsuit breakdown as a vertical (9:16) narrated slide video.
 * - Play: slides drawn on a canvas, each sentence read aloud by the browser's voice and shown as a caption.
 * - Save video: records the canvas (captions on screen) to a file. Browsers do not let a page record their
 *   built-in voice, so the saved file is silent with captions; the narration plays when watched here.
 */
const W = 720, H = 1280, FPS = 30;
const GOLD = "#c0924e", GOLD_LIGHT = "#ddbd85", INK = "#0b0b0b", PAPER = "#f6f3ec";
const WPS = 2.6; // spoken words per second, for timing without a voice

/** Caption-sized chunks: sentences, with long ones split after a colon or comma (about 22 words at most). */
const sentences = (text: string) => (text.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [text]).flatMap((s) => {
  const out: string[] = [];
  let cur = "";
  for (const part of s.split(/(?<=[:,])\s+/)) {
    const next = cur ? `${cur} ${part}` : part;
    if (cur && next.split(/\s+/).length > 22) { out.push(cur); cur = part; } else cur = next;
  }
  if (cur) out.push(cur);
  return out;
});
const secondsFor = (s: string) => Math.max(2.2, s.split(/\s+/).length / WPS);

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width > maxWidth && line) { out.push(line); line = word; } else line = next;
  }
  if (line) out.push(line);
  return out;
}

function draw(ctx: CanvasRenderingContext2D, scenes: Scene[], index: number, caption: string, sceneProgress: number) {
  const scene = scenes[index];
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, "#1a1814"); bg.addColorStop(1, INK);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);

  // Story-style progress segments.
  const gap = 8, segW = (W - 64 - gap * (scenes.length - 1)) / scenes.length;
  scenes.forEach((_, i) => {
    const x = 32 + i * (segW + gap);
    ctx.fillStyle = "rgba(255,255,255,0.18)"; ctx.fillRect(x, 32, segW, 6);
    const f = i < index ? 1 : i === index ? Math.min(1, sceneProgress) : 0;
    ctx.fillStyle = GOLD; ctx.fillRect(x, 32, segW * f, 6);
  });

  ctx.textBaseline = "top";
  ctx.fillStyle = GOLD_LIGHT; ctx.font = "bold 24px Arial, sans-serif";
  ctx.fillText("REPUTATION TENABILITY", 48, 72);
  ctx.fillStyle = "rgba(246,243,236,0.55)"; ctx.font = "22px Arial, sans-serif";
  ctx.fillText(`${index + 1} / ${scenes.length}`, W - 48 - ctx.measureText(`${index + 1} / ${scenes.length}`).width, 72);

  ctx.fillStyle = PAPER; ctx.font = "bold 58px Georgia, serif";
  let y = 150;
  for (const l of wrap(ctx, scene.heading, W - 96)) { ctx.fillText(l, 48, y); y += 68; }
  ctx.fillStyle = GOLD; ctx.fillRect(48, y + 6, 96, 5);
  y += 44;

  ctx.font = "30px Arial, sans-serif";
  for (const item of scene.lines) {
    const rows = wrap(ctx, item, W - 130);
    if (y + rows.length * 40 > H - 380) break;
    ctx.fillStyle = GOLD; ctx.beginPath(); ctx.arc(62, y + 17, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PAPER;
    rows.forEach((r) => { ctx.fillText(r, 86, y); y += 40; });
    y += 18;
  }

  // Caption box.
  if (caption) {
    ctx.font = "bold 30px Arial, sans-serif";
    const rows = wrap(ctx, caption, W - 136).slice(0, 5);
    const boxH = rows.length * 40 + 40, top = H - 150 - boxH;
    ctx.fillStyle = "rgba(0,0,0,0.72)"; ctx.fillRect(40, top, W - 80, boxH);
    ctx.fillStyle = GOLD; ctx.fillRect(40, top, 6, boxH);
    ctx.fillStyle = "#ffffff";
    rows.forEach((r, i) => ctx.fillText(r, 68, top + 20 + i * 40));
  }

  ctx.fillStyle = "rgba(246,243,236,0.6)"; ctx.font = "18px Arial, sans-serif";
  wrap(ctx, VIDEO_DISCLAIMER, W - 96).slice(0, 4).forEach((r, i) => ctx.fillText(r, 48, H - 120 + i * 24));
}

type Mode = "idle" | "playing" | "recording" | "done";

export function BreakdownVideo({ scenes, fileName }: { scenes: Scene[]; fileName: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [mode, setMode] = useState<Mode>("idle");
  const [download, setDownload] = useState<{ url: string; ext: string } | null>(null);
  const [note, setNote] = useState("");
  const run = useRef(0); // bumps to cancel a running playback
  const speech = typeof window !== "undefined" && "speechSynthesis" in window;

  const paint = useCallback((i: number, caption: string, p: number) => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx) draw(ctx, scenes, i, caption, p);
  }, [scenes]);

  useEffect(() => { paint(0, "", 0); }, [paint]);
  useEffect(() => () => { run.current++; if (speech) window.speechSynthesis.cancel(); }, [speech]);
  useEffect(() => () => { if (download) URL.revokeObjectURL(download.url); }, [download]);

  /** Plays every scene; resolves true when it reached the end. `voice` reads each sentence aloud. */
  const playAll = useCallback(async (voice: boolean) => {
    const id = ++run.current;
    const alive = () => run.current === id;
    for (let i = 0; i < scenes.length; i++) {
      const parts = sentences(scenes[i].narration);
      const total = parts.reduce((t, s) => t + secondsFor(s), 0);
      let done = 0;
      for (const s of parts) {
        if (!alive()) return false;
        const len = secondsFor(s);
        const start = performance.now();
        const tick = window.setInterval(() => paint(i, s, (done + Math.min(len, (performance.now() - start) / 1000)) / total), 1000 / FPS);
        paint(i, s, done / total);
        await new Promise<void>((resolve) => {
          const fallback = window.setTimeout(resolve, len * 1000 + (voice ? 4000 : 0));
          if (voice) {
            const u = new SpeechSynthesisUtterance(s);
            u.rate = 1; u.lang = "en-US";
            // A browser with no voice "ends" at once: keep the caption up for its reading time anyway.
            u.onend = u.onerror = () => {
              const left = len * 500 - (performance.now() - start);
              window.clearTimeout(fallback);
              if (left <= 0) resolve(); else window.setTimeout(resolve, len * 1000 - (performance.now() - start));
            };
            window.speechSynthesis.speak(u);
          }
        });
        window.clearInterval(tick);
        done += len;
      }
    }
    if (!alive()) return false;
    paint(scenes.length - 1, "", 1);
    return true;
  }, [scenes, paint]);

  const play = async () => {
    if (speech) window.speechSynthesis.cancel();
    setMode("playing");
    setNote(speech ? "" : "This browser has no built-in voice: the captions show the narration.");
    if (await playAll(speech)) setMode("done");
  };
  const restart = () => { run.current++; if (speech) window.speechSynthesis.cancel(); paint(0, "", 0); setMode("idle"); };

  const save = async () => {
    const el = canvas.current;
    if (!el || typeof MediaRecorder === "undefined" || !el.captureStream) { setNote("This browser cannot save video. Try Chrome, Edge or Safari on a computer."); return; }
    if (speech) window.speechSynthesis.cancel();
    const type = ["video/mp4;codecs=avc1", "video/mp4", "video/webm;codecs=vp9", "video/webm"].find((t) => MediaRecorder.isTypeSupported(t)) ?? "";
    const rec = new MediaRecorder(el.captureStream(FPS), type ? { mimeType: type, videoBitsPerSecond: 1_200_000 } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const stopped = new Promise<void>((r) => { rec.onstop = () => r(); });
    setMode("recording");
    setNote("Recording… keep this tab open until it finishes.");
    rec.start(1000);
    const finished = await playAll(false);
    rec.stop();
    await stopped;
    if (!finished) { setNote(""); return; }
    const blob = new Blob(chunks, { type: rec.mimeType || "video/webm" });
    setDownload({ url: URL.createObjectURL(blob), ext: blob.type.includes("mp4") ? "mp4" : "webm" });
    setNote("Video ready. It has captions and no voice (browsers do not allow recording their built-in voice).");
    setMode("done");
  };

  const busy = mode === "playing" || mode === "recording";
  return <div className="breakdown-video">
    <canvas ref={canvas} width={W} height={H} aria-label="Lawsuit breakdown video" />
    <div className="breakdown-controls">
      {busy ? <button className="outline-button" onClick={restart}><Square />Stop</button>
        : <button className="gold-button" onClick={play}><Play />{mode === "done" ? "Play again" : "Play video"}</button>}
      <button className="outline-button" onClick={restart} disabled={mode === "idle" || busy}><RotateCcw />Start over</button>
      <button className="outline-button" onClick={save} disabled={busy}><Download />{mode === "recording" ? "Recording…" : "Save video"}</button>
      {download && <a className="outline-button" href={download.url} download={`${fileName}.${download.ext}`}><Download />Download file</a>}
    </div>
    {note && <p className="form-message" role="status">{note}</p>}
  </div>;
}

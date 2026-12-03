import { useEffect, useRef, useState } from "react";
import type { Quad } from "@/lib/scan/core";

/** Drag the four corners to fit the page; the result is flattened when saved. */
export function CropEditor({ source, quad, onChange }: { source: Blob; quad: Quad; onChange: (q: Quad) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  const dragging = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    let objectUrl = "";
    // Draw upright (EXIF) so corners match what the user sees.
    createImageBitmap(source, { imageOrientation: "from-image" }).then((bmp) => {
      const scale = Math.min(1, 1400 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas");
      c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
      c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
      c.toBlob((b) => {
        if (!alive || !b) return;
        objectUrl = URL.createObjectURL(b);
        setUrl(objectUrl); setSize({ w: c.width, h: c.height });
      }, "image/jpeg", 0.85);
    });
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [source]);

  function point(e: React.PointerEvent) {
    const r = svg.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)) };
  }

  if (!url || !size) return <div className="crop-editor loading">Loading page…</div>;
  const pts = quad.map((p) => `${p.x * size.w},${p.y * size.h}`).join(" ");
  const names = ["top-left", "top-right", "bottom-right", "bottom-left"];
  return <div className="crop-editor">
    <svg
      ref={svg} viewBox={`0 0 ${size.w} ${size.h}`} role="group" aria-label="Crop corners"
      onPointerMove={(e) => {
        if (dragging.current === null) return;
        const next = [...quad] as Quad;
        next[dragging.current] = point(e);
        onChange(next);
      }}
      onPointerUp={() => { dragging.current = null; }}
      onPointerLeave={() => { dragging.current = null; }}
    >
      <image href={url} width={size.w} height={size.h} />
      <polygon className="edge" points={pts} />
      {quad.map((p, i) => (
        <circle
          key={i} cx={p.x * size.w} cy={p.y * size.h} r={Math.max(size.w, size.h) * 0.022} className="handle"
          tabIndex={0} role="slider" aria-label={`Move ${names[i]} corner`} aria-valuetext={`${Math.round(p.x * 100)}%, ${Math.round(p.y * 100)}%`}
          onPointerDown={(e) => { dragging.current = i; (e.target as Element).setPointerCapture?.(e.pointerId); }}
          onKeyDown={(e) => {
            const step = e.shiftKey ? 0.05 : 0.01;
            const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
            if (!d) return;
            e.preventDefault();
            const next = [...quad] as Quad;
            next[i] = { x: Math.min(1, Math.max(0, p.x + d[0])), y: Math.min(1, Math.max(0, p.y + d[1])) };
            onChange(next);
          }}
        />
      ))}
    </svg>
  </div>;
}

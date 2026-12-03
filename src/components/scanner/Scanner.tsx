import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, ArrowRight, Camera, ChevronLeft, ChevronRight, Copy, Crop, Download, FileCheck2, ImagePlus, Pencil,
  Plus, Printer, RotateCcw, RotateCw, Share2, Trash2, Type, X,
} from "lucide-react";
import { zipSync } from "fflate";
import { autoName, buildDocx, buildXlsx, FULL_QUAD, safeFileName, type OcrPage, type Quad } from "@/lib/scan/core";
import { autoQuad, buildPdf, FILTERS, printPages, renderPage, toBlob, type PageFilter, type ScanPage } from "@/lib/scan/image";
import { LiveCamera } from "./LiveCamera";
import { CropEditor } from "./CropEditor";

type Mode = "single" | "multiple";
type Preset = "quick" | "clean" | "convert";
type Format = "image" | "pdf" | "word" | "excel";

const PRESETS: { value: Preset; label: string; blurb: string; filter: PageFilter }[] = [
  { value: "quick", label: "Quick scan", blurb: "Point and shoot. The page edges are found and the page is flattened.", filter: "original" },
  { value: "clean", label: "Clean text", blurb: "For letters, forms and statements: whiter paper and sharper text.", filter: "magic" },
  { value: "convert", label: "Convert file", blurb: "Pick photos or a PDF you already have and turn them into Image, PDF, Word or Excel.", filter: "original" },
];
const FORMATS: { value: Format; label: string; ext: string; mime: string }[] = [
  { value: "image", label: "Image", ext: "jpg", mime: "image/jpeg" },
  { value: "pdf", label: "PDF", ext: "pdf", mime: "application/pdf" },
  { value: "word", label: "Word", ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  { value: "excel", label: "Excel", ext: "xlsx", mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
];
const MAX_PAGES = 30;

const pageKey = (p: ScanPage, withFilter = true) => `${p.id}|${p.quad.map((c) => `${c.x.toFixed(4)},${c.y.toFixed(4)}`).join(";")}|${p.rotation}${withFilter ? `|${p.filter}` : ""}`;

function Pills<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void; label: string }) {
  return <div className="scan-pills" role="radiogroup" aria-label={label}>
    {options.map((o) => <button key={o.value} type="button" role="radio" aria-checked={o.value === value} className={o.value === value ? "on" : ""} onClick={() => onChange(o.value)}>{o.label}</button>)}
  </div>;
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div className="scan-modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className="scan-modal" role="dialog" aria-modal="true" aria-label={title}>
      <div className="scan-modal-head"><h3>{title}</h3><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X /></button></div>
      {children}
    </div>
  </div>;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/**
 * Document scanner: live camera with edge detection (or the phone's camera /
 * photo import), a viewer with Image | PDF | Word | Excel, per-page crop,
 * rotate and filters, text extraction, print and export. Everything runs in
 * the browser. With `onUse`, a "Use" button hands the finished PDF to the caller.
 */
export function Scanner({ onUse, useLabel = "Use this scan", onError }: {
  onUse?: (file: File, pages: number) => void;
  useLabel?: string;
  onError: (message: string) => void;
}) {
  const [mode, setMode] = useState<Mode>("multiple");
  const [preset, setPreset] = useState<Preset>("quick");
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [title, setTitle] = useState("");
  const [format, setFormat] = useState<Format>("image");
  const [index, setIndex] = useState(0);
  const [view, setView] = useState<"start" | "camera" | "viewer">("start");
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ quad: Quad } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [extracted, setExtracted] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [previews, setPreviews] = useState<Record<string, string>>({});
  const [ocr, setOcr] = useState<Record<string, OcrPage>>({});
  const appendRef = useRef(false);
  /** Index of the first page taken in the current camera session (Next opens there). */
  const captureStart = useRef(0);
  const pagesRef = useRef<ScanPage[]>([]);
  useEffect(() => { pagesRef.current = pages; }, [pages]);
  const cameraInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const previewUrls = useRef<Record<string, string>>({});
  const ocrPending = useRef(new Set<string>());

  const presetInfo = PRESETS.find((p) => p.value === preset)!;
  const current = pages[Math.min(index, pages.length - 1)];

  // Free preview URLs on unmount.
  useEffect(() => () => Object.values(previewUrls.current).forEach((u) => URL.revokeObjectURL(u)), []);

  // Render previews for pages whose edits changed.
  useEffect(() => {
    let alive = true;
    (async () => {
      for (const p of pages) {
        const key = pageKey(p);
        if (previewUrls.current[key]) continue;
        try {
          const url = URL.createObjectURL(await toBlob(await renderPage(p, 1200), "image/jpeg", 0.85));
          if (!alive) { URL.revokeObjectURL(url); return; }
          previewUrls.current[key] = url;
          setPreviews((prev) => ({ ...prev, [key]: url }));
        } catch { /* a broken page shows a placeholder */ }
      }
    })();
    return () => { alive = false; };
  }, [pages]);

  const readText = useCallback(async (p: ScanPage): Promise<OcrPage> => {
    const key = pageKey(p, false);
    if (ocr[key]) return ocr[key];
    const { readPage } = await import("@/lib/scan/ocr");
    // Text is read from the un-filtered page; filters can erase faint text.
    const result = await readPage(await renderPage(p, 2400, "original"));
    setOcr((prev) => ({ ...prev, [key]: result }));
    return result;
  }, [ocr]);

  // Word/Excel preview: read the current page's text in the background.
  useEffect(() => {
    if (!current || (format !== "word" && format !== "excel")) return;
    const key = pageKey(current, false);
    if (ocr[key] || ocrPending.current.has(key)) return;
    ocrPending.current.add(key);
    readText(current)
      .catch(() => onError("Couldn't read the text on this page. Check your connection and try again."))
      .finally(() => ocrPending.current.delete(key));
  }, [current, format, ocr, readText, onError]);

  async function run<T>(label: string, task: () => Promise<T>): Promise<T | undefined> {
    setBusy(label);
    try { return await task(); }
    catch (error) { onError(error instanceof Error ? error.message : "Something went wrong."); return undefined; }
    finally { setBusy(null); }
  }

  function addPages(newPages: ScanPage[], append: boolean) {
    if (!newPages.length) return;
    const base = append ? pagesRef.current : [];
    if (base.length + newPages.length > MAX_PAGES) onError(`A document can have up to ${MAX_PAGES} pages; extra pages were left out.`);
    const next = [...base, ...newPages].slice(0, MAX_PAGES);
    pagesRef.current = next; // rapid camera shots see the latest list before React re-renders
    setPages(next);
    setIndex(append ? Math.min(base.length, next.length - 1) : 0);
    if (!append) { setTitle(autoName()); setFormat("image"); }
  }

  const makePage = (source: Blob, quad: Quad): ScanPage => ({ id: crypto.randomUUID(), source, quad, rotation: 0, filter: presetInfo.filter });

  // ── Capture ──────────────────────────────────────────────────────────────
  function startCapture(append: boolean) {
    appendRef.current = append;
    captureStart.current = append ? pagesRef.current.length : 0;
    if (preset === "convert") { importInput.current?.click(); return; }
    setView("camera");
  }

  function onCameraShot(photo: Blob, quad: Quad) {
    const append = appendRef.current;
    addPages([makePage(photo, quad)], append);
    appendRef.current = true; // later shots in this session add to the same document
    if (mode === "single") setView("viewer");
  }

  async function onFiles(files: FileList | null, fromCamera: boolean) {
    if (!files?.length) return;
    const append = appendRef.current;
    await run("Preparing pages…", async () => {
      const out: ScanPage[] = [];
      for (const file of Array.from(files)) {
        if (file.type === "application/pdf") {
          const { getDocumentProxy } = await import("unpdf");
          const pdf = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
          for (let i = 1; i <= pdf.numPages && out.length < MAX_PAGES; i++) {
            const page = await pdf.getPage(i);
            const vp1 = page.getViewport({ scale: 1 });
            const viewport = page.getViewport({ scale: 2000 / Math.max(vp1.width, vp1.height) });
            const c = document.createElement("canvas");
            c.width = Math.round(viewport.width); c.height = Math.round(viewport.height);
            const ctx = c.getContext("2d")!;
            ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
            await page.render({ canvasContext: ctx, viewport, canvas: c } as unknown as Parameters<typeof page.render>[0]).promise;
            out.push(makePage(await toBlob(c, "image/jpeg", 0.9), FULL_QUAD));
          }
        } else if (file.type.startsWith("image/")) {
          // Photos taken for scanning get their edges found; imported images keep the whole frame.
          out.push(makePage(file, fromCamera || preset !== "convert" ? await autoQuad(file) : FULL_QUAD));
        } else {
          onError(`${file.name} isn't a photo or PDF, so it was skipped.`);
        }
      }
      addPages(out, append);
      if (out.length) setView("viewer");
    });
  }

  // ── Page edits ───────────────────────────────────────────────────────────
  const updatePage = (i: number, change: Partial<ScanPage>) => setPages((prev) => prev.map((p, j) => (j === i ? { ...p, ...change } : p)));
  function movePage(i: number, delta: number) {
    const j = i + delta;
    if (j < 0 || j >= pages.length) return;
    setPages((prev) => { const next = [...prev]; const [p] = next.splice(i, 1); next.splice(j, 0, p); return next; });
    setIndex(j);
  }
  function deletePage(i: number) {
    const next = pages.filter((_, j) => j !== i);
    setPages(next);
    setIndex(Math.max(0, Math.min(i, next.length - 1)));
    if (!next.length) { setView("start"); setEditing(null); }
  }

  // ── Outputs ──────────────────────────────────────────────────────────────
  const baseName = safeFileName(title || autoName());

  async function buildExport(fmt: Format): Promise<File> {
    const info = FORMATS.find((f) => f.value === fmt)!;
    if (fmt === "image") {
      if (pages.length === 1) return new File([await toBlob(await renderPage(pages[0]), "image/jpeg", 0.92)], `${baseName}.jpg`, { type: "image/jpeg" });
      const entries: Record<string, Uint8Array> = {};
      for (const [i, p] of pages.entries()) {
        setBusy(`Preparing images… ${i + 1}/${pages.length}`);
        entries[`${baseName}_p${i + 1}.jpg`] = new Uint8Array(await (await toBlob(await renderPage(p), "image/jpeg", 0.92)).arrayBuffer());
      }
      return new File([zipSync(entries, { level: 0 }) as BlobPart], `${baseName}_images.zip`, { type: "application/zip" });
    }
    if (fmt === "pdf") {
      const bytes = await buildPdf(pages, title, (i) => setBusy(`Building PDF… ${i + 1}/${pages.length}`));
      return new File([bytes as BlobPart], `${baseName}.pdf`, { type: info.mime });
    }
    const results: OcrPage[] = [];
    for (const [i, p] of pages.entries()) {
      setBusy(`Reading text… page ${i + 1} of ${pages.length}`);
      results.push(await readText(p));
    }
    const bytes = fmt === "word"
      ? buildDocx(title, results.map((r) => r.text))
      : buildXlsx(results.map((r, i) => ({ name: `Page ${i + 1}`, rows: r.rows })));
    return new File([bytes as BlobPart], `${baseName}.${info.ext}`, { type: info.mime });
  }

  async function exportAs(fmt: Format, how: "download" | "share") {
    setExportOpen(false);
    const file = await run("Preparing…", () => buildExport(fmt));
    if (!file) return;
    if (how === "share" && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title }); } catch { /* the user closed the share sheet */ }
    } else {
      download(file, file.name);
    }
  }

  async function extract(all: boolean) {
    const targets = all ? pages : current ? [current] : [];
    const texts = await run("Reading text…", async () => {
      const out: string[] = [];
      for (const [i, p] of targets.entries()) { setBusy(`Reading text… page ${i + 1} of ${targets.length}`); out.push((await readText(p)).text); }
      return out;
    });
    if (!texts) return;
    const joined = texts.length === 1 ? texts[0] : texts.map((t, i) => `— Page ${i + 1} —\n${t}`).join("\n\n");
    setExtracted(joined.trim() || "No text was found. Try a sharper, well-lit scan.");
  }

  async function use() {
    if (!onUse) return;
    const file = await run("Building PDF…", async () => {
      const bytes = await buildPdf(pages, title, (i) => setBusy(`Building PDF… ${i + 1}/${pages.length}`));
      const f = new File([bytes as BlobPart], `${baseName}.pdf`, { type: "application/pdf" });
      if (f.size > 15_000_000) throw new Error("The scan is larger than 15 MB. Remove a page or split it into two exhibits.");
      return f;
    });
    if (!file) return;
    onUse(file, pages.length);
    setPages([]); setView("start"); setIndex(0);
  }

  const lastThumb = pages.length ? previews[pageKey(pages[pages.length - 1])] ?? null : null;
  const canShare = useMemo(() => typeof navigator !== "undefined" && typeof navigator.canShare === "function", []);
  const ocrCurrent = current ? ocr[pageKey(current, false)] : undefined;

  return <div className="scanner">
    <input ref={cameraInput} type="file" accept="image/*" capture="environment" multiple={mode === "multiple"} hidden onChange={(e) => { void onFiles(e.target.files, true); e.target.value = ""; }} />
    <input ref={importInput} type="file" accept="image/*,application/pdf" multiple hidden onChange={(e) => { void onFiles(e.target.files, false); e.target.value = ""; }} />

    {view === "start" && <div className="scan-start">
      {pages.length > 0 && <button type="button" className="resume-doc" onClick={() => setView("viewer")}><FileCheck2 />Open {title} ({pages.length} page{pages.length === 1 ? "" : "s"})</button>}
      <Pills label="Pages" options={[{ value: "single", label: "Single page" }, { value: "multiple", label: "Multiple pages" }]} value={mode} onChange={setMode} />
      <div className="shutter-row">
        <button type="button" className="round-btn" onClick={() => { appendRef.current = false; importInput.current?.click(); }} aria-label="Import photos or a PDF"><ImagePlus /></button>
        <button type="button" className="shutter big" onClick={() => startCapture(false)} aria-label={preset === "convert" ? "Choose files to convert" : "Open camera"}>
          <span>{preset === "convert" ? <ImagePlus /> : <Camera />}</span>
        </button>
        <span className="round-btn placeholder" />
      </div>
      <div className="preset-tabs" role="tablist" aria-label="Scan type">
        {PRESETS.map((p) => <button key={p.value} type="button" role="tab" aria-selected={p.value === preset} className={p.value === preset ? "on" : ""} onClick={() => setPreset(p.value)}>{p.label}</button>)}
      </div>
      <p className="scan-blurb">{presetInfo.blurb}</p>
      <p className="scan-tip">Tip: lay the page flat on a darker surface with even light. Everything is processed in your browser until you file or download it.</p>
    </div>}

    {view === "camera" && <LiveCamera
      count={pages.length}
      lastThumb={lastThumb}
      multiple={mode === "multiple"}
      onCapture={onCameraShot}
      onDone={() => { setIndex(Math.min(captureStart.current, pagesRef.current.length - 1)); setView("viewer"); }}
      onClose={() => setView(pages.length ? "viewer" : "start")}
      onUnavailable={() => { setView(pages.length ? "viewer" : "start"); cameraInput.current?.click(); }}
    />}

    {view === "viewer" && current && <div className="scan-viewer">
      <div className="viewer-top">
        <button type="button" className="icon-btn" onClick={() => setView("start")} aria-label="Back"><ArrowLeft /></button>
        {renaming
          ? <input className="title-input" autoFocus defaultValue={title} maxLength={80} aria-label="Document name"
            onBlur={(e) => { setTitle(e.target.value.trim() || title); setRenaming(false); }}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") setRenaming(false); }} />
          : <button type="button" className="doc-title" onClick={() => setRenaming(true)} aria-label={`Rename ${title}`}><span>{title}</span><Pencil /></button>}
        <button type="button" className="icon-btn" onClick={() => exportAs(format, canShare ? "share" : "download")} disabled={!!busy} aria-label={`${canShare ? "Share" : "Download"} as ${format}`}>{canShare ? <Share2 /> : <Download />}</button>
      </div>
      <Pills label="Format" options={FORMATS} value={format} onChange={setFormat} />

      <div className="page-stage" aria-live="polite">
        {(format === "image" || format === "pdf") && (previews[pageKey(current)]
          ? <img src={previews[pageKey(current)]} alt={`Page ${index + 1}`} />
          : <div className="stage-loading">Preparing page…</div>)}
        {format === "word" && <div className="paper">{ocrCurrent ? <pre>{ocrCurrent.text || "No text found on this page."}</pre> : <div className="stage-loading dark">Reading text in your browser… (the first time takes a few seconds)</div>}</div>}
        {format === "excel" && <div className="paper">{ocrCurrent
          ? ocrCurrent.rows.length ? <table className="ocr-table"><tbody>{ocrCurrent.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody></table> : <p>No text found on this page.</p>
          : <div className="stage-loading dark">Finding tables… (the first time takes a few seconds)</div>}</div>}
      </div>

      <div className="pager">
        <button type="button" className="icon-btn" disabled={index === 0} onClick={() => setIndex(index - 1)} aria-label="Previous page"><ChevronLeft /></button>
        <strong>{index + 1}/{pages.length}</strong>
        <button type="button" className="icon-btn" disabled={index >= pages.length - 1} onClick={() => setIndex(index + 1)} aria-label="Next page"><ChevronRight /></button>
      </div>
      <ol className="thumb-strip" aria-label="Pages">
        {pages.map((p, i) => <li key={p.id}><button type="button" className={i === index ? "on" : ""} onClick={() => setIndex(i)} aria-label={`Page ${i + 1}`} aria-current={i === index}>
          {previews[pageKey(p)] ? <img src={previews[pageKey(p)]} alt="" /> : <span />}<em>{i + 1}</em>
        </button></li>)}
        <li><button type="button" className="add-page" onClick={() => startCapture(true)} disabled={pages.length >= MAX_PAGES} aria-label="Add pages"><Plus /></button></li>
      </ol>

      {onUse && <button type="button" className="gold-button wide use-scan" disabled={!!busy} onClick={use}><FileCheck2 />{useLabel} ({pages.length} page{pages.length === 1 ? "" : "s"})</button>}

      <div className="action-bar">
        <button type="button" disabled={!!busy} onClick={() => setEditing({ quad: current.quad })}><Pencil /><span>Edit</span></button>
        <button type="button" disabled={!!busy} onClick={() => run("Preparing to print…", () => printPages(pages, title))}><Printer /><span>Print</span></button>
        <button type="button" disabled={!!busy} onClick={() => extract(false)}><Type /><span>Extract text</span></button>
        <button type="button" disabled={!!busy} onClick={() => setExportOpen(true)}><Download /><span>Export</span></button>
      </div>
    </div>}

    {busy && <div className="scan-busy" role="status"><span className="spinner" />{busy}</div>}

    {editing && current && <Modal title={`Edit page ${index + 1} of ${pages.length}`} onClose={() => setEditing(null)}>
      <p className="modal-note"><Crop className="inline-icon" />Drag the gold corners to the edges of the page.</p>
      <CropEditor source={current.source} quad={editing.quad} onChange={(q) => setEditing({ quad: q })} />
      <div className="modal-row">
        <button type="button" className="outline-button" onClick={async () => { const q = await autoQuad(current.source); setEditing({ quad: q }); }}>Auto-detect edges</button>
        <button type="button" className="outline-button" onClick={() => setEditing({ quad: FULL_QUAD })}>Whole photo</button>
      </div>
      <h4>Filter</h4>
      <Pills label="Filter" options={FILTERS} value={current.filter} onChange={(f) => updatePage(index, { filter: f })} />
      {pages.length > 1 && <button type="button" className="text-switch" onClick={() => setPages((prev) => prev.map((p) => ({ ...p, filter: current.filter })))}>Use {FILTERS.find((f) => f.value === current.filter)!.label} on all pages</button>}
      <div className="modal-row">
        <button type="button" className="outline-button" onClick={() => updatePage(index, { rotation: (current.rotation + 270) % 360 })}><RotateCcw />Rotate left</button>
        <button type="button" className="outline-button" onClick={() => updatePage(index, { rotation: (current.rotation + 90) % 360 })}><RotateCw />Rotate right</button>
      </div>
      {pages.length > 1 && <div className="modal-row">
        <button type="button" className="outline-button" disabled={index === 0} onClick={() => movePage(index, -1)}><ArrowLeft />Move earlier</button>
        <button type="button" className="outline-button" disabled={index === pages.length - 1} onClick={() => movePage(index, 1)}><ArrowRight />Move later</button>
      </div>}
      <div className="modal-row spread">
        <button type="button" className="danger-link" onClick={() => deletePage(index)}><Trash2 />Delete page</button>
        <button type="button" className="gold-button" onClick={() => { updatePage(index, { quad: editing.quad }); setEditing(null); }}>Done</button>
      </div>
    </Modal>}

    {exportOpen && <Modal title="Export" onClose={() => setExportOpen(false)}>
      <Pills label="Format" options={FORMATS} value={format} onChange={setFormat} />
      <p className="modal-note">{{
        image: pages.length === 1 ? "A JPG of the page, with your crop and filter." : `A .zip with ${pages.length} JPGs, one per page.`,
        pdf: `One PDF with all ${pages.length} page(s).`,
        word: "A Word file with the text read from each page (layout and images are not kept).",
        excel: "An Excel file, one sheet per page. Columns are detected from gaps in the text; amounts become numbers.",
      }[format]}</p>
      <div className="modal-row">
        <button type="button" className="gold-button" onClick={() => exportAs(format, "download")}><Download />Download</button>
        {canShare && <button type="button" className="outline-button" onClick={() => exportAs(format, "share")}><Share2 />Share</button>}
      </div>
    </Modal>}

    {extracted !== null && <Modal title="Extracted text" onClose={() => setExtracted(null)}>
      <textarea className="extracted" readOnly value={extracted} aria-label="Extracted text" />
      <div className="modal-row">
        {pages.length > 1 && <button type="button" className="outline-button" onClick={() => { setExtracted(null); void extract(true); }}>All {pages.length} pages</button>}
        <button type="button" className="gold-button" onClick={async () => { try { await navigator.clipboard.writeText(extracted); setExtracted(null); } catch { onError("Copy was blocked; select the text and copy it instead."); } }}><Copy />Copy</button>
      </div>
    </Modal>}
  </div>;
}

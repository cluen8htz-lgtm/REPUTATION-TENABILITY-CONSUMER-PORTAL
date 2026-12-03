# Document scanner — feature checklist

Built from the "Scanner App" specification, with Reputation Tenability's own
branding (no third-party product names or look). Two implementations:

- **Website**: `/portal/scanner` (any document) and the Billing error page
  ("Use for this exhibit"). Code: `src/components/scanner/`, `src/lib/scan/`.
- **Android app**: the Scan tab of RT Scanner (`reputation-tenability-scanner` repo).

| Spec item | Website | Android app |
|---|---|---|
| Single page / Multiple pages toggle | ✅ | ✅ (sets the scanner's page limit) |
| Preset tabs (spec: Exam Paper / Quick Scan / Convert Format) | ✅ Quick scan / Clean text / Convert file | ✅ same |
| Live preview with page-edge outline | ✅ own detector, gold outline, ~6/s | ✅ Google ML Kit document scanner |
| Rule-of-thirds grid | ✅ | Provided by Google's scanner UI |
| Flash control | ✅ when the browser exposes the torch | ✅ in Google's scanner UI |
| Shutter, import from photos/files | ✅ (photos and PDFs) | ✅ (photos and PDFs) |
| Multi-page count badge + Next | ✅ | ✅ in Google's scanner UI |
| Perspective flatten / auto-crop | ✅ | ✅ |
| Viewer: auto-named title (`RT-Scan_YYYYMMDD_HHMMSS`), rename | ✅ | ✅ |
| Format switcher Image / PDF / Word / Excel with live preview | ✅ | ✅ |
| Page counter `< N/M >` | ✅ | ✅ (also swipe) |
| Edit: crop, rotate, filters, reorder, delete, add pages | ✅ (crop with draggable corners) | ✅ (crop happens inside Google's scanner before Done) |
| Filters: Original / Grayscale / B&W (shadow-tolerant) / Magic color | ✅ | ✅ |
| Print | ✅ browser print dialog | ✅ Android print dialog |
| Extract text (OCR), copy | ✅ on-device (tesseract.js, served from our domain) | ✅ on-device (ML Kit) |
| Export JPG / PDF / Word (.docx) / Excel (.xlsx) | ✅ download or share | ✅ share or save to phone |
| Excel table detection, amounts as numbers | ✅ basic (column gaps) | ✅ basic (column gaps) |
| File to the portal as an exhibit | ✅ Billing error page | ✅ "File to portal" |

## Not built (out of scope or needs a decision)

- **iOS app**: the Android app is native Kotlin; there is no iOS build.
- **Cloud-drive upload** (Google Drive/Dropbox): use Share; no account linking.
- **Searchable PDF text layer** and **handwriting-tuned OCR**: not implemented.
- **Word export keeps text only**: layout and images aren't reproduced.

## Testing

- Unit tests: `tests/unit/scan-core.test.ts` (naming, homography, edge
  detection, B&W, table rows, amounts, .docx/.xlsx structure); app JVM tests in
  `app/src/test/.../DocCoreTest.kt` (run in CI).
- Browser end-to-end (Chromium, phone viewport, fake camera with a tilted
  statement photo): edge outline, badge 1→2, Next → 1/2, OCR text and Excel
  columns, B&W, crop editor, PDF/Word/Excel/Image downloads, print frame,
  import, Billing error "Use for this exhibit". Not automated in CI.
- **Not tested on a real phone yet.**

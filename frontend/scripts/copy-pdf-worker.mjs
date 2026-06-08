// Copies the pdf.js worker into public/ so the in-app PDF viewer (PdfCanvas)
// can load it from /pdf.worker.min.mjs. Kept in sync with the installed
// pdfjs-dist version via the predev / prebuild / postinstall hooks.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..", "node_modules", "pdfjs-dist", "build", "pdf.worker.min.mjs");
const destDir = join(here, "..", "public");

try {
  mkdirSync(destDir, { recursive: true });
  copyFileSync(src, join(destDir, "pdf.worker.min.mjs"));
  console.log("[copy-pdf-worker] public/pdf.worker.min.mjs updated");
} catch (e) {
  console.warn("[copy-pdf-worker] skipped:", e.message);
}

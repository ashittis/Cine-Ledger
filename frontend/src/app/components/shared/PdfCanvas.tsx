"use client";

import { useEffect, useRef, useState } from "react";

/** Renders every page of a PDF (given as a Blob) to <canvas> using pdf.js.
 * This draws the PDF ourselves rather than relying on the browser's native
 * PDF plugin / <iframe>, so it always previews inside our UI regardless of
 * the browser's "download PDFs instead of opening" setting. */
export function PdfCanvas({ blob }: { blob: Blob }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: { promise: Promise<unknown>; destroy?: () => void } | null = null;

    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        // Worker copied into /public at build time (see scripts/copy-pdf-worker).
        pdfjs.GlobalWorkerOptions.workerSrc = "/pdf.worker.min.mjs";

        const data = new Uint8Array(await blob.arrayBuffer());
        if (cancelled) return;

        loadingTask = pdfjs.getDocument({ data });
        const pdf = await (loadingTask.promise as Promise<any>);
        if (cancelled) return;

        const container = containerRef.current;
        if (!container) return;
        container.innerHTML = "";

        for (let n = 1; n <= pdf.numPages; n++) {
          const page = await pdf.getPage(n);
          if (cancelled) return;
          const viewport = page.getViewport({ scale: 1.5 });
          const canvas = document.createElement("canvas");
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.className = "mx-auto mb-3 max-w-full h-auto shadow rounded bg-white";
          const ctx = canvas.getContext("2d");
          if (!ctx) continue;
          container.appendChild(canvas);
          await page.render({ canvasContext: ctx, viewport }).promise;
          if (cancelled) return;
        }
      } catch {
        if (!cancelled) setError(true);
      }
    })();

    return () => {
      cancelled = true;
      try { loadingTask?.destroy?.(); } catch { /* ignore */ }
    };
  }, [blob]);

  if (error) {
    return (
      <div className="text-center text-gray-400 text-sm">Could not render PDF — use Download instead.</div>
    );
  }
  return <div ref={containerRef} className="w-full" />;
}

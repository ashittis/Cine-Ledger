"use client";

import { useEffect, useRef, useState } from "react";
import { FileText, Download, Loader2 } from "lucide-react";
import { getDocumentUrl } from "@/app/lib/api";
import { Button } from "@/app/components/ui/button";
import { PdfCanvas } from "@/app/components/shared/PdfCanvas";

interface DocMeta {
  url: string;
  mime_type: string;
  file_name: string;
}

/** Renders a single uploaded document inline. Images and PDFs preview in
 * place; anything else (Word, unknown types) shows a download card. A
 * Download button is always available. The parent supplies the sized
 * container — this fills it.
 *
 * The file bytes are fetched and rendered from a blob: URL rather than pointing
 * an <img>/<iframe> straight at the server URL. A blob URL carries no
 * Content-Disposition and isn't affected by proxy/browser "download PDFs"
 * behaviour, so PDFs reliably preview inline instead of triggering a download. */
export function DocumentViewer({ docId }: { docId: string }) {
  const [meta, setMeta] = useState<DocMeta | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // Hold the fetched blob so Download can reuse it without a second request.
  const blobRef = useRef<Blob | null>(null);

  useEffect(() => {
    let cancelled = false;
    let objUrl: string | null = null;
    setLoading(true);
    setMeta(null);
    setBlobUrl(null);
    setBlob(null);
    setError(false);
    blobRef.current = null;

    (async () => {
      // One retry on a transient failure.
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const m = await getDocumentUrl(docId);
          if (cancelled) return;
          setMeta(m);
          const resp = await fetch(m.url);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const b = await resp.blob();
          if (cancelled) return;
          blobRef.current = b;
          setBlob(b);
          objUrl = URL.createObjectURL(b);
          setBlobUrl(objUrl);
          setLoading(false);
          return;
        } catch {
          if (cancelled) return;
          if (attempt === 1) { setError(true); setLoading(false); }
        }
      }
    })();

    return () => {
      cancelled = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [docId]);

  const handleDownload = () => {
    if (!meta) return;
    setDownloading(true);
    try {
      // Prefer the already-fetched blob — instant, no extra request.
      if (blobRef.current) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blobRef.current);
        a.download = meta.file_name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(a.href);
      } else {
        // Fallback: hit the attachment URL directly.
        getDocumentUrl(docId, { download: true })
          .then((r) => { window.location.href = r.url; })
          .catch(() => {});
      }
    } finally {
      setDownloading(false);
    }
  };

  const isImage = meta?.mime_type.startsWith("image/");
  const isPdf = meta?.mime_type === "application/pdf";
  const src = blobUrl ?? meta?.url ?? "";

  return (
    <div className="flex flex-col h-full">
      <div
        className={
          isPdf && blob
            ? "flex-1 min-h-0 overflow-auto bg-gray-100 p-3"
            : "flex-1 flex items-center justify-center p-4 overflow-hidden"
        }
      >
        {loading ? (
          <div className="flex items-center gap-2 text-gray-400 text-sm">
            <Loader2 size={16} className="animate-spin" /> Loading document…
          </div>
        ) : error || !meta ? (
          <div className="text-center text-gray-300">
            <FileText size={40} className="mx-auto mb-2" />
            <p className="text-sm">Could not load document</p>
          </div>
        ) : isImage ? (
          <img
            src={src}
            alt={meta.file_name}
            className="max-h-full max-w-full object-contain rounded-lg shadow"
          />
        ) : isPdf ? (
          blob ? (
            <PdfCanvas blob={blob} />
          ) : (
            <iframe src={src} className="w-full h-full rounded-lg" title={meta.file_name} />
          )
        ) : (
          <div className="text-center text-gray-400 max-w-[260px]">
            <FileText size={40} className="mx-auto mb-3 text-gray-300" />
            <p className="text-sm font-medium text-foreground truncate">{meta.file_name}</p>
            <p className="text-xs mt-1">
              This file type can&apos;t be previewed here — download it to view.
            </p>
          </div>
        )}
      </div>
      <div className="px-4 py-3 border-t bg-white flex items-center justify-between gap-3 flex-shrink-0">
        <span className="text-xs text-gray-400 truncate">{meta?.file_name ?? ""}</span>
        <Button
          size="sm"
          variant="outline"
          className="gap-1.5 flex-shrink-0"
          disabled={loading || downloading || !meta}
          onClick={handleDownload}
        >
          <Download size={13} strokeWidth={1.5} />
          {downloading ? "Preparing…" : "Download"}
        </Button>
      </div>
    </div>
  );
}

"use client";

import { useEffect, useState } from "react";
import { FileText, Download, Loader2 } from "lucide-react";
import { getDocumentUrl } from "@/app/lib/api";
import { Button } from "@/app/components/ui/button";

interface DocMeta {
  url: string;
  mime_type: string;
  file_name: string;
}

/** Renders a single uploaded document inline. Images and PDFs preview in
 * place; anything else (Word, unknown types) shows a download card. A
 * Download button is always available. The parent supplies the sized
 * container — this fills it. */
export function DocumentViewer({ docId }: { docId: string }) {
  const [meta, setMeta] = useState<DocMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setMeta(null);
    getDocumentUrl(docId)
      .then((r) => { if (!cancelled) setMeta(r); })
      .catch(() => { if (!cancelled) setMeta(null); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [docId]);

  const handleDownload = async () => {
    setDownloading(true);
    try {
      const r = await getDocumentUrl(docId, { download: true });
      // Attachment disposition → the browser downloads without navigating away.
      window.location.href = r.url;
    } catch {
      // Errors are surfaced by the api layer.
    } finally {
      setDownloading(false);
    }
  };

  const isImage = meta?.mime_type.startsWith("image/");
  const isPdf = meta?.mime_type === "application/pdf";

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
        {loading ? (
          <div className="flex items-center gap-2 text-gray-400 text-sm">
            <Loader2 size={16} className="animate-spin" /> Loading document…
          </div>
        ) : !meta ? (
          <div className="text-center text-gray-300">
            <FileText size={40} className="mx-auto mb-2" />
            <p className="text-sm">Could not load document</p>
          </div>
        ) : isImage ? (
          <img
            src={meta.url}
            alt={meta.file_name}
            className="max-h-full max-w-full object-contain rounded-lg shadow"
          />
        ) : isPdf ? (
          <iframe src={meta.url} className="w-full h-full rounded-lg" title={meta.file_name} />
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
          disabled={loading || downloading}
          onClick={handleDownload}
        >
          <Download size={13} strokeWidth={1.5} />
          {downloading ? "Preparing…" : "Download"}
        </Button>
      </div>
    </div>
  );
}

import { useState, useEffect, useRef } from "react";
import { useT } from "../i18n";
import { MODEL_URL, CACHE_NAME } from "../utils/modelCache";
import {
  Download,
  ChevronDown,
  ChevronUp,
  CheckCircle,
  AlertCircle,
} from "lucide-react";

type ModelStatus =
  | { phase: "checking" }
  | { phase: "not_loaded" }
  | { phase: "loading"; progress: number | null }
  | { phase: "ready" }
  | { phase: "error"; message: string };

async function isModelCached(): Promise<boolean> {
  if (!("caches" in window)) return false;
  try {
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(MODEL_URL);
    return match !== undefined;
  } catch {
    return false;
  }
}

export default function DetectionModelPanel() {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [modelStatus, setModelStatus] = useState<ModelStatus>({
    phase: "checking",
  });
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    isModelCached().then((cached) => {
      setModelStatus(cached ? { phase: "ready" } : { phase: "not_loaded" });
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  const loadModel = async () => {
    if (modelStatus.phase === "loading") return;
    setModelStatus({ phase: "loading", progress: 0 });

    try {
      const response = await fetch(MODEL_URL);
      if (!response.ok) {
        throw new Error(
          `Server responded with ${response.status} ${response.statusText}`,
        );
      }

      const contentLengthHeader = response.headers.get("Content-Length");
      const total = contentLengthHeader
        ? parseInt(contentLengthHeader, 10)
        : null;

      const reader = response.body?.getReader();
      if (!reader) throw new Error("Response body is not readable");

      const chunks: Uint8Array[] = [];
      let received = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.length;
        setModelStatus({
          phase: "loading",
          progress: total
            ? Math.min(99, Math.round((received / total) * 100))
            : null,
        });
      }

      if ("caches" in window) {
        const blob = new Blob(chunks as BlobPart[], { type: "application/octet-stream" });
        const cache = await caches.open(CACHE_NAME);
        await cache.put(MODEL_URL, new Response(blob));
      }

      setModelStatus({ phase: "ready" });
    } catch (err) {
      setModelStatus({
        phase: "error",
        message: err instanceof Error ? err.message : "Unknown error",
      });
    }
  };

  // An icon rather than a word, so the button keeps one width in every language.
  // The word stays in the tooltip and, hidden, in the button's accessible name.
  const statusBadge =
    modelStatus.phase === "ready" ? (
      <span className="header-btn-status text-success" title={t.statusReady}>
        <CheckCircle size={14} aria-hidden="true" />
        <span className="visually-hidden">{t.statusReady}</span>
      </span>
    ) : modelStatus.phase === "loading" ? (
      <span className="header-btn-status" title={t.statusLoading}>
        <span className="spinner-border text-warning" aria-hidden="true" />
        <span className="visually-hidden">{t.statusLoading}</span>
      </span>
    ) : null;

  return (
    <div className="position-relative" ref={containerRef}>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary d-flex align-items-center justify-content-center gap-1 header-btn header-btn--model"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span>{t.detectionModel}</span>
        {statusBadge}
        {open ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
      </button>

      {open && (
        <div
          className="position-absolute end-0 mt-1 border rounded shadow-sm bg-body p-3"
          style={{ minWidth: 260, zIndex: 20 }}
        >
          <p className="small fw-semibold mb-2 text-body">{t.detectionModel}</p>

          {modelStatus.phase === "checking" && (
            <div className="text-muted small d-flex align-items-center gap-2">
              <span
                className="spinner-border spinner-border-sm"
                role="status"
                aria-hidden="true"
              />
              {t.checking}
            </div>
          )}

          {modelStatus.phase === "not_loaded" && (
            <button
              type="button"
              className="btn btn-sm btn-primary w-100 d-flex align-items-center justify-content-center gap-2"
              onClick={loadModel}
            >
              <Download size={14} />
              {t.loadModel}
            </button>
          )}

          {modelStatus.phase === "loading" && (
            <div>
              <div className="d-flex justify-content-between small text-muted mb-1">
                <span>{t.loadingModel}</span>
                {modelStatus.progress !== null && (
                  <span>{modelStatus.progress}%</span>
                )}
              </div>
              <div className="progress" style={{ height: 6 }}>
                {modelStatus.progress !== null ? (
                  <div
                    className="progress-bar"
                    style={{
                      width: `${modelStatus.progress}%`,
                      transition: "width 0.2s ease",
                    }}
                  />
                ) : (
                  <div
                    className="progress-bar progress-bar-striped progress-bar-animated"
                    style={{ width: "100%" }}
                  />
                )}
              </div>
            </div>
          )}

          {modelStatus.phase === "ready" && (
            <div className="d-flex flex-column gap-2">
              <div className="alert alert-success py-2 px-3 mb-0 small d-flex align-items-center gap-2">
                <CheckCircle size={14} />
                <span>{t.modelReady}</span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={loadModel}
              >
                {t.reloadModel}
              </button>
            </div>
          )}

          {modelStatus.phase === "error" && (
            <div className="d-flex flex-column gap-2">
              <div className="alert alert-danger py-2 px-3 mb-0 small d-flex align-items-center gap-2">
                <AlertCircle size={14} />
                <span>{modelStatus.message}</span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline-secondary"
                onClick={() => setModelStatus({ phase: "not_loaded" })}
              >
                {t.tryAgain}
              </button>
            </div>
          )}

        </div>
      )}
    </div>
  );
}

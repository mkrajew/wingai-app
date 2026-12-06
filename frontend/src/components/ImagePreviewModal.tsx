import { useCallback, useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { formatBytes } from "../utils";
import type { ImageFile, Detection } from "../App";
import { mainDetectionIndex } from "../utils/mainDetection";
import { inCheckbox, tagFrame } from "../utils/obb";
import { canDetectPrecisely } from "../utils/tiledDetection";
import { useT } from "../i18n";

const CHECKBOX_SIZE = 14;

export type ImagePreviewModalProps = {
  images: ImageFile[];
  previewIndex: number | null;
  onPreviewIndexChange: (index: number | null) => void;
  onClose: () => void;
  onRemove: (filename: string) => void;
  onRename: (index: number, newName: string) => void;
  onToggleDetections: (index: number) => void;
  onDetectSingle: (index: number) => void;
  onDetectPrecisely: (index: number) => void;
  onSelectDetection: (imageIndex: number, detIndex: number) => void;
  onToggleDetectionExclusion: (imageIndex: number, detIndex: number) => void;
  onExtractDetections: (imageIndex: number) => void;
  onFlipImage: (imageIndex: number, direction: "horizontal" | "vertical") => void;
  onRotateImage: (imageIndex: number, direction: "cw" | "ccw") => void;
  onToggleSkipProcessing: (filename: string) => void;
  isDetecting: boolean;
  transformingFiles: Set<string>;
};

export default function ImagePreviewModal({
  images,
  previewIndex,
  onPreviewIndexChange,
  onClose,
  onRemove,
  onRename,
  onToggleDetections,
  onDetectSingle,
  onDetectPrecisely,
  onSelectDetection,
  onToggleDetectionExclusion,
  onExtractDetections,
  onFlipImage,
  onRotateImage,
  onToggleSkipProcessing,
  isDetecting,
  transformingFiles,
}: ImagePreviewModalProps) {
  const t = useT();
  const previewImage =
    previewIndex === null ? null : images[previewIndex] ?? null;
  const isTransforming = previewImage
    ? transformingFiles.has(previewImage.filename)
    : false;
  const [previewDimensions, setPreviewDimensions] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [renameValue, setRenameValue] = useState("");
  // The name that the field was last set from.
  const [renamedFrom, setRenamedFrom] = useState<string | null>(null);
  const [hoveredDetIndex, setHoveredDetIndex] = useState<number | null>(null);
  const [showConfidence, setShowConfidence] = useState(true);
  const showBoxes = previewImage?.showDetections ?? true;
  // "Detect more precisely" sits in a menu under the arrow of "Extract wings", for big photos only.
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const drawBoxes = useCallback(
    (
      detections: Detection[] | undefined,
      hoveredIndex: number | null = null,
      selectedIndex: number | null = null,
      showConf = true,
      excluded: ReadonlySet<number> = new Set(),
    ) => {
      const img = imgRef.current;
      const canvas = canvasRef.current;
      if (!img || !canvas || !detections || detections.length === 0) return;

      const dispW = img.offsetWidth;
      const dispH = img.offsetHeight;
      if (dispW === 0 || dispH === 0) return;

      canvas.width = dispW;
      canvas.height = dispH;

      const scaleX = dispW / img.naturalWidth;
      const scaleY = dispH / img.naturalHeight;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      ctx.clearRect(0, 0, dispW, dispH);

      const mainIndex = mainDetectionIndex(detections, selectedIndex, excluded);
      if (mainIndex === null) return;

      ctx.font = "bold 12px sans-serif";
      ctx.textBaseline = "bottom";

      for (let i = 0; i < detections.length; i++) {
        const det = detections[i];
        const isExcluded = excluded.has(i);
        const color = isExcluded ? "#aaaaaa" : (i === mainIndex ? "#00e676" : "#2196f3");
        const isHovered = i === hoveredIndex;

        // The detection is a rotated rectangle: draw its four corners as the model returned them.
        ctx.beginPath();
        det.corners.forEach(([px, py], k) => {
          if (k === 0) ctx.moveTo(px * scaleX, py * scaleY);
          else ctx.lineTo(px * scaleX, py * scaleY);
        });
        ctx.closePath();

        if (isHovered && !isExcluded) {
          ctx.fillStyle = color + "33";
          ctx.fill();
        }

        ctx.globalAlpha = isExcluded ? 0.8 : 1.0;
        ctx.setLineDash(isExcluded ? [5, 4] : []);
        ctx.strokeStyle = color;
        ctx.lineWidth = isHovered && !isExcluded ? 3 : 2;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1.0;

        // The tag (checkbox and confidence label) is one rectangle. It is drawn in its own frame:
        // the origin is the corner it is attached to and the x axis runs along the flatter edge.
        const tag = tagFrame(det.corners, scaleX, scaleY, dispW, dispH, CHECKBOX_SIZE);
        const cbX = tag.dir > 0 ? 0 : -CHECKBOX_SIZE;
        const cbY = tag.side < 0 ? -CHECKBOX_SIZE : 0;
        ctx.save();
        ctx.translate(tag.x, tag.y);
        ctx.rotate(tag.angle);

        if (showConf && !isExcluded) {
          const label = (det.confidence * 100).toFixed(1) + "%";
          const textW = ctx.measureText(label).width;
          const labelX = tag.dir > 0 ? CHECKBOX_SIZE : -CHECKBOX_SIZE - (textW + 6);
          ctx.fillStyle = color;
          ctx.fillRect(labelX, cbY, textW + 6, CHECKBOX_SIZE);
          ctx.fillStyle = "#000";
          ctx.fillText(label, labelX + 3, cbY + CHECKBOX_SIZE);
        }

        ctx.fillStyle = isExcluded ? "rgba(140,140,140,0.95)" : color;
        ctx.fillRect(cbX, cbY, CHECKBOX_SIZE, CHECKBOX_SIZE);
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        if (isExcluded) {
          ctx.moveTo(cbX + 3, cbY + 3);
          ctx.lineTo(cbX + CHECKBOX_SIZE - 3, cbY + CHECKBOX_SIZE - 3);
          ctx.moveTo(cbX + CHECKBOX_SIZE - 3, cbY + 3);
          ctx.lineTo(cbX + 3, cbY + CHECKBOX_SIZE - 3);
        } else {
          ctx.moveTo(cbX + 2, cbY + CHECKBOX_SIZE / 2);
          ctx.lineTo(cbX + CHECKBOX_SIZE / 2 - 1, cbY + CHECKBOX_SIZE - 3);
          ctx.lineTo(cbX + CHECKBOX_SIZE - 2, cbY + 2);
        }
        ctx.stroke();
        ctx.restore();
      }
    },
    [],
  );

  useEffect(() => {
    if (showBoxes) drawBoxes(previewImage?.detections, hoveredDetIndex, previewImage?.selectedDetectionIndex ?? null, showConfidence, new Set(previewImage?.excludedDetections ?? []));
  }, [drawBoxes, previewImage, showBoxes, hoveredDetIndex, showConfidence]);

  useEffect(() => {
    setHoveredDetIndex(null);
    setMoreOpen(false);
  }, [previewImage?.previewUrl]);

  // The menu closes on a click outside it, and Escape closes the menu, not the preview.
  useEffect(() => {
    if (!moreOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!moreRef.current?.contains(event.target as Node)) setMoreOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setMoreOpen(false);
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [moreOpen]);

  // The name field takes the name of the photo that is shown, and a new name once it is committed. It does not take it
  // when the photo only gets something else (its thumbnail, its size, its boxes), or a name that is being typed is lost.
  const previewFilename = previewImage?.filename;
  if (previewFilename !== undefined && renamedFrom !== previewFilename) {
    setRenamedFrom(previewFilename);
    setRenameValue(previewFilename);
  }

  const commitRename = () => {
    const trimmed = renameValue.trim();
    if (!trimmed || previewIndex === null) return;
    onRename(previewIndex, trimmed);
    // The photo may get another name than the one typed (the extension is put at the end, a name that another photo
    // has gets a number) or keep its name, so the field is set again from the name that the photo has by then.
    if (renameValue !== previewFilename) setRenamedFrom(null);
  };

  useEffect(() => {
    if (!previewImage) return;
    const width = previewImage.width;
    const height = previewImage.height;
    const hasDimensions =
      typeof width === "number" &&
      Number.isFinite(width) &&
      width > 0 &&
      typeof height === "number" &&
      Number.isFinite(height) &&
      height > 0;

    if (hasDimensions) {
      setPreviewDimensions({ width, height });
      return;
    }

    const img = new Image();
    img.onload = () => {
      setPreviewDimensions({
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    };
    img.src = previewImage.previewUrl;
  }, [previewImage]);

  useEffect(() => {
    if (!previewImage) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const active = document.activeElement;
      const isEditingName =
        active instanceof HTMLInputElement && active.type === "text";

      if (!isEditingName && (event.key === "n" || event.key === "N")) {
        event.preventDefault();
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
        return;
      }

      if (
        isEditingName &&
        (event.key === "ArrowRight" || event.key === "ArrowLeft")
      ) {
        return;
      }

      if (!isEditingName && (event.key === "b" || event.key === "B")) {
        if (previewIndex !== null && previewImage.detections && previewImage.detections.length > 0) {
          onToggleDetections(previewIndex);
        }
        return;
      }

      if (!isEditingName && (event.key === "h" || event.key === "H")) {
        if (previewIndex !== null) onFlipImage(previewIndex, "horizontal");
        return;
      }

      if (!isEditingName && (event.key === "v" || event.key === "V")) {
        if (previewIndex !== null) onFlipImage(previewIndex, "vertical");
        return;
      }

      if (!isEditingName && event.key === "Tab") {
        const detections = previewImage.detections;
        if (detections && detections.length > 0 && (previewImage.showDetections ?? true) && previewIndex !== null) {
          event.preventDefault();
          const current = previewImage.selectedDetectionIndex ?? 0;
          const next = event.shiftKey
            ? (current - 1 + detections.length) % detections.length
            : (current + 1) % detections.length;
          onSelectDetection(previewIndex, next);
        }
        return;
      }

      if (event.key === "Escape") {
        onClose();
      } else if (event.key === "Delete") {
        if (isEditingName || !previewImage || previewIndex === null) return;
        onRemove(previewImage.filename);
        const nextIndex =
          previewIndex < images.length - 1 ? previewIndex : previewIndex - 1;
        if (nextIndex >= 0) {
          onPreviewIndexChange(nextIndex);
        } else {
          onClose();
        }
      } else if (event.key === "ArrowRight") {
        if (previewIndex === null) return;
        onPreviewIndexChange(
          Math.min(images.length - 1, previewIndex + 1),
        );
      } else if (event.key === "ArrowLeft") {
        if (previewIndex === null) return;
        onPreviewIndexChange(Math.max(0, previewIndex - 1));
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    images.length,
    onClose,
    onFlipImage,
    onPreviewIndexChange,
    onRemove,
    onSelectDetection,
    onToggleDetections,
    previewImage,
    previewIndex,
  ]);

  if (!previewImage) return null;

  const canExtract = (previewImage.detections?.length ?? 0) > 0 && showBoxes;
  const canPrecise =
    previewDimensions !== null && canDetectPrecisely(previewDimensions.width, previewDimensions.height);

  return (
    <div
      role="presentation"
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(0, 0, 0, 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1050,
        padding: "1rem",
      }}
    >
      <div
        role="dialog"
        aria-label={t.imagePreviewLabel}
        onClick={(event) => event.stopPropagation()}
        style={{
          position: "relative",
          width: "min(80vw, 900px)",
          height: "80vh",
          background: "var(--bs-body-bg)",
          borderRadius: "8px",
          padding: "0.75rem",
          boxShadow: "var(--bs-box-shadow-lg)",
          border: "1px solid var(--bs-border-color)",
          display: "flex",
          flexDirection: "column",
          gap: "0.5rem",
        }}
      >
        <button
          type="button"
          aria-label={t.close}
          onClick={onClose}
          className="btn btn-close"
          style={{ position: "absolute", top: "0.5rem", right: "0.5rem" }}
        />
        <div className="text-center text-muted">
          {previewIndex === null
            ? ""
            : t.imagePreviewOf(previewIndex + 1, images.length)}
        </div>
        <div
          style={{
            flex: 1,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          <div style={{ position: "relative", lineHeight: 0 }}>
            <img
              ref={imgRef}
              src={previewImage.previewUrl}
              alt={previewImage.filename}
              onLoad={() => { if (showBoxes) drawBoxes(previewImage.detections, null, previewImage.selectedDetectionIndex ?? null, showConfidence, new Set(previewImage.excludedDetections ?? [])); }}
              style={{
                display: "block",
                maxWidth: "100%",
                maxHeight: "calc(80vh - 14rem)",
                objectFit: "contain",
              }}
            />
            {showBoxes && previewImage.detections && previewImage.detections.length > 0 && (
              <canvas
                ref={canvasRef}
                onMouseMove={(event) => {
                  const detections = previewImage.detections;
                  if (!detections || !imgRef.current) return;
                  const canvas = event.currentTarget;
                  const rect = canvas.getBoundingClientRect();
                  const mouseX = (event.clientX - rect.left) * (canvas.width / rect.width);
                  const mouseY = (event.clientY - rect.top) * (canvas.height / rect.height);
                  const scaleX = canvas.width / imgRef.current.naturalWidth;
                  const scaleY = canvas.height / imgRef.current.naturalHeight;
                  let found = -1;
                  let foundDist = Infinity;
                  for (let i = 0; i < detections.length; i++) {
                    const det = detections[i];
                    const cx = det.cx * scaleX;
                    const cy = det.cy * scaleY;
                    const dist = (mouseX - cx) ** 2 + (mouseY - cy) ** 2;
                    if (dist < foundDist) {
                      found = i;
                      foundDist = dist;
                    }
                  }
                  const newHovered = found === -1 ? null : found;
                  if (newHovered !== hoveredDetIndex) setHoveredDetIndex(newHovered);
                }}
                onClick={(event) => {
                  const detections = previewImage.detections;
                  if (!detections || !imgRef.current || previewIndex === null) return;
                  const canvas = event.currentTarget;
                  const rect = canvas.getBoundingClientRect();
                  const mouseX = (event.clientX - rect.left) * (canvas.width / rect.width);
                  const mouseY = (event.clientY - rect.top) * (canvas.height / rect.height);
                  const scaleX = canvas.width / imgRef.current.naturalWidth;
                  const scaleY = canvas.height / imgRef.current.naturalHeight;

                  // Check checkbox clicks first
                  for (let i = 0; i < detections.length; i++) {
                    const tag = tagFrame(
                      detections[i].corners, scaleX, scaleY, canvas.width, canvas.height, CHECKBOX_SIZE,
                    );
                    if (inCheckbox(tag, mouseX, mouseY, CHECKBOX_SIZE)) {
                      onToggleDetectionExclusion(previewIndex, i);
                      return;
                    }
                  }

                  // Otherwise select main by closest center
                  let found = -1;
                  let foundDist = Infinity;
                  for (let i = 0; i < detections.length; i++) {
                    const det = detections[i];
                    const cx = det.cx * scaleX;
                    const cy = det.cy * scaleY;
                    const dist = (mouseX - cx) ** 2 + (mouseY - cy) ** 2;
                    if (dist < foundDist) { found = i; foundDist = dist; }
                  }
                  if (found !== -1) onSelectDetection(previewIndex, found);
                }}
                onMouseLeave={() => setHoveredDetIndex(null)}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: "100%",
                  cursor: hoveredDetIndex !== null ? "pointer" : "default",
                }}
              />
            )}
            {isTransforming && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  background: "rgba(0, 0, 0, 0.25)",
                }}
              >
                <span
                  className="spinner-border text-light"
                  role="status"
                  aria-hidden="true"
                />
              </div>
            )}
          </div>
        </div>
        <input
          type="text"
          className="form-control text-center fw-semibold"
          value={renameValue}
          onChange={(event) => setRenameValue(event.target.value)}
          ref={renameInputRef}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            if (!renameValue.trim() || previewIndex === null) return;
            commitRename();
            event.currentTarget.blur();
          }}
          onBlur={commitRename}
        />
        <div className="text-center text-muted">
          {formatBytes(previewImage.file.size)}
          {" • "}
          {previewDimensions
            ? t.dimensionsPx(previewDimensions.width, previewDimensions.height)
            : t.dimensionsLoading}
          {" • "}
          {previewImage.file.type
            ? previewImage.file.type.replace(/^image\//, "")
            : t.unknownType}
        </div>
        <div className="d-flex justify-content-between align-items-center">
          <div className="d-flex gap-2">
            <button
              type="button"
              className={`btn btn-sm ${previewImage.skipProcessing ? "btn-outline-secondary" : "btn-outline-success"}`}
              onClick={() => onToggleSkipProcessing(previewImage.filename)}
            >
              {previewImage.skipProcessing ? t.skipProcessing : t.processImage}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              title={t.flipHorizontal}
              onClick={() => { if (previewIndex !== null) onFlipImage(previewIndex, "horizontal"); }}
            >
              {t.flipHorizontal}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              title={t.flipVertical}
              onClick={() => { if (previewIndex !== null) onFlipImage(previewIndex, "vertical"); }}
            >
              {t.flipVertical}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              title={t.rotateCcw}
              onClick={() => { if (previewIndex !== null) onRotateImage(previewIndex, "ccw"); }}
            >
              {t.rotateCcw}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              title={t.rotateCw}
              onClick={() => { if (previewIndex !== null) onRotateImage(previewIndex, "cw"); }}
            >
              {t.rotateCw}
            </button>
          </div>
          <button
            type="button"
            className="btn btn-outline-danger"
            onClick={() => {
              if (!previewImage || previewIndex === null) return;
              onRemove(previewImage.filename);
              const nextIndex =
                previewIndex < images.length - 1
                  ? previewIndex
                  : previewIndex - 1;
              if (nextIndex >= 0) {
                onPreviewIndexChange(nextIndex);
              } else {
                onClose();
              }
            }}
          >
            {t.delete}
          </button>
        </div>
        <div className="d-flex justify-content-between align-items-center gap-2">
          <button
            type="button"
            className="btn btn-outline-secondary"
            disabled={previewIndex === null || previewIndex <= 0}
            onClick={() =>
              previewIndex === null
                ? null
                : onPreviewIndexChange(Math.max(0, previewIndex - 1))
            }
          >
            {t.previous}
          </button>
          {previewImage.detections === undefined ? (
            <button
              type="button"
              className="btn btn-sm btn-outline-primary d-flex align-items-center gap-2"
              disabled={isDetecting}
              onClick={() => {
                if (previewIndex !== null) onDetectSingle(previewIndex);
              }}
            >
              {isDetecting && (
                <span
                  className="spinner-border spinner-border-sm"
                  role="status"
                  aria-hidden="true"
                />
              )}
              {t.detect}
            </button>
          ) : (
            <div className="d-flex align-items-center gap-2">
              {previewImage.detections.length > 0 && (
                <>
                  <button
                    type="button"
                    className={`btn btn-sm d-flex align-items-center gap-2 ${
                      showBoxes ? "btn-success" : "btn-outline-secondary"
                    }`}
                    onClick={() => {
                      if (previewIndex !== null) onToggleDetections(previewIndex);
                    }}
                  >
                    <Check size={14} />
                    {showBoxes ? t.boundingBoxesOn : t.boundingBoxesOff}
                  </button>
                  {showBoxes && (
                    <button
                      type="button"
                      className={`btn btn-sm ${showConfidence ? "btn-success" : "btn-outline-secondary"}`}
                      onClick={() => setShowConfidence((prev) => !prev)}
                    >
                      {showConfidence ? t.confidenceOn : t.confidenceOff}
                    </button>
                  )}
                </>
              )}
              {(canExtract || canPrecise) && (
                <div className="btn-group position-relative" ref={moreRef}>
                  {canExtract && (
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-primary"
                      onClick={() => { if (previewIndex !== null) onExtractDetections(previewIndex); }}
                    >
                      {t.extractWings}
                    </button>
                  )}
                  {canPrecise && (
                    <>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-primary dropdown-toggle dropdown-toggle-split detect-more-toggle d-flex align-items-center gap-1"
                        aria-expanded={moreOpen}
                        aria-label={t.moreOptions}
                        title={t.moreOptions}
                        disabled={isDetecting || isTransforming}
                        onClick={() => setMoreOpen((open) => !open)}
                      >
                        {isDetecting && (
                          <span
                            className="spinner-border spinner-border-sm"
                            role="status"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                      {moreOpen && (
                        <ul
                          className="dropdown-menu show detect-more-menu"
                          style={{ top: "100%", right: 0, marginTop: 2 }}
                        >
                          <li>
                            <button
                              type="button"
                              className="dropdown-item"
                              title={t.detectPreciselyHint}
                              onClick={() => {
                                setMoreOpen(false);
                                if (previewIndex !== null) onDetectPrecisely(previewIndex);
                              }}
                            >
                              {t.detectPrecisely}
                            </button>
                          </li>
                        </ul>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}
          <button
            type="button"
            className="btn btn-outline-secondary"
            disabled={previewIndex === null || previewIndex >= images.length - 1}
            onClick={() =>
              previewIndex === null
                ? null
                : onPreviewIndexChange(
                    Math.min(images.length - 1, previewIndex + 1),
                  )
            }
          >
            {t.next}
          </button>
        </div>
      </div>
    </div>
  );
}

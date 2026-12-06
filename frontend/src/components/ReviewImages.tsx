import { useEffect, useMemo, useRef, useState } from "react";
import { addPngTextChunk, createZipBlob } from "../utils";
import type { ImageFile } from "../App";
import { useT } from "../i18n";
import {
  buildLandmarksMetadata,
  csvCoordinates,
  fromSvg,
  toSvg,
} from "../utils/landmarks";
import {
  INITIAL_VIEW,
  dragView,
  viewGeometry,
  viewOrigin,
  wheelView,
  zoomView,
} from "../utils/viewport";
import ConfirmDialog from "./ConfirmDialog";
import { Download } from "lucide-react";

type ReviewImagesProps = {
  images: ImageFile[];
  index: number;
  isProcessing: boolean;
  onIndexChange: (index: number) => void;
  onClearCheck: (index: number) => void;
  onUpdatePoint: (
    imageIndex: number,
    pointIndex: number,
    x: number,
    y: number,
  ) => void;
  onRename: (imageIndex: number, newName: string) => void;
  onRemove: (filename: string) => void;
  onBackToEdit: () => void;
  onReset: () => void;
  onDownloadNotice: () => void;
  // True for a moment after a download starts: the Generate data button spins and a notice shows next to it.
  isDownloading: boolean;
  // The two confirmation dialogs are opened from here and from App (the back button of the browser, the logo), so
  // App keeps whether they are open.
  isEditConfirmOpen: boolean;
  isResetConfirmOpen: boolean;
  onEditConfirmOpenChange: (open: boolean) => void;
  onResetConfirmOpenChange: (open: boolean) => void;
};

export default function ReviewImages(props: ReviewImagesProps) {
  const t = useT();
  const image = props.images[props.index];
  if (!image) {
    return <div className="text-muted">{t.noImagesToReview}</div>;
  }
  return <ReviewImagesContent {...props} image={image} />;
}

type ReviewImagesContentProps = ReviewImagesProps & { image: ImageFile };

// All the hooks live here and this part is only rendered while there is an image, so they run in the
// same order on every render (an early return in front of them would skip some).
function ReviewImagesContent({
  image,
  images,
  index,
  isProcessing,
  onIndexChange,
  onClearCheck,
  onUpdatePoint,
  onRename,
  onRemove,
  onBackToEdit,
  onReset,
  onDownloadNotice,
  isDownloading,
  isEditConfirmOpen,
  isResetConfirmOpen,
  onEditConfirmOpenChange,
  onResetConfirmOpenChange,
}: ReviewImagesContentProps) {
  const t = useT();
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState(image.filename);
  // The name that the field was last set from.
  const [renamedFrom, setRenamedFrom] = useState<string | null>(image.filename);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const activeItemRef = useRef<HTMLButtonElement | null>(null);
  const zoomInputRef = useRef<HTMLInputElement | null>(null);
  const [svgScale, setSvgScale] = useState(1);
  // The zoom and the pan are changed together, so that the pan always stays inside the picture.
  const [view, setView] = useState(INITIAL_VIEW);
  const { zoom, pan: panOffset } = view;
  const [isPanning, setIsPanning] = useState(false);
  // The photo and the picture that the zoom and the pan belong to.
  const [shownPhoto, setShownPhoto] = useState({
    index,
    previewUrl: image.previewUrl,
  });
  const [isGenerateOpen, setIsGenerateOpen] = useState(false);
  const [exportMetadata, setExportMetadata] = useState(true);
  const [exportCsv, setExportCsv] = useState(false);
  const disableActions = isProcessing;

  // The name in the field follows the name of the photo, also when the name changes while the photo is open.
  if (renamedFrom !== image.filename) {
    setRenamedFrom(image.filename);
    setRenameValue(image.filename);
  }

  // Another photo, or the picture of the open photo is replaced (the crop arrives): the old zoom and pan were set on
  // another picture, so start again from the whole picture.
  if (shownPhoto.index !== index || shownPhoto.previewUrl !== image.previewUrl) {
    setShownPhoto({ index, previewUrl: image.previewUrl });
    setView(INITIAL_VIEW);
    setIsPanning(false);
  }
  const handleToggleMetadata = (checked: boolean) => {
    if (checked) {
      setExportMetadata(true);
      return;
    }
    if (!exportCsv) {
      setExportCsv(true);
    }
    setExportMetadata(false);
  };

  const handleToggleCsv = (checked: boolean) => {
    if (checked) {
      setExportCsv(true);
      return;
    }
    if (!exportMetadata) {
      setExportMetadata(true);
    }
    setExportCsv(false);
  };

  const points = useMemo(() => {
    if (!image?.vector) return [];
    const result: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < image.vector.length - 1; i += 2) {
      result.push({ x: image.vector[i], y: image.vector[i + 1] });
    }
    return result;
  }, [image]);

  // Where each landmark is drawn: the centre of its pixel.
  const svgPoints = useMemo(
    () => points.map((point) => ({ x: toSvg(point.x), y: toSvg(point.y) })),
    [points],
  );

  const checkIndices = useMemo(() => {
    return images.reduce<number[]>((acc, item, idx) => {
      if (item.check) acc.push(idx);
      return acc;
    }, []);
  }, [images]);

  const handleNextCheck = () => {
    if (images.length === 0 || checkIndices.length === 0) return;
    if (checkIndices.length === 1) {
      onIndexChange(checkIndices[0]);
      return;
    }
    const currentPos = checkIndices.indexOf(index);
    if (currentPos === -1) {
      onIndexChange(checkIndices[0]);
      return;
    }
    const nextPos = (currentPos + 1) % checkIndices.length;
    onIndexChange(checkIndices[nextPos]);
  };

  const viewWidth = image.width ?? 0;
  const viewHeight = image.height ?? 0;
  const hasVector = image.vector && image.vector.length === 38;
  const canRender = viewWidth > 0 && viewHeight > 0;
  const geometry = viewGeometry(viewWidth, viewHeight, zoom);
  const { zoomedWidth, zoomedHeight } = geometry;
  const { x: viewBoxX, y: viewBoxY } = viewOrigin(geometry, panOffset);
  const safeScale = svgScale > 0 ? svgScale : 1;
  const pointRadius = 7 / safeScale;
  const circleStroke = 1 / safeScale;
  const crossStroke = 1.5 / safeScale;
  const crossSize = pointRadius;
  const labelFont = 12 / safeScale;
  const labelOffset = 10 / safeScale;

  const toSvgPoint = (event: React.PointerEvent<SVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const ctm = svg.getScreenCTM();
    if (!ctm) return null;
    const point = svg.createSVGPoint();
    point.x = event.clientX;
    point.y = event.clientY;
    const transformed = point.matrixTransform(ctm.inverse());
    return { x: transformed.x, y: transformed.y };
  };

  useEffect(() => {
    if (!image?.check) return;
    onClearCheck(index);
  }, [image?.check, index, onClearCheck]);

  // The zoom field gives up the focus when the photo, or its picture, changes.
  useEffect(() => {
    zoomInputRef.current?.blur();
  }, [index, image.previewUrl]);

  useEffect(() => {
    activeItemRef.current?.scrollIntoView({ block: "nearest" });
  }, [index]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !canRender) return;
    const updateScale = () => {
      const rect = svg.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      setSvgScale(
        Math.min(rect.width / zoomedWidth, rect.height / zoomedHeight),
      );
    };
    updateScale();
    const observer = new ResizeObserver(updateScale);
    observer.observe(svg);
    return () => observer.disconnect();
  }, [canRender, viewWidth, viewHeight, zoomedWidth, zoomedHeight]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg || !canRender) return;
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      const { deltaY } = event;
      setView((prev) => wheelView(prev, deltaY, viewWidth, viewHeight));
    };
    svg.addEventListener("wheel", handleWheel, { passive: false });
    return () => svg.removeEventListener("wheel", handleWheel);
  }, [canRender, viewWidth, viewHeight]);

  const commitRename = () => {
    if (!image) return;
    const trimmed = renameValue.trim();
    if (trimmed && trimmed !== image.filename) {
      onRename(index, trimmed);
    }
    // The field is set again from the name that the photo has by then, not left with what was typed: a blank name is
    // put back, the extension shows at the end of a name typed without it, a name that another photo has shows its number.
    if (renameValue !== image.filename) setRenamedFrom(null);
  };

  useEffect(() => {
    if (!image) return;

    const onKeyDown = (event: KeyboardEvent) => {
      const active = document.activeElement;
      const isEditingName =
        active instanceof HTMLInputElement && active.type === "text";
      const isZoomRange =
        active instanceof HTMLInputElement && active.type === "range";

      if (
        isZoomRange &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        event.preventDefault();
        active.blur();
      }

      if (!isEditingName && (event.key === "n" || event.key === "N")) {
        event.preventDefault();
        renameInputRef.current?.focus();
        renameInputRef.current?.select();
        return;
      }

      if (
        (isEditingName || isZoomRange) &&
        (event.key === "ArrowLeft" || event.key === "ArrowRight")
      ) {
        if (!isZoomRange) return;
      }

      if (event.key === "ArrowLeft") {
        if (index <= 0) return;
        onIndexChange(index - 1);
      } else if (event.key === "ArrowRight") {
        if (index >= images.length - 1) return;
        onIndexChange(index + 1);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [image, index, images.length, onIndexChange]);

  const handleDelete = () => {
    if (!image) return;
    onClearCheck(index);
    if (images.length <= 1) {
      onReset();
      return;
    }
    const nextIndex = index < images.length - 1 ? index : index - 1;
    onIndexChange(nextIndex);
    onRemove(image.filename);
  };

  const downloadBlob = (filename: string, blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const downloadText = (
    filename: string,
    content: string,
    type = "text/plain;charset=utf-8",
  ) => {
    downloadBlob(filename, new Blob([content], { type }));
  };

  const buildCsv = () => {
    const csvEscape = (value: string) => `"${value.replace(/"/g, '""')}"`;
    const interleavedHeaders = ["file"];
    for (let i = 0; i < 19; i += 1) {
      interleavedHeaders.push(`x${i + 1}`, `y${i + 1}`);
    }
    const rows: string[] = [interleavedHeaders.map(csvEscape).join(",")];
    images.forEach((img) => {
      const ySize =
        typeof img.height === "number" && Number.isFinite(img.height)
          ? img.height
          : null;
      const values = [img.filename, ...csvCoordinates(img.vector ?? [], ySize)];
      rows.push(values.map((value) => csvEscape(value)).join(","));
    });
    return rows.join("\n");
  };

  const handleDownload = async () => {
    if (!exportMetadata && !exportCsv) return;
    setIsGenerateOpen(false);
    onDownloadNotice();
    const csvContent = exportCsv ? buildCsv() : null;

    if (exportMetadata) {
      const zipEntries = await Promise.all(
        images
          .filter((img) => /\.dw\.png$/i.test(img.filename))
          .map(async (img) => ({
            name: img.filename,
            data: addPngTextChunk(
              new Uint8Array(await img.file.arrayBuffer()),
              "IdentiFly",
              buildLandmarksMetadata(img.vector ?? []),
            ),
            lastModified: img.file.lastModified,
          })),
      );

      if (exportCsv && csvContent !== null) {
        zipEntries.push({
          name: "points.csv",
          data: new TextEncoder().encode(csvContent),
          lastModified: Date.now(),
        });
      }

      const zipBlob = createZipBlob(zipEntries);
      downloadBlob("image-metadata.zip", zipBlob);
      return;
    }

    if (exportCsv && csvContent !== null) {
      downloadText("points.csv", csvContent, "text/csv;charset=utf-8");
    }
  };

  return (
    <div className="d-flex flex-column align-items-center gap-3">
      {checkIndices.length > 0 && (
        <div className="w-100">
          <div
            className="d-flex align-items-center justify-content-between flex-wrap gap-2 border rounded px-3 py-2"
            style={{
              background: "var(--bs-danger-bg-subtle)",
              borderColor: "var(--bs-danger-border-subtle)",
            }}
          >
            <div className="fw-semibold small">
              {t.pleaseCheckImages(checkIndices.map((idx) => idx + 1).join(", "))}
            </div>
            <button
              type="button"
              className="btn btn-outline-danger btn-sm"
              onClick={handleNextCheck}
            >
              {t.next}
            </button>
          </div>
        </div>
      )}
      <div className="d-flex align-items-center w-100 gap-3">
        {/* When the buttons do not fit next to the heading, they move below it, on the right,
            instead of breaking their labels onto two lines */}
        <div className="d-flex flex-wrap align-items-center justify-content-between row-gap-2 flex-grow-1">
          <h3 className="mb-0">
            {t.imageOf(index + 1, images.length)}
          </h3>
          <div className="d-flex align-items-center gap-2 ms-auto text-nowrap">
            <div className="position-relative">
              {/* Floats to the left of the button, so nothing around it moves */}
              {isDownloading && (
                <div
                  className="alert alert-success download-notice mb-0 py-0 px-2 small shadow-sm"
                  role="status"
                >
                  <Download size={14} aria-hidden="true" />
                  <span>{t.downloadInProgress}</span>
                </div>
              )}
              <button
                type="button"
                className="btn btn-outline-secondary btn-sm"
                onClick={() => setIsGenerateOpen(true)}
                disabled={disableActions || isDownloading}
                aria-busy={isDownloading}
              >
                {/* The hidden layer always holds the label and the spinner's room, so the
                    button keeps one size whether the spinner shows or not */}
                <span className="busy-label">
                  <span className="busy-label-reserve" aria-hidden="true">
                    {t.generateData}
                    <span className="btn-spinner" />
                  </span>
                  <span>
                    {t.generateData}
                    {isDownloading && (
                      <span
                        className="spinner-border btn-spinner text-warning"
                        aria-hidden="true"
                      />
                    )}
                  </span>
                </span>
              </button>
            </div>
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              onClick={() => onEditConfirmOpenChange(true)}
              disabled={disableActions}
            >
              {t.edit}
            </button>
            <button
              type="button"
              className="btn btn-outline-secondary btn-sm"
              onClick={() => onResetConfirmOpenChange(true)}
            >
              {t.reset}
            </button>
            <button
              type="button"
              className="btn btn-outline-danger btn-sm"
              onClick={handleDelete}
            >
              {t.delete}
            </button>
          </div>
        </div>
        <h3 className="mb-0" style={{ width: "240px" }}>
          {t.files}
        </h3>
      </div>

      <div className="d-flex w-100 gap-3 align-items-start">
        <div
          className="flex-grow-1 d-flex flex-column align-items-center gap-3"
          style={{ minWidth: 0 }}
        >
          <div
            style={{
              position: "relative",
              display: "inline-block",
              width: "min(90vw, 100%)",
              height: "55vh",
              borderRadius: "8px",
              overflow: "hidden",
              background: "var(--bs-tertiary-bg)",
              border: "1px solid var(--bs-border-color)",
            }}
          >
            {canRender ? (
              <svg
                width="100%"
                height="100%"
                viewBox={`${viewBoxX} ${viewBoxY} ${zoomedWidth} ${zoomedHeight}`}
                preserveAspectRatio="xMidYMid meet"
                ref={svgRef}
                onPointerDown={(event) => {
                  if (zoom <= 1) return;
                  if (event.button !== 0) return;
                  if (dragIndex !== null) return;
                  event.preventDefault();
                  (event.currentTarget as Element).setPointerCapture(
                    event.pointerId,
                  );
                  setIsPanning(true);
                }}
                onPointerMove={(event) => {
                  if (dragIndex !== null) {
                    const pos = toSvgPoint(event);
                    if (!pos) return;
                    onUpdatePoint(index, dragIndex, fromSvg(pos.x), fromSvg(pos.y));
                    return;
                  }
                  if (!isPanning) return;
                  const deltaX = event.movementX / safeScale;
                  const deltaY = event.movementY / safeScale;
                  setView((prev) => dragView(prev, deltaX, deltaY, geometry));
                }}
                onPointerUp={(event) => {
                  setDragIndex(null);
                  setIsPanning(false);
                  try {
                    (event.currentTarget as Element).releasePointerCapture(
                      event.pointerId,
                    );
                  } catch {
                    // ignore
                  }
                }}
                onPointerCancel={() => {
                  setDragIndex(null);
                  setIsPanning(false);
                }}
                style={{
                  display: "block",
                  touchAction: "none",
                  cursor:
                    dragIndex !== null
                      ? "grabbing"
                      : zoom > 1
                        ? isPanning
                          ? "grabbing"
                          : "grab"
                        : "default",
                }}
              >
                <image
                  href={image.previewUrl}
                  x={0}
                  y={0}
                  width={viewWidth}
                  height={viewHeight}
                  preserveAspectRatio="xMidYMid meet"
                />
                {hasVector &&
                  svgPoints.map((point, idx) => (
                    <g key={`pt-${idx}`}>
                      <circle
                        cx={point.x}
                        cy={point.y}
                        r={pointRadius}
                        fill="rgba(255, 77, 79, 0.2)"
                        stroke="#ff4d4f"
                        strokeWidth={circleStroke}
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          event.preventDefault();
                          (event.currentTarget as Element).setPointerCapture(
                            event.pointerId,
                          );
                          setIsPanning(false);
                          setDragIndex(idx);
                          const pos = toSvgPoint(event);
                          if (!pos) return;
                          onUpdatePoint(index, idx, fromSvg(pos.x), fromSvg(pos.y));
                        }}
                        style={{ cursor: "grab" }}
                      />
                      <line
                        x1={point.x - crossSize}
                        y1={point.y}
                        x2={point.x + crossSize}
                        y2={point.y}
                        stroke="#ff4d4f"
                        strokeWidth={crossStroke}
                        strokeLinecap="round"
                        pointerEvents="none"
                      />
                      <line
                        x1={point.x}
                        y1={point.y - crossSize}
                        x2={point.x}
                        y2={point.y + crossSize}
                        stroke="#ff4d4f"
                        strokeWidth={crossStroke}
                        strokeLinecap="round"
                        pointerEvents="none"
                      />
                      <text
                        x={point.x}
                        y={point.y - labelOffset}
                        textAnchor="middle"
                        fontSize={labelFont}
                        fontWeight={600}
                        fill="var(--bs-body-color)"
                        stroke="var(--bs-body-bg)"
                        strokeWidth={crossStroke}
                        paintOrder="stroke"
                        pointerEvents="none"
                      >
                        {idx + 1}
                      </text>
                    </g>
                  ))}
              </svg>
            ) : (
              <div className="text-muted p-3">{t.loadingImage}</div>
            )}
          </div>
          <div className="d-flex align-items-center gap-3 w-100">
            <input
              type="range"
              className="form-range"
              min={1}
              max={3}
              step={0.1}
              value={zoom}
              onChange={(event) => {
                const nextZoom = Number(event.target.value);
                setView((prev) => zoomView(prev, nextZoom, viewWidth, viewHeight));
              }}
              onPointerUp={(event) => event.currentTarget.blur()}
              ref={zoomInputRef}
            />
            <div className="text-muted small" style={{ minWidth: "3.5rem" }}>
              {Math.round(zoom * 100)}%
            </div>
          </div>

          <div className="d-flex align-items-center justify-content-between w-100 gap-3">
            <button
              type="button"
              className="btn btn-outline-secondary"
              disabled={index <= 0}
              onClick={() => onIndexChange(Math.max(0, index - 1))}
            >
              {t.previous}
            </button>
            <input
              type="text"
              className="form-control text-center fw-semibold"
              value={renameValue}
              onChange={(event) => setRenameValue(event.target.value)}
              ref={renameInputRef}
              // The name is set when the photo is processed, a name typed before would be replaced.
              disabled={isProcessing}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                commitRename();
                event.currentTarget.blur();
              }}
              onBlur={commitRename}
              style={{ maxWidth: "420px" }}
            />
            <button
              type="button"
              className="btn btn-outline-secondary"
              disabled={index >= images.length - 1}
              onClick={() =>
                onIndexChange(Math.min(images.length - 1, index + 1))
              }
            >
              {t.next}
            </button>
          </div>
          <div className="text-muted small">
            {viewWidth > 0 && viewHeight > 0
              ? t.dimensionsPx(viewWidth, viewHeight)
              : t.dimensionsLoading}
          </div>

          {!hasVector && !image.error && (
            <div className="text-muted">{t.processingPoints}</div>
          )}
          {image.error && (
            <div className="text-danger small">{t.errorMsg(image.error)}</div>
          )}

          {hasVector && (
            <div className="w-100">
              <div className="fw-semibold mb-2">{t.points}</div>
              <div className="table-responsive">
                <table className="table table-sm table-striped align-middle mb-0">
                  <thead>
                    <tr>
                      <th scope="col" style={{ whiteSpace: "nowrap" }}>
                        #
                      </th>
                      {points.map((_point, idx) => (
                        <th
                          key={`head-${idx}`}
                          scope="col"
                          style={{ whiteSpace: "nowrap", textAlign: "center" }}
                        >
                          {idx + 1}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row" style={{ whiteSpace: "nowrap" }}>
                        X
                      </th>
                      {points.map((point, idx) => (
                        <td key={`x-${idx}`} style={{ textAlign: "center" }}>
                          {Math.round(point.x)}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row" style={{ whiteSpace: "nowrap" }}>
                        Y
                      </th>
                      {points.map((point, idx) => (
                        <td key={`y-${idx}`} style={{ textAlign: "center" }}>
                          {Math.round(point.y)}
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div style={{ width: "240px" }} className="flex-shrink-0">
          <div
            className="list-group"
            style={{ height: "55vh", overflowY: "auto" }}
          >
            {images.map((item, idx) => (
              <button
                key={item.id}
                type="button"
                className={`list-group-item list-group-item-action ${
                  idx === index ? "active" : ""
                }`}
                ref={idx === index ? activeItemRef : null}
                onClick={() => onIndexChange(idx)}
                style={{
                  backgroundImage: item.check
                    ? "linear-gradient(0deg, rgba(255, 77, 79, 0.12), rgba(255, 77, 79, 0.12))"
                    : undefined,
                }}
              >
                <div className="d-flex align-items-center gap-2">
                  <span
                    className="text-muted"
                    style={{ minWidth: "1rem", textAlign: "right" }}
                  >
                    {idx + 1}
                  </span>
                  <span className="text-truncate">{item.filename}</span>
                </div>
              </button>
            ))}
          </div>
        </div>
      </div>

      {isGenerateOpen && (
        <div
          role="presentation"
          onClick={() => setIsGenerateOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            backgroundColor: "rgba(0, 0, 0, 0.4)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1100,
            padding: "1rem",
          }}
        >
          <div
            role="dialog"
            aria-label={t.generateData}
            onClick={(event) => event.stopPropagation()}
            style={{
              width: "min(90vw, 420px)",
              background: "var(--bs-body-bg)",
              borderRadius: "10px",
              padding: "1rem",
              boxShadow: "var(--bs-box-shadow-lg)",
              border: "1px solid var(--bs-border-color)",
              display: "flex",
              flexDirection: "column",
              gap: "0.75rem",
            }}
          >
            <div className="d-flex align-items-center justify-content-between">
              <h4 className="mb-0">{t.generateData}</h4>
              <button
                type="button"
                className="btn btn-close"
                aria-label={t.close}
                onClick={() => setIsGenerateOpen(false)}
              />
            </div>
            <div className="d-flex flex-column gap-2">
              <label className="form-check d-flex align-items-center gap-2">
                <input
                  className="form-check-input"
                  type="checkbox"
                  checked={exportMetadata}
                  onChange={(event) =>
                    handleToggleMetadata(event.currentTarget.checked)
                  }
                />
                <span className="form-check-label">{t.imageMetadata}</span>
              </label>
              <label className="form-check d-flex align-items-center gap-2">
                <input
                  className="form-check-input"
                  type="checkbox"
                  checked={exportCsv}
                  onChange={(event) =>
                    handleToggleCsv(event.currentTarget.checked)
                  }
                />
                <span className="form-check-label">{t.csv}</span>
              </label>
              {!exportMetadata && !exportCsv && (
                <div className="text-danger small">
                  {t.selectAtLeastOne}
                </div>
              )}
            </div>
            <div className="d-flex justify-content-end gap-2">
              <button
                type="button"
                className="btn btn-outline-secondary"
                onClick={() => setIsGenerateOpen(false)}
              >
                {t.cancel}
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handleDownload()}
                disabled={disableActions || (!exportMetadata && !exportCsv)}
              >
                {t.download}
              </button>
            </div>
          </div>
        </div>
      )}

      {isEditConfirmOpen && (
        <ConfirmDialog
          title={t.backToEditTitle}
          message={t.backToEditMessage}
          confirmLabel={t.edit}
          cancelLabel={t.cancel}
          closeLabel={t.close}
          onConfirm={() => {
            onEditConfirmOpenChange(false);
            onBackToEdit();
          }}
          onCancel={() => onEditConfirmOpenChange(false)}
        />
      )}

      {isResetConfirmOpen && (
        <ConfirmDialog
          title={t.resetTitle}
          message={t.resetMessage}
          confirmLabel={t.reset}
          cancelLabel={t.cancel}
          closeLabel={t.close}
          onConfirm={() => {
            onResetConfirmOpenChange(false);
            onReset();
          }}
          onCancel={() => onResetConfirmOpenChange(false)}
        />
      )}
    </div>
  );
}

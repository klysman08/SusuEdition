import {
  TrianglesCenterlineDashedVertical,
  TrianglesCenterlineDashedHorizontal,
  RotateCcw,
  RotateCw,
  Undo2,
} from "lucide-react";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  flipEdit,
  FULL_RECT,
  isFullRect,
  MIN_EDIT_CROP,
  orientedSize,
  rotateEdit,
  type PhotoEdit,
} from "@/engine/collage";
import { cropForRatio, resizeCrop } from "@/engine/render";
import type { LibraryItem } from "@/features/media-library";
import { cn } from "@/lib/utils";
import { getMediaBackend } from "@/platform/media";

import { applyPhotoTransform } from "../actions";
import { editOf } from "../project-store";
import { collageMediaStore, collageProjectStore, collageUi } from "../store";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const RATIOS = ["free", "1:1", "4:5", "3:4", "4:3", "16:9", "9:16"] as const;
type Ratio = (typeof RATIOS)[number];

const HANDLES: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

function CropBody({ id, item, onClose }: { id: string; item: LibraryItem; onClose: () => void }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<PhotoEdit>(() => editOf(collageProjectStore.getState(), id));
  const [ratio, setRatio] = useState<Ratio>("free");
  const [url, setUrl] = useState<string | undefined>(item.thumbUrl);
  const boxRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ hx: number; hy: number; move: boolean; x: number; y: number; start: typeof FULL_RECT } | null>(
    null,
  );

  // Foto inteira em boa resolução (a miniatura aparece enquanto carrega).
  useEffect(() => {
    let alive = true;
    void getMediaBackend().then((b) => alive && setUrl(b.mediaUrl(id)));
    return () => {
      alive = false;
    };
  }, [id]);

  const src = { width: item.meta?.width ?? 1, height: item.meta?.height ?? 1 };
  const oriented = orientedSize(src, draft);
  const crop = draft.crop ?? FULL_RECT;
  const odd = draft.rot % 2 === 1;
  const ratioValue = (r: Ratio) => {
    if (r === "free") return null;
    const [a, b] = r.split(":").map(Number) as [number, number];
    return a / b;
  };
  const pixelRatio = ratioValue(ratio);
  /** Proporção travada, em fração da foto orientada. */
  const k = pixelRatio === null ? null : (pixelRatio * oriented.height) / oriented.width;
  const setCrop = (c: typeof FULL_RECT) => setDraft((d) => ({ ...d, crop: c }));

  const pickRatio = (next: Ratio) => {
    setRatio(next);
    const r = ratioValue(next);
    if (r !== null) setCrop(cropForRatio(oriented, r, crop));
  };
  const transform = (op: (e: PhotoEdit) => PhotoEdit, turns: boolean) => {
    setDraft((d) => op(d));
    // Proporção travada não vale mais depois de girar (o corte girou junto): volta ao livre.
    if (turns) setRatio("free");
  };
  const rotL = (e: PhotoEdit) => rotateEdit(e, -1);
  const rotR = (e: PhotoEdit) => rotateEdit(e, 1);
  const flipH = (e: PhotoEdit) => flipEdit(e, "h");
  const flipV = (e: PhotoEdit) => flipEdit(e, "v");

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const handle = (e.target as HTMLElement).closest<HTMLElement>("[data-hx]");
    drag.current = {
      hx: Number(handle?.dataset.hx ?? 0),
      hy: Number(handle?.dataset.hy ?? 0),
      move: !handle,
      x: e.clientX,
      y: e.clientY,
      start: crop,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    const r = boxRef.current?.getBoundingClientRect();
    if (!d || !r || r.width <= 0 || r.height <= 0) return;
    const dx = (e.clientX - d.x) / r.width;
    const dy = (e.clientY - d.y) / r.height;
    if (d.move) {
      setCrop({ ...d.start, x: clamp(d.start.x + dx, 0, 1 - d.start.w), y: clamp(d.start.y + dy, 0, 1 - d.start.h) });
    } else {
      setCrop(resizeCrop(d.start, d.hx, d.hy, dx, dy, k, MIN_EDIT_CROP));
    }
  };
  const endDrag = () => (drag.current = null);

  /** Setas movem o corte; com Shift mudam o tamanho (canto inferior direito). */
  const onKeyDown = (e: KeyboardEvent) => {
    const dx = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    const dy = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0;
    if (!dx && !dy) return;
    e.preventDefault();
    const step = 0.01;
    if (e.shiftKey) setCrop(resizeCrop(crop, 1, 1, dx * step, k === null ? dy * step : 0, k, MIN_EDIT_CROP));
    else setCrop({ ...crop, x: clamp(crop.x + dx * step, 0, 1 - crop.w), y: clamp(crop.y + dy * step, 0, 1 - crop.h) });
  };

  const apply = () => {
    applyPhotoTransform(id, draft);
    onClose();
  };
  const reset = () => {
    setRatio("free");
    setDraft((d) => ({ ...d, rot: 0, flip: false, crop: undefined }));
  };
  const untouched = draft.rot === 0 && !draft.flip && isFullRect(draft.crop);
  const pct = (v: number) => `${v * 100}%`;
  const aspect = oriented.width / oriented.height;

  const tool = (label: string, icon: React.ReactNode, op: (e: PhotoEdit) => PhotoEdit, turns = false) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="outline" size="icon-sm" aria-label={label} onClick={() => transform(op, turns)}>
          {icon}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("collage.cropTitle")}</DialogTitle>
        <DialogDescription className="truncate">{item.name}</DialogDescription>
      </DialogHeader>

      {/* A folga em volta deixa as alças inteiras visíveis quando o corte encosta na borda. */}
      <div className="flex justify-center overflow-hidden rounded-lg bg-black p-3">
        <div
          ref={boxRef}
          className="relative touch-none select-none"
          style={{ aspectRatio: `${aspect}`, width: `min(100%, calc(50dvh * ${aspect}))` }}
        >
          {url && (
            <img
              src={url}
              alt=""
              draggable={false}
              onError={() => setUrl(item.thumbUrl)}
              className="pointer-events-none absolute top-1/2 left-1/2 block max-w-none object-fill"
              style={{
                width: odd ? `${(src.width / src.height) * 100}%` : "100%",
                height: odd ? `${(src.height / src.width) * 100}%` : "100%",
                transform: `translate(-50%, -50%) scaleX(${draft.flip ? -1 : 1}) rotate(${draft.rot * 90}deg)`,
              }}
            />
          )}

          <div
            role="group"
            tabIndex={0}
            aria-label={t("crop.area")}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={onKeyDown}
            className="absolute cursor-move shadow-[0_0_0_9999px_rgb(0_0_0/0.6)] ring-2 ring-white outline-none focus-visible:ring-primary"
            style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h) }}
          >
            <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/40" />
            <span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/40" />
            <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/40" />
            <span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/40" />
            {HANDLES.filter(([hx, hy]) => k === null || (hx !== 0 && hy !== 0)).map(([hx, hy]) => (
              <span
                key={`${hx}:${hy}`}
                data-hx={hx}
                data-hy={hy}
                className={cn(
                  "absolute flex size-8 -translate-1/2 items-center justify-center",
                  hx === 0 ? "cursor-ns-resize" : hy === 0 ? "cursor-ew-resize" : null,
                  hx !== 0 && hy !== 0 && (hx === hy ? "cursor-nwse-resize" : "cursor-nesw-resize"),
                )}
                style={{ left: pct((hx + 1) / 2), top: pct((hy + 1) / 2) }}
              >
                <span
                  className={cn(
                    "rounded-full bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.4)]",
                    hx === 0 ? "h-1.5 w-5" : hy === 0 ? "h-5 w-1.5" : "size-3",
                  )}
                />
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          {tool(t("collage.rotateLeft"), <RotateCcw />, rotL, true)}
          {tool(t("collage.rotateRight"), <RotateCw />, rotR, true)}
          {tool(t("collage.flipH"), <TrianglesCenterlineDashedVertical />, flipH)}
          {tool(t("collage.flipV"), <TrianglesCenterlineDashedHorizontal />, flipV)}
        </div>
        <span className="text-xs text-muted-foreground tabular-nums">
          {Math.round(oriented.width * crop.w)} × {Math.round(oriented.height * crop.h)} px
        </span>
      </div>
      <ToggleGroup
        type="single"
        variant="outline"
        size="sm"
        value={ratio}
        onValueChange={(v) => v && pickRatio(v as Ratio)}
        aria-label={t("crop.ratio")}
        className="flex flex-wrap"
      >
        {RATIOS.map((r) => (
          <ToggleGroupItem key={r} value={r} className="px-3 text-xs">
            {r === "free" ? t("crop.free") : r}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <p className="text-xs text-muted-foreground">{t("collage.cropHint")}</p>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" onClick={reset} disabled={untouched}>
          <Undo2 />
          {t("collage.cropReset")}
        </Button>
        <span className="flex-1" />
        <Button variant="outline" onClick={onClose}>
          {t("trim.cancel")}
        </Button>
        <Button onClick={apply}>{t("trim.apply")}</Button>
      </div>
    </>
  );
}

/** Cortar, girar e espelhar uma foto da colagem (vale na prévia e no export). */
export function CropPhotoDialog() {
  const id = useStore(collageUi, (s) => s.cropping);
  const item = useStore(collageMediaStore, (s) => (id ? s.items[id] : undefined));
  const open = !!id && !!item?.meta;
  const close = () => collageUi.setState({ cropping: null });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[calc(100dvh-1.5rem)] gap-3 overflow-y-auto sm:max-w-2xl">
        {open && item && id && <CropBody key={id} id={id} item={item} onClose={close} />}
      </DialogContent>
    </Dialog>
  );
}

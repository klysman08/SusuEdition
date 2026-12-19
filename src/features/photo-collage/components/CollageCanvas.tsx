import {
  ArrowLeftRight,
  BringToFront,
  Crop,
  TrianglesCenterlineDashedVertical,
  GripVertical,
  ImagePlus,
  Minus,
  Move,
  Plus,
  RotateCcw,
  RotateCw,
  SendToBack,
  SlidersHorizontal,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  backdropDecodeSize,
  buildScene,
  cellAt,
  collageGeometry,
  createCollageRenderer,
  DEFAULT_CROP,
  editDecodeSize,
  editedSize,
  FREE_SCALE,
  hasVisibleText,
  drawCollageTexts,
  MAX_ZOOM,
  panCrop,
  photoAt,
  previewSize,
  snapAngle,
  zoomCrop,
  type CellCrop,
  type CellRect,
  type CollageRenderer,
  type FreeItem,
  type PlacedPhoto,
  type SceneOverlay,
} from "@/engine/collage";
import { ImageCache } from "@/engine/decode/image-cache";
import { textBox } from "@/engine/render/text";
import type { Size } from "@/engine/types";
import { cn } from "@/lib/utils";
import { getMediaBackend, type MediaBackend } from "@/platform/media";

import {
  flipPhoto,
  freeItemOf,
  materializeFree,
  raisePhoto,
  removePhoto,
  restackPhoto,
  rotatePhoto,
  deleteCollageText,
} from "../actions";
import { useBackdropMedia, useCollageDesign, useCollagePhotos, useCollageUi } from "../hooks";
import { collageMediaStore, collageProjectStore, collageUi, selectPhoto, selectText } from "../store";

const LONG_PRESS_MS = 350;
const MOVE_SLOP = 6;

type Pt = { x: number; y: number };

type Gesture =
  | { kind: "idle" }
  | { kind: "outside" }
  | {
      /** Grade: dedo numa foto, ainda sem saber se é toque, mover (trocar) ou reposicionar. */
      kind: "press";
      id: string;
      slot: number;
      start: Pt;
      selected: boolean;
      timer: ReturnType<typeof setTimeout> | null;
    }
  | { kind: "pan"; id: string; slot: number; last: Pt }
  | { kind: "pinch"; id: string; startDist: number; startCrop: CellCrop; anchor: Pt }
  | { kind: "swap"; id: string }
  | { kind: "freeMove"; id: string; start: Pt; item: FreeItem; moved: boolean }
  | { kind: "freePinch"; id: string; item: FreeItem; startDist: number; startAngle: number; startMid: Pt }
  | { kind: "freeHandle"; id: string; item: FreeItem; center: Pt; startDist: number; startAngle: number }
  | { kind: "text"; id: string; start: Pt; origin: Pt; moved: boolean };

/** Tamanho em px CSS que cabe na largura disponível e na altura máxima. */
function fitBox(aspect: string, width: number, maxHeight: number): Size {
  const [rw, rh] = aspect.split(":").map(Number) as [number, number];
  const s = Math.min(width / rw, maxHeight / rh);
  return { width: Math.max(1, Math.floor(rw * s)), height: Math.max(1, Math.floor(rh * s)) };
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const angleOf = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x);
const DEG = 180 / Math.PI;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Prévia interativa da colagem.
 * Grade: arraste uma foto para outra célula para trocá-las (ou segure e arraste); toque
 * numa foto para selecioná-la — aí arrastar reposiciona e pinça/roda/slider dão zoom.
 * Estilo livre: arraste para mover, pinça gira e redimensiona, a alça do canto também.
 * Textos: arraste para posicionar, toque para editar.
 */
export function CollageCanvas({
  onAddPhotos,
  onOpenTool,
  fill = false,
}: {
  onAddPhotos: () => void;
  /** Abre o painel da foto ou do texto selecionado. */
  onOpenTool: (tool: "photo" | "text") => void;
  /** Ocupa a altura do contêiner (palco do editor) em vez de 62% da janela. */
  fill?: boolean;
}) {
  const { t } = useTranslation();
  const design = useCollageDesign();
  const photos = useCollagePhotos();
  const bd = useBackdropMedia();
  const items = useStore(collageMediaStore, (s) => s.items);
  const pendingCount = useStore(collageMediaStore, (s) => s.progress.total - s.progress.done);
  const selected = useCollageUi((s) => s.selected);
  const selectedText = useCollageUi((s) => s.selectedText);
  const swapFrom = useCollageUi((s) => s.swapFrom);

  /** Elemento medido: muda quando a prévia troca entre "sem fotos" e a colagem. */
  const [wrapEl, wrapRef] = useState<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [avail, setAvail] = useState<Size>({ width: 0, height: 0 });
  const [dragging, setDragging] = useState<{ id: string; x: number; y: number; over: number | null } | null>(null);

  // Área disponível: largura do contêiner e altura limitada pela janela.
  useLayoutEffect(() => {
    const el = wrapEl;
    if (!el) return;
    const update = () =>
      setAvail({
        width: el.clientWidth,
        height: fill ? Math.max(120, el.clientHeight) : Math.max(240, Math.round(window.innerHeight * 0.62)),
      });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [fill, wrapEl]);

  const css = fitBox(design.aspect, avail.width, avail.height);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const size = useMemo(
    () => previewSize(design.aspect, { width: css.width * dpr, height: css.height * dpr }),
    [design.aspect, css.width, css.height, dpr],
  );
  const geo = useMemo(() => collageGeometry(design, photos, size), [design, photos, size]);
  const free = geo.mode === "free";
  const toCss = css.width / size.width;

  // ---- textos -------------------------------------------------------------
  const measure = useMemo(() => document.createElement("canvas").getContext("2d"), []);
  /** Camada dos textos (canvas 2D do tamanho da prévia) que o renderizador põe por cima. */
  const textCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<SceneOverlay | null>(null);
  const textBoxes = useMemo(
    () =>
      measure ? design.texts.filter((x) => x.text.trim()).map((x) => ({ id: x.id, ...textBox(measure, x, size) })) : [],
    [design.texts, measure, size],
  );
  useLayoutEffect(() => {
    if (!hasVisibleText(design.texts)) {
      textLayerRef.current = null;
      return;
    }
    const canvas = (textCanvasRef.current ??= document.createElement("canvas"));
    if (canvas.width !== size.width || canvas.height !== size.height) {
      canvas.width = size.width;
      canvas.height = size.height;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    drawCollageTexts(ctx, design.texts, size);
    textLayerRef.current = { source: canvas, version: (textLayerRef.current?.version ?? 0) + 1 };
  }, [design.texts, size]);

  // ---- renderização -------------------------------------------------------
  const rendererRef = useRef<CollageRenderer | null>(null);
  const cacheRef = useRef<ImageCache | null>(null);
  const backendRef = useRef<MediaBackend | null>(null);
  const frameRef = useRef(0);
  const latest = useRef({ geo, design, photos, items, size, bd });
  useLayoutEffect(() => {
    latest.current = { geo, design, photos, items, size, bd };
  });

  const draw = useCallback(() => {
    frameRef.current = 0;
    const renderer = rendererRef.current;
    const cache = cacheRef.current;
    const backend = backendRef.current;
    if (!renderer || !cache) return;
    const { geo, design, photos, items, size, bd } = latest.current;
    let backdrop = null;
    if (backend && bd && design.backdrop.id === bd.id) {
      const bmp = cache.get(
        { id: bd.id, url: backend.mediaUrl(bd.id), thumbUrl: bd.thumbUrl, size: bd.size },
        backdropDecodeSize(bd.size, size, design.backdrop.blur),
        false,
      );
      if (bmp) backdrop = { key: bd.id, source: bmp, size: bd.size };
    }
    renderer.render(
      buildScene(design, photos, geo, size, {
        photo: (photo, edit, need) => {
          if (!backend) return null;
          const bmp = cache.get(
            { id: photo.id, url: backend.mediaUrl(photo.id), thumbUrl: items[photo.id]?.thumbUrl, size: photo.size },
            editDecodeSize(photo.size, edit, need),
            true,
          );
          return bmp ? { key: photo.id, source: bmp } : null;
        },
        backdrop,
        overlay: textLayerRef.current,
        placeholder: "#d4d4d8",
      }),
    );
    renderer.retain(new Set([...photos.map((p) => p.id), ...(bd ? [bd.id] : [])]));
  }, []);

  const schedule = useCallback(() => {
    if (!frameRef.current) frameRef.current = requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      rendererRef.current = createCollageRenderer(canvas);
    } catch {
      rendererRef.current = null;
    }
    cacheRef.current = new ImageCache(schedule, 160 * 1024 * 1024, 3);
    let alive = true;
    void getMediaBackend().then((b) => {
      if (!alive) return;
      backendRef.current = b;
      schedule();
    });
    return () => {
      alive = false;
      cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
      cacheRef.current?.dispose();
      rendererRef.current?.dispose();
      rendererRef.current = null;
      cacheRef.current = null;
    };
    // O canvas só existe quando há fotos.
  }, [schedule, photos.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(schedule, [schedule, geo, design, items, size, bd]);

  // Seleção some se a foto/texto sair da colagem.
  const ids = useMemo(() => new Set(photos.map((p) => p.id)), [photos]);
  const sel = selected && ids.has(selected) ? selected : null;
  const from = swapFrom && ids.has(swapFrom) ? swapFrom : null;
  const selText = selectedText && design.texts.some((x) => x.id === selectedText) ? selectedText : null;

  // ---- interação ----------------------------------------------------------
  const gesture = useRef<Gesture>({ kind: "idle" });
  const pointers = useRef(new Map<number, Pt>());

  const toCanvas = (e: { clientX: number; clientY: number }): Pt => {
    const r = overlayRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * size.width, y: ((e.clientY - r.top) / r.height) * size.height };
  };
  const placedOf = (id: string): PlacedPhoto | null => geo.placed.find((p) => p.id === id) ?? null;
  const cellOf = (id: string): CellRect | null => {
    const p = placedOf(id);
    return p ? (geo.cells.find((c) => c.slot === p.slot) ?? null) : null;
  };
  const cropOf = (id: string) => collageProjectStore.getState().crops[id] ?? DEFAULT_CROP;
  const shownSize = (id: string) => {
    const photo = photos.find((p) => p.id === id)!;
    return editedSize(photo.size, collageProjectStore.getState().edits[id]);
  };
  const setFree = (id: string, item: FreeItem) => collageProjectStore.getState().setFree(id, item);

  const applyCrop = (id: string, next: (cell: CellRect, crop: CellCrop) => CellCrop) => {
    const cell = cellOf(id);
    if (!cell) return;
    collageProjectStore.getState().setCrop(id, next(cell, cropOf(id)));
  };
  const zoomTo = (id: string, zoom: number, anchor?: Pt) =>
    applyCrop(id, (cell, crop) => zoomCrop(shownSize(id), { width: cell.w, height: cell.h }, crop, zoom, anchor));
  const scaleTo = (id: string, scale: number) => {
    materializeFree();
    const item = freeItemOf(id);
    if (item) setFree(id, { ...item, scale });
  };
  const doSwap = (a: string, b: string) => {
    collageMediaStore.getState().swap(a, b);
    collageUi.setState({ swapFrom: null });
  };
  const endGesture = () => {
    const g = gesture.current;
    if (g.kind === "press" && g.timer) clearTimeout(g.timer);
    gesture.current = { kind: "idle" };
    setDragging(null);
  };
  const startSwap = (id: string, slot: number, e: { clientX: number; clientY: number }) => {
    gesture.current = { kind: "swap", id };
    setDragging({ id, x: e.clientX, y: e.clientY, over: slot });
    navigator.vibrate?.(12);
  };
  const startFreePinch = (id: string) => {
    const [a, b] = [...pointers.current.values()] as [Pt, Pt];
    const item = raisePhoto(id);
    if (!item) return;
    gesture.current = {
      kind: "freePinch",
      id,
      item,
      startDist: Math.max(1, dist(a, b)),
      startAngle: angleOf(a, b),
      startMid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const pt = toCanvas(e);
    pointers.current.set(e.pointerId, pt);
    try {
      overlayRef.current?.setPointerCapture(e.pointerId);
    } catch {
      // Ponteiro já liberado (ou sintético): segue sem captura.
    }
    overlayRef.current?.focus({ preventScroll: true });
    const g = gesture.current;

    // Segundo dedo: pinça na foto do primeiro.
    if (pointers.current.size === 2) {
      if (g.kind === "press" && g.timer) clearTimeout(g.timer);
      if ((g.kind === "press" || g.kind === "pan") && !free) {
        const [a, b] = [...pointers.current.values()] as [Pt, Pt];
        const cell = cellOf(g.id);
        if (!cell) return;
        selectPhoto(g.id);
        gesture.current = {
          kind: "pinch",
          id: g.id,
          startDist: Math.max(1, dist(a, b)),
          startCrop: cropOf(g.id),
          anchor: { x: ((a.x + b.x) / 2 - cell.x) / cell.w, y: ((a.y + b.y) / 2 - cell.y) / cell.h },
        };
      } else if (g.kind === "freeMove") startFreePinch(g.id);
      return;
    }
    if (pointers.current.size > 1) return;

    const target = e.target as HTMLElement;
    const textId = target.closest<HTMLElement>("[data-text-id]")?.dataset.textId;
    if (textId) {
      const text = collageProjectStore.getState().texts.find((x) => x.id === textId);
      if (text)
        gesture.current = { kind: "text", id: textId, start: pt, origin: { x: text.x, y: text.y }, moved: false };
      return;
    }
    if (target.closest("[data-handle]") && sel && free) {
      const item = raisePhoto(sel);
      const p = placedOf(sel);
      if (item && p) {
        const center = { x: p.cx, y: p.cy };
        gesture.current = {
          kind: "freeHandle",
          id: sel,
          item,
          center,
          startDist: Math.max(1, dist(center, pt)),
          startAngle: angleOf(center, pt),
        };
      }
      return;
    }
    if (target.closest("[data-grip]") && sel && !free) {
      const p = placedOf(sel);
      if (p) startSwap(sel, p.slot, e);
      return;
    }

    const hit = photoAt(geo, pt.x, pt.y);
    if (!hit) {
      gesture.current = { kind: "outside" };
      return;
    }
    if (free) {
      selectPhoto(hit.id);
      const item = freeItemOf(hit.id);
      if (item) gesture.current = { kind: "freeMove", id: hit.id, start: pt, item, moved: false };
      return;
    }
    const timer = setTimeout(() => {
      const cur = gesture.current;
      if (cur.kind === "press" && cur.id === hit.id) startSwap(hit.id, hit.slot, e);
    }, LONG_PRESS_MS);
    gesture.current = { kind: "press", id: hit.id, slot: hit.slot, start: pt, selected: hit.id === sel, timer };
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    const pt = toCanvas(e);
    pointers.current.set(e.pointerId, pt);
    const g = gesture.current;

    switch (g.kind) {
      case "pinch": {
        const pts = [...pointers.current.values()];
        if (pts.length < 2) return;
        const [a, b] = pts as [Pt, Pt];
        const cell = cellOf(g.id);
        if (!cell) return;
        collageProjectStore
          .getState()
          .setCrop(
            g.id,
            zoomCrop(
              shownSize(g.id),
              { width: cell.w, height: cell.h },
              g.startCrop,
              (g.startCrop.zoom * dist(a, b)) / g.startDist,
              g.anchor,
            ),
          );
        return;
      }
      case "swap": {
        const over = cellAt(geo.cells, pt.x, pt.y);
        setDragging({ id: g.id, x: e.clientX, y: e.clientY, over: over?.slot ?? null });
        return;
      }
      case "press": {
        if (dist(pt, g.start) <= MOVE_SLOP * dpr) return;
        if (g.timer) clearTimeout(g.timer);
        // Foto selecionada: arrastar reposiciona dentro da célula. Senão: leva a foto para outra célula.
        if (g.selected) gesture.current = { kind: "pan", id: g.id, slot: g.slot, last: g.start };
        else {
          startSwap(g.id, g.slot, e);
          return;
        }
        break;
      }
      case "freeMove": {
        if (!g.moved && dist(pt, g.start) <= MOVE_SLOP * dpr) return;
        if (!g.moved) {
          // A foto arrastada vem para a frente, para não sumir atrás das outras.
          const raised = raisePhoto(g.id);
          if (raised) g.item = { ...g.item, z: raised.z };
        }
        g.moved = true;
        setFree(g.id, {
          ...g.item,
          x: clamp01(g.item.x + (pt.x - g.start.x) / size.width),
          y: clamp01(g.item.y + (pt.y - g.start.y) / size.height),
        });
        return;
      }
      case "freePinch": {
        const pts = [...pointers.current.values()];
        if (pts.length < 2) return;
        const [a, b] = pts as [Pt, Pt];
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        setFree(g.id, {
          ...g.item,
          x: clamp01(g.item.x + (mid.x - g.startMid.x) / size.width),
          y: clamp01(g.item.y + (mid.y - g.startMid.y) / size.height),
          scale: (g.item.scale * dist(a, b)) / g.startDist,
          rot: snapAngle(g.item.rot + (angleOf(a, b) - g.startAngle) * DEG),
        });
        return;
      }
      case "freeHandle": {
        setFree(g.id, {
          ...g.item,
          scale: (g.item.scale * Math.max(1, dist(g.center, pt))) / g.startDist,
          rot: snapAngle(g.item.rot + (angleOf(g.center, pt) - g.startAngle) * DEG),
        });
        return;
      }
      case "text": {
        if (!g.moved && dist(pt, g.start) <= MOVE_SLOP * dpr) return;
        g.moved = true;
        collageProjectStore.getState().patchText(g.id, {
          x: clamp01(g.origin.x + (pt.x - g.start.x) / size.width),
          y: clamp01(g.origin.y + (pt.y - g.start.y) / size.height),
        });
        return;
      }
    }
    const cur = gesture.current;
    if (cur.kind === "pan") {
      const dx = pt.x - cur.last.x;
      const dy = pt.y - cur.last.y;
      cur.last = pt;
      applyCrop(cur.id, (cell, crop) => panCrop(shownSize(cur.id), { width: cell.w, height: cell.h }, crop, dx, dy));
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (g.kind === "pinch" || g.kind === "freePinch") {
      // Continua com o dedo que ficou, sem "pular" a foto.
      if (pointers.current.size === 1) {
        const [p] = [...pointers.current.values()] as [Pt];
        if (g.kind === "pinch") gesture.current = { kind: "pan", id: g.id, slot: -1, last: p };
        else {
          const item = freeItemOf(g.id);
          gesture.current = item ? { kind: "freeMove", id: g.id, start: p, item, moved: true } : { kind: "idle" };
        }
      } else endGesture();
      return;
    }
    if (pointers.current.size > 0) return;

    if (g.kind === "swap") {
      const pt = toCanvas(e);
      const target = cellAt(geo.cells, pt.x, pt.y);
      const other = target ? geo.placed.find((p) => p.slot === target.slot)?.id : undefined;
      if (other && other !== g.id) doSwap(g.id, other);
    } else if (g.kind === "press") {
      if (from && from !== g.id) {
        doSwap(from, g.id);
        selectPhoto(from);
      } else selectPhoto(g.id);
    } else if (g.kind === "text" && !g.moved) {
      selectText(g.id);
      onOpenTool("text");
    } else if (g.kind === "text") {
      selectText(g.id);
    } else if (g.kind === "outside") {
      selectPhoto(null);
      selectText(null);
    }
    endGesture();
  };

  const onPointerCancel = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) endGesture();
  };

  // Roda do mouse: zoom (grade) ou tamanho/giro com Shift (estilo livre) na foto selecionada.
  useEffect(() => {
    const el = overlayRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!sel) return;
      const r = el.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * size.width;
      const y = ((e.clientY - r.top) / r.height) * size.height;
      if (photoAt(geo, x, y)?.id !== sel) return;
      e.preventDefault();
      if (free) {
        materializeFree();
        const item = freeItemOf(sel);
        if (!item) return;
        if (e.shiftKey) setFree(sel, { ...item, rot: snapAngle(item.rot + Math.sign(e.deltaY) * 3, 1.5) });
        else setFree(sel, { ...item, scale: item.scale * Math.exp(-e.deltaY * 0.0015) });
        return;
      }
      const cell = cellOf(sel);
      if (!cell) return;
      zoomTo(sel, cropOf(sel).zoom * Math.exp(-e.deltaY * 0.0015), {
        x: (x - cell.x) / cell.w,
        y: (y - cell.y) / cell.h,
      });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  });

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      selectPhoto(null);
      selectText(null);
      return;
    }
    const move = (dx: number, dy: number) => ({ dx, dy });
    const arrows: Record<string, { dx: number; dy: number }> = {
      ArrowLeft: move(-1, 0),
      ArrowRight: move(1, 0),
      ArrowUp: move(0, -1),
      ArrowDown: move(0, 1),
    };
    const arrow = arrows[e.key];
    if (selText) {
      const text = design.texts.find((x) => x.id === selText);
      if (arrow && text) {
        e.preventDefault();
        collageProjectStore
          .getState()
          .patchText(selText, { x: clamp01(text.x + arrow.dx * 0.01), y: clamp01(text.y + arrow.dy * 0.01) });
      } else if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        deleteCollageText(selText);
      }
      return;
    }
    if (!sel) return;
    let run: (() => void) | undefined;
    if (free) {
      const item = freeItemOf(sel);
      if (!item) return;
      const put = (patch: Partial<FreeItem>) => {
        materializeFree();
        setFree(sel, { ...item, ...patch });
      };
      if (arrow) run = () => put({ x: clamp01(item.x + arrow.dx * 0.01), y: clamp01(item.y + arrow.dy * 0.01) });
      else
        run = (
          {
            "+": () => put({ scale: item.scale * 1.1 }),
            "=": () => put({ scale: item.scale * 1.1 }),
            "-": () => put({ scale: item.scale / 1.1 }),
            "[": () => put({ rot: item.rot - 5 }),
            "]": () => put({ rot: item.rot + 5 }),
          } as Record<string, () => void>
        )[e.key];
    } else {
      const cell = cellOf(sel);
      if (!cell) return;
      const step = Math.max(cell.w, cell.h) * 0.04;
      if (arrow)
        run = () =>
          applyCrop(sel, (c, crop) =>
            panCrop(shownSize(sel), { width: c.w, height: c.h }, crop, -arrow.dx * step, -arrow.dy * step),
          );
      else
        run = (
          {
            "+": () => zoomTo(sel, cropOf(sel).zoom * 1.15),
            "=": () => zoomTo(sel, cropOf(sel).zoom * 1.15),
            "-": () => zoomTo(sel, cropOf(sel).zoom / 1.15),
            "0": () => collageProjectStore.getState().setCrop(sel, null),
          } as Record<string, () => void>
        )[e.key];
    }
    if (run) {
      e.preventDefault();
      run();
    }
  };

  // ---- UI -----------------------------------------------------------------
  if (photos.length === 0) {
    return (
      <div ref={wrapRef} className={cn("w-full", fill && "flex min-h-0 flex-1 items-center justify-center")}>
        <div
          className="mx-auto flex flex-col items-center justify-center gap-4 rounded-xl border-2 border-dashed p-6 text-center"
          style={{ width: css.width || "100%", height: css.height || 320 }}
        >
          <span className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
            <ImagePlus className="size-6" aria-hidden />
          </span>
          <p className="max-w-56 text-sm text-muted-foreground">
            {pendingCount > 0 ? t("collage.loadingPhotos") : t("collage.emptyPreview")}
          </p>
          {pendingCount === 0 && (
            <Button onClick={onAddPhotos}>
              <ImagePlus />
              {t("mediaLibrary.addPhotos")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  const selCell = sel && !free ? cellOf(sel) : null;
  const selPlaced = sel && free ? placedOf(sel) : null;
  const fromCell = from && !free ? cellOf(from) : null;
  const dragCell = dragging ? cellOf(dragging.id) : null;
  const overCell = dragging?.over != null ? geo.cells.find((c) => c.slot === dragging.over) : null;
  const radiusCss = geo.radius * toCss;
  const box = (c: CellRect) => ({
    left: c.x * toCss,
    top: c.y * toCss,
    width: c.w * toCss,
    height: c.h * toCss,
    borderRadius: Math.min(radiusCss, (Math.min(c.w, c.h) * toCss) / 2),
  });
  // Miniatura que segue o dedo: mesma proporção da célula, até 120 px.
  const ghost = dragCell
    ? (() => {
        const k = 120 / Math.max(dragCell.w * toCss, dragCell.h * toCss, 1);
        const s = Math.min(1, k);
        return { width: dragCell.w * toCss * s, height: dragCell.h * toCss * s };
      })()
    : null;

  const canvasBox = (
    <div className="relative mx-auto" style={{ width: css.width, height: css.height }}>
      <canvas
        ref={canvasRef}
        width={size.width}
        height={size.height}
        className="absolute inset-0 size-full rounded-md shadow-sm ring-1 ring-border"
      />
      <div
        ref={overlayRef}
        role="application"
        aria-label={t(free ? "collage.canvasLabelFree" : "collage.canvasLabel")}
        tabIndex={0}
        className={cn(
          "absolute inset-0 touch-none rounded-md outline-none select-none focus-visible:ring-2 focus-visible:ring-ring",
          dragging ? "cursor-grabbing" : sel ? "cursor-move" : "cursor-pointer",
        )}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={onKeyDown}
      >
        {fromCell && (
          <div
            className="pointer-events-none absolute animate-pulse ring-2 ring-amber-400 ring-offset-0"
            style={box(fromCell)}
          />
        )}
        {dragCell && <div className="pointer-events-none absolute bg-black/45" style={box(dragCell)} />}
        {selCell && !dragging && (
          <div
            className="pointer-events-none absolute shadow-[0_0_0_9999px_rgb(0_0_0/0.12)] ring-2 ring-primary"
            style={box(selCell)}
          >
            <span
              data-grip
              title={t("collage.moveHint")}
              className="pointer-events-auto absolute top-1.5 left-1.5 flex size-8 cursor-grab items-center justify-center rounded-full bg-background/90 text-foreground shadow-md ring-1 ring-border active:cursor-grabbing"
            >
              <GripVertical className="size-4" aria-hidden />
            </span>
          </div>
        )}
        {overCell && dragging && overCell.slot !== dragCell?.slot && (
          <div
            className="pointer-events-none absolute flex items-center justify-center bg-primary/25 ring-2 ring-primary"
            style={box(overCell)}
          >
            <span className="flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg">
              <ArrowLeftRight className="size-4" aria-hidden />
            </span>
          </div>
        )}
        {selPlaced && (
          <div
            className="pointer-events-none absolute ring-2 ring-primary"
            style={{
              left: selPlaced.cx * toCss,
              top: selPlaced.cy * toCss,
              width: (selPlaced.hw + geo.border) * 2 * toCss,
              height: (selPlaced.hh + geo.border) * 2 * toCss,
              transform: `translate(-50%, -50%) rotate(${selPlaced.angle}rad)`,
              borderRadius: Math.min(radiusCss, Math.min(selPlaced.hw, selPlaced.hh) * toCss),
            }}
          >
            <span
              data-handle
              title={t("collage.handleHint")}
              className="pointer-events-auto absolute -right-4 -bottom-4 flex size-8 cursor-grab items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-2 ring-background"
            >
              <RotateCw className="size-4" aria-hidden />
            </span>
          </div>
        )}
        {textBoxes.map((b) => (
          <div
            key={b.id}
            data-text-id={b.id}
            className={cn(
              "absolute cursor-grab rounded-sm active:cursor-grabbing",
              b.id === selText
                ? "ring-2 ring-primary ring-offset-1 ring-offset-transparent"
                : "hover:ring-1 hover:ring-white/70",
            )}
            style={{ left: b.x * toCss, top: b.y * toCss, width: b.w * toCss, height: b.h * toCss }}
          />
        ))}
      </div>
      {dragging && ghost && items[dragging.id]?.thumbUrl && (
        <img
          src={items[dragging.id]!.thumbUrl}
          alt=""
          className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-1/2 rotate-2 rounded-lg object-cover opacity-90 shadow-2xl ring-2 ring-primary"
          style={{ left: dragging.x, top: dragging.y, width: ghost.width, height: ghost.height }}
        />
      )}
    </div>
  );

  const controls = sel ? (
    <PhotoBar
      id={sel}
      free={free}
      swapping={from === sel}
      onEdit={() => onOpenTool("photo")}
      zoomTo={zoomTo}
      scaleTo={scaleTo}
    />
  ) : selText ? (
    <Bar>
      <span className="flex min-w-0 flex-1 items-center gap-2 px-2 text-sm">
        <Type className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="truncate">{design.texts.find((x) => x.id === selText)?.text}</span>
      </span>
      <Button variant="secondary" size="sm" onClick={() => onOpenTool("text")}>
        <SlidersHorizontal />
        {t("collage.editText")}
      </Button>
      <IconAction label={t("text.delete")} onClick={() => deleteCollageText(selText)}>
        <Trash2 />
      </IconAction>
      <IconAction label={t("collage.deselect")} onClick={() => selectText(null)}>
        <X />
      </IconAction>
    </Bar>
  ) : (
    <p className="flex items-center justify-center gap-1.5 px-2 text-center text-xs text-muted-foreground">
      <Move className="size-3.5 shrink-0" aria-hidden />
      {t(free ? "collage.freeHint" : "collage.hint")}
    </p>
  );

  if (fill) {
    return (
      <div className="flex min-h-0 w-full flex-1 flex-col gap-2">
        {/* Área medida sem depender do conteúdo: o quadro fica por cima, centralizado. */}
        <div ref={wrapRef} className="relative min-h-0 flex-1">
          <div className="absolute inset-0 flex items-center justify-center">{canvasBox}</div>
        </div>
        <div className="min-h-9 shrink-0">{controls}</div>
      </div>
    );
  }

  return (
    <div ref={wrapRef} className="w-full space-y-3">
      {canvasBox}
      {controls}
    </div>
  );
}

function Bar({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-wrap items-center justify-center gap-1 rounded-xl border bg-card p-1.5">
      {children}
    </div>
  );
}

function IconAction({
  label,
  onClick,
  children,
  pressed,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  pressed?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={pressed ? "secondary" : "ghost"}
          size="icon-sm"
          aria-label={label}
          aria-pressed={pressed}
          onClick={onClick}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Ações rápidas da foto selecionada (o painel "Foto" tem tudo). */
function PhotoBar({
  id,
  free,
  swapping,
  onEdit,
  zoomTo,
  scaleTo,
}: {
  id: string;
  free: boolean;
  swapping: boolean;
  onEdit: () => void;
  zoomTo: (id: string, zoom: number) => void;
  scaleTo: (id: string, scale: number) => void;
}) {
  const { t } = useTranslation();
  const zoom = useStore(collageProjectStore, (s) => (s.crops[id] ?? DEFAULT_CROP).zoom);
  // Assina as posições para o slider acompanhar a pinça e a alça.
  useStore(collageProjectStore, (s) => s.free[id]);
  const scale = free ? (freeItemOf(id)?.scale ?? 0.5) : 1;

  const slider = free ? (
    <>
      <IconAction label={t("collage.smaller")} onClick={() => scaleTo(id, scale / 1.15)}>
        <Minus />
      </IconAction>
      <Slider
        aria-label={t("collage.size")}
        min={FREE_SCALE.min}
        max={FREE_SCALE.max}
        step={0.005}
        value={[scale]}
        onValueChange={([v]) => v !== undefined && scaleTo(id, v)}
        className="flex-1"
      />
      <IconAction label={t("collage.bigger")} onClick={() => scaleTo(id, scale * 1.15)}>
        <Plus />
      </IconAction>
    </>
  ) : (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("collage.zoomOut")}
        onClick={() => zoomTo(id, zoom / 1.25)}
        disabled={zoom <= 1.001}
      >
        <ZoomOut />
      </Button>
      <Slider
        aria-label={t("collage.zoom")}
        min={1}
        max={MAX_ZOOM}
        step={0.01}
        value={[zoom]}
        onValueChange={([v]) => v !== undefined && zoomTo(id, v)}
        className="flex-1"
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={t("collage.zoomIn")}
        onClick={() => zoomTo(id, zoom * 1.25)}
        disabled={zoom >= MAX_ZOOM - 0.001}
      >
        <ZoomIn />
      </Button>
    </>
  );

  return (
    <div className="mx-auto max-w-2xl rounded-xl border bg-card p-1.5">
      <div className="flex flex-wrap items-center justify-center gap-1">
        <div className="flex min-w-44 flex-1 items-center gap-1 px-1">{slider}</div>
        <div className="flex flex-wrap items-center justify-center gap-0.5">
          <IconAction label={t("collage.rotateRight")} onClick={() => rotatePhoto(id, 1)}>
            <RotateCw />
          </IconAction>
          <IconAction label={t("collage.flipH")} onClick={() => flipPhoto(id, "h")}>
            <TrianglesCenterlineDashedVertical />
          </IconAction>
          <IconAction label={t("collage.crop")} onClick={() => collageUi.setState({ cropping: id })}>
            <Crop />
          </IconAction>
          {free ? (
            <>
              <IconAction label={t("collage.bringFront")} onClick={() => restackPhoto(id, "front")}>
                <BringToFront />
              </IconAction>
              <IconAction label={t("collage.sendBack")} onClick={() => restackPhoto(id, "back")}>
                <SendToBack />
              </IconAction>
            </>
          ) : (
            <>
              <IconAction
                label={t("collage.swapHint")}
                pressed={swapping}
                onClick={() => collageUi.setState({ swapFrom: swapping ? null : id })}
              >
                <ArrowLeftRight />
              </IconAction>
              <IconAction
                label={t("collage.resetCrop")}
                onClick={() => collageProjectStore.getState().setCrop(id, null)}
              >
                <RotateCcw />
              </IconAction>
            </>
          )}
          <Button variant="secondary" size="sm" onClick={onEdit}>
            <SlidersHorizontal />
            {t("collage.editPhoto")}
          </Button>
          <IconAction label={t("collage.removePhoto")} onClick={() => removePhoto(id)}>
            <Trash2 />
          </IconAction>
          <IconAction label={t("collage.deselect")} onClick={() => selectPhoto(null)}>
            <X />
          </IconAction>
        </div>
      </div>
      {swapping && (
        <p className="px-2 pt-1 pb-0.5 text-xs text-amber-600 dark:text-amber-400">{t("collage.swapPick")}</p>
      )}
    </div>
  );
}

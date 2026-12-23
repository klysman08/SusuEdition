import {
  Aperture,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowRightToLine,
  ArrowUp,
  Ban,
  Blend,
  ChevronsDown,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUp,
  CircleDot,
  Columns3,
  Droplets,
  Flame,
  Grip,
  HeartPulse,
  LayoutGrid,
  Maximize2,
  Moon,
  Rocket,
  RotateCcw,
  RotateCw,
  Rows3,
  Shuffle,
  Tv,
  Vibrate,
  Zap,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";

import type { MotionKind, TransitionKind } from "@/engine/timeline";

/** Ícone de cada transição (seletor do painel "Ritmo" e ajustes da mídia). */
export const TRANSITION_ICONS: Record<TransitionKind, LucideIcon> = {
  fade: Blend,
  dipBlack: Moon,
  blur: Droplets,
  flash: Zap,
  punch: Maximize2,
  shake: Vibrate,
  bounce: CircleDot,
  whipLeft: ChevronsLeft,
  whipRight: ChevronsRight,
  whipUp: ChevronsUp,
  whipDown: ChevronsDown,
  spin: RotateCw,
  warp: Rocket,
  glitch: Tv,
  pixelate: Grip,
  wipe: ArrowRightToLine,
  iris: Aperture,
  burn: Flame,
  frameShift: Columns3,
  slices: Rows3,
  grid: LayoutGrid,
};

/** Ícone de cada movimento (painel "Ritmo" e ajustes da mídia). */
export const MOTION_ICONS: Record<MotionKind | "auto", LucideIcon> = {
  none: Ban,
  auto: Shuffle,
  zoomIn: ZoomIn,
  zoomOut: ZoomOut,
  panLeft: ArrowLeft,
  panRight: ArrowRight,
  panUp: ArrowUp,
  panDown: ArrowDown,
  punch: Zap,
  pulse: HeartPulse,
  tiltLeft: RotateCcw,
  tiltRight: RotateCw,
};

/** Mesmo conjunto de transições, em qualquer ordem? */
export function sameKinds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((k) => b.includes(k));
}

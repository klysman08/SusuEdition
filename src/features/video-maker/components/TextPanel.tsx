import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDownToLine,
  ArrowUpToLine,
  Bold,
  Copy,
  Crosshair,
  Plus,
  Trash2,
  Type,
} from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { LabeledValue, Section } from "@/components/common/Section";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  FONT_FAMILIES,
  TEXT_ANIMATIONS,
  TEXT_FONTS,
  TEXT_SIZE,
  TEXT_STYLES,
  textSpan,
  type TextAlign,
  type TextOverlay,
} from "@/engine/render/text";
import { formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";

import { useProject } from "../hooks";
import { videoProjectStore } from "../store";
import { addTextAt, clampSpan, deleteText, duplicateText, selectText, textUi } from "../text-actions";

const COLORS = ["#ffffff", "#000000", "#facc15", "#f43f5e", "#22d3ee", "#a3e635", "#a855f7"];
const ACCENTS = ["#000000", "#ffffff", "#f43f5e", "#2563eb", "#facc15"];
const QUICK_DURATIONS = [2, 3, 5];
const POSITIONS = [
  { id: "top", y: 0.15 },
  { id: "middle", y: 0.5 },
  { id: "bottom", y: 0.82 },
] as const;

const secs = (v: number) => `${v.toLocaleString(undefined, { maximumFractionDigits: 1 })} s`;

function Swatches({
  colors,
  value,
  onChange,
  label,
}: {
  colors: readonly string[];
  value: string;
  onChange: (c: string) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-2">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={c === value}
          aria-label={c}
          onClick={() => onChange(c)}
          className={cn(
            "size-7 rounded-full ring-1 ring-border transition-transform outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring",
            c === value && "ring-2 ring-primary ring-offset-2 ring-offset-card",
          )}
          style={{ background: c }}
        />
      ))}
      <label className="relative flex size-7 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] ring-1 ring-border">
        <span className="sr-only">{label}</span>
        <input
          type="color"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="absolute inset-0 cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}

/** Tempo do texto: o vídeo inteiro ou um intervalo, ajustável pelo cursor, por durações rápidas ou pelo slider. */
function TimingSection({
  text,
  durationSec,
  getTime,
  onSeek,
}: {
  text: TextOverlay;
  durationSec: number;
  getTime: () => number;
  onSeek: (t: number) => void;
}) {
  const { t } = useTranslation();
  const { patchText } = videoProjectStore.getState();
  const { start, end } = textSpan(text, durationSec);
  const setSpan = (a: number, b: number) => patchText(text.id, { ...clampSpan(a, b, durationSec), wholeVideo: false });

  return (
    <Section
      title={t("text.timeTitle")}
      action={
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">{t("text.wholeVideo")}</span>
          <Switch
            checked={text.wholeVideo}
            onCheckedChange={(on) =>
              on
                ? patchText(text.id, { wholeVideo: true })
                : patchText(text.id, { wholeVideo: false, ...clampSpan(text.startSec, text.endSec, durationSec) })
            }
          />
        </label>
      }
    >
      {text.wholeVideo ? (
        <p className="text-xs text-muted-foreground">{t("text.wholeVideoHint")}</p>
      ) : (
        <div className="space-y-4">
          <LabeledValue label={`${formatTime(start)} – ${formatTime(end)}`} value={secs(end - start)}>
            <Slider
              min={0}
              max={Math.max(0.1, durationSec)}
              step={0.1}
              minStepsBetweenThumbs={3}
              value={[start, end]}
              onValueChange={([a, b]) => {
                if (a === undefined || b === undefined) return;
                setSpan(a, b);
                onSeek(a !== start ? a : b);
              }}
              aria-label={t("text.timeTitle")}
            />
          </LabeledValue>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" size="sm" onClick={() => setSpan(getTime(), Math.max(end, getTime() + 0.3))}>
              <ArrowDownToLine className="-rotate-90" />
              {t("text.startHere")}
            </Button>
            <Button variant="outline" size="sm" onClick={() => setSpan(Math.min(start, getTime() - 0.3), getTime())}>
              <ArrowUpToLine className="rotate-90" />
              {t("text.endHere")}
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-muted-foreground">{t("text.duration")}</span>
            {QUICK_DURATIONS.map((d) => (
              <Button
                key={d}
                variant={Math.abs(end - start - d) < 0.05 ? "secondary" : "ghost"}
                size="sm"
                className="h-7 px-2.5 tabular-nums"
                disabled={d > durationSec}
                onClick={() => setSpan(start, start + d)}
              >
                {d} s
              </Button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{t("text.timelineHint")}</p>
        </div>
      )}
    </Section>
  );
}

/** Ferramenta "Texto": cria, escolhe e edita os textos sobre o vídeo. */
export function TextPanel({
  durationSec,
  getTime,
  onSeek,
}: {
  durationSec: number;
  getTime: () => number;
  onSeek: (t: number) => void;
}) {
  const { t } = useTranslation();
  const texts = useProject((s) => s.texts);
  const selectedId = useStore(textUi, (s) => s.selectedId);
  const text = texts.find((x) => x.id === selectedId) ?? null;
  const { patchText } = videoProjectStore.getState();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const focusNext = useRef(false);

  // Texto recém-criado: o campo já vem focado e com o texto padrão selecionado.
  useEffect(() => {
    if (focusNext.current && text && inputRef.current) {
      focusNext.current = false;
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [text]);

  const pick = (x: TextOverlay) => {
    selectText(x.id);
    const { start, end } = textSpan(x, durationSec);
    const now = getTime();
    if (now < start || now > end) onSeek(start);
  };

  const add = () => {
    focusNext.current = true;
    addTextAt(getTime(), durationSec, t("text.placeholder"));
  };

  const patch = (p: Partial<Omit<TextOverlay, "id">>) => text && patchText(text.id, p);

  return (
    <div className="space-y-3 sm:space-y-4">
      <Section
        title={t("text.listTitle")}
        description={texts.length === 0 ? t("text.empty") : undefined}
        action={
          <Button size="sm" onClick={add} disabled={durationSec <= 0}>
            <Plus />
            {t("text.add")}
          </Button>
        }
      >
        {texts.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {texts.map((x) => {
              const { start, end } = textSpan(x, durationSec);
              const active = x.id === selectedId;
              return (
                <li key={x.id} className="max-w-full min-w-0">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => pick(x)}
                    className={cn(
                      "flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                      active && "border-primary bg-primary/10 text-primary hover:bg-primary/15",
                    )}
                  >
                    <Type className="size-3.5 shrink-0" aria-hidden />
                    <span className="truncate font-medium">{x.text.trim() || t("text.untitled")}</span>
                    <span className="shrink-0 text-muted-foreground tabular-nums">
                      {x.wholeVideo ? t("text.allShort") : `${formatTime(start, false)}–${formatTime(end, false)}`}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <button
            type="button"
            onClick={add}
            disabled={durationSec <= 0}
            className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed py-6 text-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Type className="size-6" aria-hidden />
            {t("text.addFirst")}
          </button>
        )}
      </Section>

      {text && (
        <>
          <Section
            title={t("text.contentTitle")}
            action={
              <div className="flex gap-1">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("text.duplicate")}
                  title={t("text.duplicate")}
                  onClick={() => duplicateText(text, durationSec)}
                >
                  <Copy />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("text.delete")}
                  title={t("text.delete")}
                  onClick={() => deleteText(text.id)}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2 />
                </Button>
              </div>
            }
          >
            <textarea
              ref={inputRef}
              value={text.text}
              rows={2}
              maxLength={300}
              onChange={(e) => patch({ text: e.target.value })}
              aria-label={t("text.contentTitle")}
              placeholder={t("text.placeholder")}
              className="w-full resize-none rounded-md border border-input bg-transparent px-3 py-2 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
            />
          </Section>

          <TimingSection text={text} durationSec={durationSec} getTime={getTime} onSeek={onSeek} />

          <Section title={t("text.styleTitle")}>
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <div role="radiogroup" aria-label={t("text.font")} className="grid flex-1 grid-cols-5 gap-1.5">
                  {TEXT_FONTS.map((f) => (
                    <button
                      key={f}
                      type="button"
                      role="radio"
                      aria-checked={text.font === f}
                      title={t(`text.fonts.${f}`)}
                      onClick={() => patch({ font: f })}
                      className={cn(
                        "flex h-10 items-center justify-center rounded-md border text-lg outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                        text.font === f && "border-primary bg-primary/10 text-primary hover:bg-primary/15",
                      )}
                      style={{
                        fontFamily: FONT_FAMILIES[f],
                        fontWeight: f !== "display" && text.bold ? 700 : 400,
                      }}
                    >
                      Aa
                    </button>
                  ))}
                </div>
                <Button
                  variant={text.bold ? "secondary" : "outline"}
                  size="icon"
                  aria-pressed={text.bold}
                  aria-label={t("text.bold")}
                  title={t("text.bold")}
                  disabled={text.font === "display"}
                  onClick={() => patch({ bold: !text.bold })}
                >
                  <Bold />
                </Button>
              </div>

              <LabeledValue label={t("text.size")} value={`${Math.round(text.size * 1000) / 10}%`}>
                <Slider
                  min={TEXT_SIZE.min}
                  max={TEXT_SIZE.max}
                  step={0.005}
                  value={[text.size]}
                  onValueChange={([v]) => v !== undefined && patch({ size: v })}
                  aria-label={t("text.size")}
                />
              </LabeledValue>

              <div className="space-y-2">
                <p className="text-sm">{t("text.color")}</p>
                <Swatches
                  colors={COLORS}
                  value={text.color}
                  onChange={(c) => patch({ color: c })}
                  label={t("text.color")}
                />
              </div>

              <div className="space-y-2">
                <p className="text-sm">{t("text.effect")}</p>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={text.style}
                  onValueChange={(v) => v && patch({ style: v as TextOverlay["style"] })}
                  className="w-full"
                >
                  {TEXT_STYLES.map((s) => (
                    <ToggleGroupItem key={s} value={s} className="flex-1 px-2">
                      {t(`text.styles.${s}`)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                {text.style !== "plain" && (
                  <Swatches
                    colors={ACCENTS}
                    value={text.accent}
                    onChange={(c) => patch({ accent: c })}
                    label={t("text.accent")}
                  />
                )}
              </div>
            </div>
          </Section>

          <Section title={t("text.positionTitle")} description={t("text.dragHint")}>
            <div className="flex flex-wrap items-center gap-2">
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={POSITIONS.find((p) => Math.abs(p.y - text.y) < 0.02 && Math.abs(text.x - 0.5) < 0.02)?.id ?? ""}
                onValueChange={(v) => {
                  const p = POSITIONS.find((x) => x.id === v);
                  if (p) patch({ x: 0.5, y: p.y });
                }}
                className="flex-1"
              >
                {POSITIONS.map((p) => (
                  <ToggleGroupItem key={p.id} value={p.id} className="flex-1 px-2">
                    {t(`text.positions.${p.id}`)}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={text.align}
                onValueChange={(v) => v && patch({ align: v as TextAlign })}
                aria-label={t("text.align")}
              >
                <ToggleGroupItem value="left" aria-label={t("text.aligns.left")}>
                  <AlignLeft />
                </ToggleGroupItem>
                <ToggleGroupItem value="center" aria-label={t("text.aligns.center")}>
                  <AlignCenter />
                </ToggleGroupItem>
                <ToggleGroupItem value="right" aria-label={t("text.aligns.right")}>
                  <AlignRight />
                </ToggleGroupItem>
              </ToggleGroup>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
              <Crosshair className="size-3.5" aria-hidden />
              {Math.round(text.x * 100)}% · {Math.round(text.y * 100)}%
            </p>
          </Section>

          <Section title={t("text.animationTitle")}>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={text.animation}
              onValueChange={(v) => v && patch({ animation: v as TextOverlay["animation"] })}
              className="grid w-full grid-cols-3 sm:grid-cols-5"
            >
              {TEXT_ANIMATIONS.map((a) => (
                <ToggleGroupItem key={a} value={a} className="px-2">
                  {t(`text.animations.${a}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </Section>
        </>
      )}
    </div>
  );
}

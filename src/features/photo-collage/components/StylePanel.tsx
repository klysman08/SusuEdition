import { Ban, ImageUp, Loader2, RotateCcw } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useStore } from "zustand";

import { LabeledValue, Section } from "@/components/common/Section";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { DEFAULT_FRAME, isFreeLayout, MAX_FRAME_BORDER } from "@/engine/collage";
import { importMedia, removeMedia } from "@/features/media-library";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { getMediaBackend } from "@/platform/media";

import { useBackdropMedia, useCollage, useCollagePhotos } from "../hooks";
import { collageBackdropStore, collageMediaStore, collageProjectStore } from "../store";

const SWATCHES = ["#ffffff", "#f4f1ea", "#000000", "#18181b", "#f43f5e", "#a855f7", "#0ea5e9", "#22c55e", "#f59e0b"];
const FRAME_SWATCHES = ["#ffffff", "#f4f1ea", "#000000", "#18181b", "#f43f5e", "#a855f7", "#0ea5e9", "#f59e0b"];

function ColorSwatches({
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
  const { t } = useTranslation();
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap items-center gap-2">
      {colors.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-label={c}
          aria-checked={c === value}
          onClick={() => onChange(c)}
          className={cn(
            "size-8 rounded-full ring-1 ring-border transition-transform outline-none hover:scale-110 focus-visible:ring-2 focus-visible:ring-ring",
            c === value && "ring-2 ring-primary ring-offset-2 ring-offset-card",
          )}
          style={{ background: c }}
        />
      ))}
      <label
        className={cn(
          "relative flex size-8 cursor-pointer items-center justify-center overflow-hidden rounded-full bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)] ring-1 ring-border",
          !colors.includes(value) && "ring-2 ring-primary ring-offset-2 ring-offset-card",
        )}
      >
        <span className="sr-only">{t("format.customColor")}</span>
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

const px = (v: number) => `${Math.round(v)} px`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Grade: margem externa, espaçamento e cantos (RF-C4). */
function SpacingSection() {
  const { t } = useTranslation();
  const margin = useCollage((s) => s.margin);
  const spacing = useCollage((s) => s.spacing);
  const radius = useCollage((s) => s.radius);
  const { patch } = collageProjectStore.getState();
  const changed = margin !== 0 || spacing !== 0 || radius !== 0;
  return (
    <Section
      title={t("collage.spacingTitle")}
      description={t("collage.spacingDescription")}
      action={
        changed && (
          <Button variant="ghost" size="sm" onClick={() => patch({ margin: 0, spacing: 0, radius: 0 })}>
            <RotateCcw />
            {t("collage.reset")}
          </Button>
        )
      }
    >
      <div className="space-y-6">
        <LabeledValue label={t("collage.margin")} value={px(margin)}>
          <Slider min={0} max={120} step={1} value={[margin]} onValueChange={([v]) => patch({ margin: v ?? 0 })} />
        </LabeledValue>
        <LabeledValue label={t("collage.spacing")} value={px(spacing)}>
          <Slider min={0} max={80} step={1} value={[spacing]} onValueChange={([v]) => patch({ spacing: v ?? 0 })} />
        </LabeledValue>
        <LabeledValue label={t("collage.radius")} value={px(radius)}>
          <Slider min={0} max={120} step={1} value={[radius]} onValueChange={([v]) => patch({ radius: v ?? 0 })} />
        </LabeledValue>
      </div>
    </Section>
  );
}

/** Estilo livre: borda, cor da borda, cantos e sombra dos cartões. */
function FrameSection() {
  const { t } = useTranslation();
  const frame = useCollage((s) => s.frame);
  const radius = useCollage((s) => s.radius);
  const { patchFrame, patch } = collageProjectStore.getState();
  const changed =
    frame.border !== DEFAULT_FRAME.border ||
    frame.shadow !== DEFAULT_FRAME.shadow ||
    frame.color !== DEFAULT_FRAME.color ||
    radius !== 0;
  return (
    <Section
      title={t("collage.frameTitle")}
      description={t("collage.frameDescription")}
      action={
        changed && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              patchFrame(DEFAULT_FRAME);
              patch({ radius: 0 });
            }}
          >
            <RotateCcw />
            {t("collage.reset")}
          </Button>
        )
      }
    >
      <div className="space-y-6">
        <LabeledValue label={t("collage.border")} value={px(frame.border)}>
          <Slider
            min={0}
            max={MAX_FRAME_BORDER}
            step={1}
            value={[frame.border]}
            onValueChange={([v]) => patchFrame({ border: v ?? 0 })}
            aria-label={t("collage.border")}
          />
        </LabeledValue>
        {frame.border > 0 && (
          <div className="space-y-2.5">
            <p className="text-sm">{t("collage.borderColor")}</p>
            <ColorSwatches
              colors={FRAME_SWATCHES}
              value={frame.color}
              onChange={(c) => patchFrame({ color: c })}
              label={t("collage.borderColor")}
            />
          </div>
        )}
        <LabeledValue label={t("collage.radius")} value={px(radius)}>
          <Slider
            min={0}
            max={120}
            step={1}
            value={[radius]}
            onValueChange={([v]) => patch({ radius: v ?? 0 })}
            aria-label={t("collage.radius")}
          />
        </LabeledValue>
        <LabeledValue label={t("collage.shadow")} value={pct(frame.shadow)}>
          <Slider
            min={0}
            max={1}
            step={0.01}
            value={[frame.shadow]}
            onValueChange={([v]) => patchFrame({ shadow: v ?? 0 })}
            aria-label={t("collage.shadow")}
          />
        </LabeledValue>
      </div>
    </Section>
  );
}

/** Escolhe uma imagem de fundo: uma foto da colagem ou uma importada só para isso. */
async function importBackdrop(): Promise<void> {
  const backend = await getMediaBackend();
  const picked = await backend.pick({ imagesOnly: true });
  if (picked.length === 0) return;
  const store = collageBackdropStore;
  const before = [...store.getState().order];
  await removeMedia(store, before);
  const report = await importMedia(store, backend, picked.slice(0, 1), { imagesOnly: true });
  if (report.failed.length > 0) throw new Error(report.failed[0]!.error);
  const id = store.getState().order[0];
  if (id) collageProjectStore.getState().patchBackdrop({ id });
}

function BackgroundSection({ free }: { free: boolean }) {
  const { t } = useTranslation();
  const background = useCollage((s) => s.background);
  const backdrop = useCollage((s) => s.backdrop);
  const photos = useCollagePhotos();
  const items = useStore(collageMediaStore, (s) => s.items);
  const bdOrder = useStore(collageBackdropStore, (s) => s.order);
  const bdItems = useStore(collageBackdropStore, (s) => s.items);
  const imported = bdOrder.flatMap((id) => (bdItems[id] ? [bdItems[id]] : []));
  const current = useBackdropMedia();
  const [busy, setBusy] = useState(false);
  const { patch, patchBackdrop } = collageProjectStore.getState();

  const onImport = async () => {
    setBusy(true);
    try {
      await importBackdrop();
    } catch (err) {
      toast.error(t("collage.backdropImportFailed"), { description: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const tile = (id: string | null, content: React.ReactNode, label: string) => {
    const on = backdrop.id === id;
    return (
      <button
        key={id ?? "none"}
        type="button"
        role="radio"
        aria-checked={on}
        aria-label={label}
        title={label}
        onClick={() => patchBackdrop({ id })}
        className={cn(
          "relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
          on && "border-primary ring-2 ring-primary",
        )}
      >
        {content}
      </button>
    );
  };

  return (
    <Section
      title={t("collage.backgroundTitle")}
      description={t(free ? "collage.backgroundDescriptionFree" : "collage.backgroundDescription")}
    >
      <div className="space-y-5">
        <div className="space-y-2.5">
          <p className="text-sm">{t("collage.backgroundColor")}</p>
          <ColorSwatches
            colors={SWATCHES}
            value={background}
            onChange={(c) => patch({ background: c })}
            label={t("collage.backgroundColor")}
          />
        </div>

        <div className="space-y-2.5">
          <p className="text-sm">{t("collage.backdropTitle")}</p>
          <div role="radiogroup" aria-label={t("collage.backdropTitle")} className="flex gap-2 overflow-x-auto pb-1">
            {tile(null, <Ban className="size-5" aria-hidden />, t("collage.backdropNone"))}
            {imported.map((it) =>
              tile(
                it.id,
                it.thumbUrl ? (
                  <img src={it.thumbUrl} alt="" className="size-full object-cover" />
                ) : (
                  <Loader2 className="size-4 animate-spin" />
                ),
                it.name,
              ),
            )}
            <button
              type="button"
              onClick={() => void onImport()}
              disabled={busy}
              title={t("collage.backdropImport")}
              aria-label={t("collage.backdropImport")}
              className="flex size-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed text-[10px] text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="size-5 animate-spin" aria-hidden />
              ) : (
                <ImageUp className="size-5" aria-hidden />
              )}
              {t("collage.backdropImportShort")}
            </button>
            {photos.map((p) =>
              tile(
                p.id,
                items[p.id]?.thumbUrl ? (
                  <img src={items[p.id]!.thumbUrl} alt="" className="size-full object-cover" />
                ) : null,
                items[p.id]?.name ?? p.id,
              ),
            )}
          </div>
          <p className="text-xs text-muted-foreground">{t("collage.backdropHint")}</p>
        </div>

        {current && (
          <>
            <LabeledValue label={t("collage.backdropBlur")} value={pct(backdrop.blur)}>
              <Slider
                min={0}
                max={1}
                step={0.01}
                value={[backdrop.blur]}
                onValueChange={([v]) => patchBackdrop({ blur: v ?? 0 })}
                aria-label={t("collage.backdropBlur")}
              />
            </LabeledValue>
            <LabeledValue label={t("collage.backdropDim")} value={pct(backdrop.dim)}>
              <Slider
                min={0}
                max={1}
                step={0.01}
                value={[backdrop.dim]}
                onValueChange={([v]) => patchBackdrop({ dim: v ?? 0 })}
                aria-label={t("collage.backdropDim")}
              />
            </LabeledValue>
          </>
        )}
      </div>
    </Section>
  );
}

/** Ferramenta "Estilo": espaçamento (grade) ou moldura (estilo livre) e o fundo. */
export function StylePanel() {
  const free = useCollage((s) => isFreeLayout(s.layoutId));
  return (
    <div className="space-y-4">
      {free ? <FrameSection /> : <SpacingSection />}
      <BackgroundSection free={free} />
    </div>
  );
}

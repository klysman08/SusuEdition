import { Shuffle, Sparkles } from "lucide-react";
import { useMemo } from "react";
import { useTranslation } from "react-i18next";

import { Section } from "@/components/common/Section";
import { isFreeLayout, layoutCells, layoutsFor, previewSize } from "@/engine/collage";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { enterFreeLayout, materializeFree } from "../actions";
import { useCollage, useCollagePhotos } from "../hooks";
import { collageProjectStore } from "../store";

const THUMB = 64;

/** Ferramenta "Layout": forma da grade (templates conforme a quantidade de fotos). */
export function LayoutPanel() {
  const { t } = useTranslation();
  const aspect = useCollage((s) => s.aspect);
  const layoutId = useCollage((s) => s.layoutId);
  const photos = useCollagePhotos();
  const { patch } = collageProjectStore.getState();

  const thumbSize = useMemo(() => previewSize(aspect, { width: THUMB, height: THUMB }), [aspect]);
  const aspectsKey = photos.map((p) => (p.size.width / p.size.height).toFixed(3)).join(",");
  const templates = useMemo(() => {
    const aspects = aspectsKey ? aspectsKey.split(",").map(Number) : [];
    return layoutsFor(aspects.length > 0 ? aspects : [1, 1, 1, 1], thumbSize);
  }, [aspectsKey, thumbSize]);
  const layoutLabel = (id: string) => {
    const m = /^(rows|cols):(.+)$/.exec(id);
    if (m) return t(`collage.layouts.${m[1] as "rows"}`, { counts: m[2]!.split("-").join(" + ") });
    if (id.startsWith("feature-")) return t(`collage.layouts.${id as "feature-left"}`);
    return id === "grid" ? t("collage.layouts.grid") : t("collage.layouts.auto");
  };
  // O id escolhido pode não existir para a quantidade atual: o motor cai no "auto".
  const free = isFreeLayout(layoutId);
  const active = free ? layoutId : templates.some((tpl) => tpl.id === layoutId) ? layoutId : "auto";
  const reshuffle = () => {
    collageProjectStore.getState().resetFree();
    materializeFree();
  };

  return (
    <div className="space-y-4">
      <Section
        title={t("collage.layoutTitle")}
        description={
          photos.length === 0 ? t("collage.layoutEmpty") : t("collage.layoutDescription", { count: photos.length })
        }
      >
        <div
          role="radiogroup"
          aria-label={t("collage.layoutTitle")}
          className="grid grid-cols-4 gap-2 sm:grid-cols-6 lg:grid-cols-4"
        >
          <button
            type="button"
            role="radio"
            aria-checked={free}
            aria-label={t("collage.layouts.free")}
            title={t("collage.layouts.free")}
            onClick={enterFreeLayout}
            className={cn(
              "relative flex aspect-square items-center justify-center rounded-lg border p-1.5 transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
              free && "border-primary bg-primary/5 hover:bg-primary/10",
            )}
          >
            <span className="relative block" style={{ width: thumbSize.width, height: thumbSize.height }}>
              {[
                { l: 8, t: 14, w: 46, h: 34, r: -8 },
                { l: 44, t: 30, w: 40, h: 48, r: 7 },
                { l: 14, t: 56, w: 42, h: 30, r: 3 },
              ].map((c, i) => (
                <span
                  key={i}
                  className={cn(
                    "absolute rounded-[2px] shadow-sm ring-1 ring-background",
                    free ? "bg-primary/70" : "bg-muted-foreground/35",
                  )}
                  style={{
                    left: `${c.l}%`,
                    top: `${c.t}%`,
                    width: `${c.w}%`,
                    height: `${c.h}%`,
                    transform: `rotate(${c.r}deg)`,
                  }}
                />
              ))}
            </span>
          </button>
          {templates.map((tpl) => {
            const cells = layoutCells(tpl.node, thumbSize, { margin: 0, gap: 2 });
            const on = tpl.id === active;
            return (
              <button
                key={tpl.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={layoutLabel(tpl.id)}
                title={layoutLabel(tpl.id)}
                onClick={() => patch({ layoutId: tpl.id })}
                className={cn(
                  "relative flex aspect-square items-center justify-center rounded-lg border p-1.5 transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                  on && "border-primary bg-primary/5 hover:bg-primary/10",
                )}
              >
                <span className="relative block" style={{ width: thumbSize.width, height: thumbSize.height }}>
                  {cells.map((c) => (
                    <span
                      key={c.slot}
                      className={cn("absolute rounded-[2px]", on ? "bg-primary/70" : "bg-muted-foreground/35")}
                      style={{ left: c.x, top: c.y, width: c.w, height: c.h }}
                    />
                  ))}
                </span>
                {tpl.id === "auto" && (
                  <span className="absolute top-1 right-1 flex size-4 items-center justify-center rounded-full bg-background text-primary shadow-sm">
                    <Sparkles className="size-2.5" aria-hidden />
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {active === "auto" && photos.length > 1 && (
          <p className="mt-3 text-xs text-muted-foreground">{t("collage.layoutAutoHint")}</p>
        )}
        {free && (
          <div className="mt-3 space-y-2">
            <p className="text-xs text-muted-foreground">{t("collage.layoutFreeHint")}</p>
            <Button variant="outline" size="sm" onClick={reshuffle} disabled={photos.length === 0}>
              <Shuffle />
              {t("collage.reshuffle")}
            </Button>
          </div>
        )}
      </Section>
    </div>
  );
}

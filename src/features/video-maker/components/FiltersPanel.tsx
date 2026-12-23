import { RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { FilterControls } from "@/components/common/FilterControls";
import { LabeledValue, Section } from "@/components/common/Section";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { DEFAULT_VIDEO_EFFECTS, hasEffects, MAX_LETTERBOX, type VideoEffects } from "@/engine/render/effects";

import { useProject } from "../hooks";
import { videoMediaStore, videoMusicStore, videoProjectStore } from "../store";

const pct = (v: number) => `${Math.round(v * 100)}%`;

/** Efeitos que reagem às batidas da música e os que valem o tempo todo. */
const BEAT_EFFECTS = ["beatPulse", "beatFlash", "chroma"] as const;
const STILL_EFFECTS = ["grain", "letterbox"] as const;

/** Efeitos do vídeo inteiro: na batida (pulso, clarão, cores) e de cinema (grão, barras). */
function EffectsSection() {
  const { t } = useTranslation();
  const effects = useProject((s) => s.effects);
  const hasBeats = useStore(videoMusicStore, (s) => s.status === "ready" && (s.analysis?.beats.length ?? 0) > 0);
  const { patchEffects } = videoProjectStore.getState();

  const slider = (key: keyof VideoEffects) => {
    const max = key === "letterbox" ? MAX_LETTERBOX : 1;
    const value = effects[key];
    return (
      <LabeledValue label={t(`effects.${key}`)} value={value > 0 ? pct(value / max) : t("effects.off")}>
        <Slider
          min={0}
          max={max}
          step={max / 20}
          value={[value]}
          onValueChange={([v]) => v !== undefined && patchEffects({ [key]: v })}
          aria-label={t(`effects.${key}`)}
        />
      </LabeledValue>
    );
  };

  return (
    <Section
      title={t("effects.title")}
      description={t("effects.description")}
      action={
        hasEffects(effects) && (
          <Button variant="ghost" size="sm" onClick={() => patchEffects(DEFAULT_VIDEO_EFFECTS)}>
            <RotateCcw />
            {t("filters.reset")}
          </Button>
        )
      }
    >
      <div className="space-y-5">
        {BEAT_EFFECTS.map((key) => (
          <div key={key}>
            {slider(key)}
            <p className="mt-2 text-xs text-muted-foreground">
              {/* As cores separadas também aparecem sem batida, só que paradas. */}
              {t(hasBeats || key === "chroma" ? `effects.${key}Hint` : "effects.beatPulseNoMusic")}
            </p>
          </div>
        ))}
        {STILL_EFFECTS.map((key) => (
          <div key={key}>{slider(key)}</div>
        ))}
      </div>
    </Section>
  );
}

/** Ferramenta "Filtros": filtro de cor e efeitos para o vídeo inteiro (prévia e exportação). */
export function FiltersPanel() {
  const { t } = useTranslation();
  const filter = useProject((s) => s.filter);
  const { patchFilter, setFilterAdjust, resetFilter } = videoProjectStore.getState();
  // Miniaturas dos presets: a primeira mídia do projeto que já tem thumbnail.
  const sampleUrl = useStore(videoMediaStore, (s) => {
    for (const id of s.order) {
      const url = s.items[id]?.thumbUrl;
      if (url) return url;
    }
    return undefined;
  });

  return (
    <div className="@container space-y-3 sm:space-y-4">
      <FilterControls
        filter={filter}
        title={t("videoFilters.title")}
        description={t("videoFilters.description")}
        sampleUrl={sampleUrl}
        onPatch={patchFilter}
        onAdjust={setFilterAdjust}
        onReset={resetFilter}
      />
      <EffectsSection />
    </div>
  );
}

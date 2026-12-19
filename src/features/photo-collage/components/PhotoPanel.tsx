import {
  BringToFront,
  Crop,
  TrianglesCenterlineDashedVertical,
  TrianglesCenterlineDashedHorizontal,
  ImageIcon,
  RotateCcw,
  RotateCw,
  SendToBack,
  Trash2,
  Undo2,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { FilterControls } from "@/components/common/FilterControls";
import { LabeledValue, Section } from "@/components/common/Section";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { FREE_SCALE, isDefaultEdit, isFreeLayout, snapAngle } from "@/engine/collage";
import { DEFAULT_FILTER, type FilterSettings } from "@/engine/render";

import {
  flipPhoto,
  freeItemOf,
  materializeFree,
  removePhoto,
  resetPhoto,
  restackPhoto,
  rotatePhoto,
  setPhotoFilter,
} from "../actions";
import { useCollage, useCollageUi } from "../hooks";
import { collageMediaStore, collageProjectStore, collageUi } from "../store";

/** Ferramenta "Foto": tudo o que dá para ajustar na foto selecionada. */
export function PhotoPanel() {
  const { t } = useTranslation();
  const id = useCollageUi((s) => s.selected);
  const item = useStore(collageMediaStore, (s) => (id ? s.items[id] : undefined));
  const edit = useCollage((s) => (id ? s.edits[id] : undefined));
  const free = useCollage((s) => isFreeLayout(s.layoutId));
  const cellCrop = useCollage((s) => (id ? s.crops[id] : undefined));
  // Assina a posição para os sliders acompanharem os gestos na prévia.
  useCollage((s) => (id ? s.free[id] : undefined));

  if (!id || !item) {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
        <ImageIcon className="size-6" aria-hidden />
        {t("collage.photoEmpty")}
      </div>
    );
  }

  const filter = edit?.filter ?? DEFAULT_FILTER;
  const patchFilter = (patch: Partial<FilterSettings>) => setPhotoFilter(id, { ...filter, ...patch });
  const pos = free ? freeItemOf(id) : null;
  const putFree = (patch: { scale?: number; rot?: number }) => {
    materializeFree();
    const cur = freeItemOf(id);
    if (cur) collageProjectStore.getState().setFree(id, { ...cur, ...patch });
  };
  const changed = !isDefaultEdit(edit) || !!cellCrop;

  return (
    <div className="space-y-3 sm:space-y-4">
      <div className="flex items-center gap-3">
        {item.thumbUrl && (
          <img src={item.thumbUrl} alt="" className="size-12 shrink-0 rounded-md object-cover ring-1 ring-border" />
        )}
        <p className="min-w-0 flex-1 truncate text-sm font-medium">{item.name}</p>
        <Button variant="ghost" size="sm" onClick={() => resetPhoto(id)} disabled={!changed}>
          <Undo2 />
          {t("collage.resetPhoto")}
        </Button>
      </div>

      <Section title={t("collage.transformTitle")} description={t("collage.transformDescription")}>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
          <Button variant="outline" size="sm" onClick={() => rotatePhoto(id, -1)}>
            <RotateCcw />
            {t("collage.rotateLeft")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => rotatePhoto(id, 1)}>
            <RotateCw />
            {t("collage.rotateRight")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => flipPhoto(id, "h")}>
            <TrianglesCenterlineDashedVertical />
            {t("collage.flipH")}
          </Button>
          <Button variant="outline" size="sm" onClick={() => flipPhoto(id, "v")}>
            <TrianglesCenterlineDashedHorizontal />
            {t("collage.flipV")}
          </Button>
        </div>
        <Button className="mt-2 w-full" variant="secondary" onClick={() => collageUi.setState({ cropping: id })}>
          <Crop />
          {edit?.crop ? t("collage.cropEdit") : t("collage.crop")}
        </Button>
      </Section>

      {free && pos && (
        <Section title={t("collage.placementTitle")} description={t("collage.handleHint")}>
          <div className="space-y-5">
            <LabeledValue label={t("collage.size")} value={`${Math.round(pos.scale * 100)}%`}>
              <Slider
                min={FREE_SCALE.min}
                max={FREE_SCALE.max}
                step={0.005}
                value={[pos.scale]}
                onValueChange={([v]) => v !== undefined && putFree({ scale: v })}
                aria-label={t("collage.size")}
              />
            </LabeledValue>
            <LabeledValue label={t("collage.angle")} value={`${Math.round(pos.rot)}°`}>
              <Slider
                min={-180}
                max={180}
                step={1}
                value={[pos.rot]}
                onValueChange={([v]) => v !== undefined && putFree({ rot: snapAngle(v, 2) })}
                aria-label={t("collage.angle")}
              />
            </LabeledValue>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" size="sm" onClick={() => restackPhoto(id, "front")}>
                <BringToFront />
                {t("collage.bringFront")}
              </Button>
              <Button variant="outline" size="sm" onClick={() => restackPhoto(id, "back")}>
                <SendToBack />
                {t("collage.sendBack")}
              </Button>
            </div>
          </div>
        </Section>
      )}

      <div className="@container">
        <FilterControls
          filter={filter}
          title={t("collage.photoFilterTitle")}
          description={t("collage.photoFilterDescription")}
          sampleUrl={item.thumbUrl}
          onPatch={patchFilter}
          onAdjust={(key, value) => setPhotoFilter(id, { ...filter, adjust: { ...filter.adjust, [key]: value } })}
          onReset={() => setPhotoFilter(id, undefined)}
        />
      </div>

      <Button
        variant="ghost"
        className="w-full text-destructive hover:text-destructive"
        onClick={() => removePhoto(id)}
      >
        <Trash2 />
        {t("collage.removePhoto")}
      </Button>
    </div>
  );
}

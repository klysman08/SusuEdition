import { AlignCenter, AlignLeft, AlignRight, Copy, Crosshair, Plus, Trash2, Type } from "lucide-react";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { Section } from "@/components/common/Section";
import { TextStyleFields } from "@/components/common/TextStyleFields";
import { Button } from "@/components/ui/button";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { CollageText } from "@/engine/collage";
import type { TextAlign } from "@/engine/render/text";
import { cn } from "@/lib/utils";

import { addCollageText, deleteCollageText, duplicateCollageText } from "../actions";
import { useCollage, useCollageUi } from "../hooks";
import { collageProjectStore, selectText } from "../store";

const POSITIONS = [
  { id: "top", y: 0.12 },
  { id: "middle", y: 0.5 },
  { id: "bottom", y: 0.88 },
] as const;

/** Ferramenta "Texto": títulos e legendas por cima da colagem. */
export function TextPanel() {
  const { t } = useTranslation();
  const texts = useCollage((s) => s.texts);
  const selectedId = useCollageUi((s) => s.selectedText);
  const text = texts.find((x) => x.id === selectedId) ?? null;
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

  const add = () => {
    focusNext.current = true;
    addCollageText(t("text.placeholder"));
  };
  const patch = (p: Partial<Omit<CollageText, "id">>) => text && collageProjectStore.getState().patchText(text.id, p);

  return (
    <div className="space-y-3 sm:space-y-4">
      <Section
        title={t("text.listTitle")}
        description={texts.length === 0 ? t("collage.textEmpty") : undefined}
        action={
          <Button size="sm" onClick={add}>
            <Plus />
            {t("text.add")}
          </Button>
        }
      >
        {texts.length > 0 ? (
          <ul className="flex flex-wrap gap-1.5">
            {texts.map((x) => {
              const active = x.id === selectedId;
              return (
                <li key={x.id} className="max-w-full min-w-0">
                  <button
                    type="button"
                    aria-pressed={active}
                    onClick={() => selectText(x.id)}
                    className={cn(
                      "flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
                      active && "border-primary bg-primary/10 text-primary hover:bg-primary/15",
                    )}
                  >
                    <Type className="size-3.5 shrink-0" aria-hidden />
                    <span className="truncate font-medium">{x.text.trim() || t("text.untitled")}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <button
            type="button"
            onClick={add}
            className="flex w-full flex-col items-center gap-2 rounded-lg border border-dashed py-6 text-sm text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Type className="size-6" aria-hidden />
            {t("collage.textAddFirst")}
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
                  onClick={() => duplicateCollageText(text)}
                >
                  <Copy />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t("text.delete")}
                  title={t("text.delete")}
                  onClick={() => deleteCollageText(text.id)}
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

          <Section title={t("text.styleTitle")}>
            <TextStyleFields text={text} onPatch={patch} />
          </Section>

          <Section title={t("text.positionTitle")} description={t("collage.textDragHint")}>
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
        </>
      )}
    </div>
  );
}

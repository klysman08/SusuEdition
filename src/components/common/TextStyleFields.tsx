import { Bold } from "lucide-react";
import { useTranslation } from "react-i18next";

import { LabeledValue } from "@/components/common/Section";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { FONT_FAMILIES, TEXT_FONTS, TEXT_SIZE, TEXT_STYLES, type TextLook } from "@/engine/render/text";
import { cn } from "@/lib/utils";

const COLORS = ["#ffffff", "#000000", "#facc15", "#f43f5e", "#22d3ee", "#a3e635", "#a855f7"];
const ACCENTS = ["#000000", "#ffffff", "#f43f5e", "#2563eb", "#facc15"];

export function Swatches({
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

/** Fonte, negrito, tamanho, cor e destaque de um texto (vídeo e colagem). */
export function TextStyleFields({ text, onPatch }: { text: TextLook; onPatch: (patch: Partial<TextLook>) => void }) {
  const { t } = useTranslation();
  return (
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
              onClick={() => onPatch({ font: f })}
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
          onClick={() => onPatch({ bold: !text.bold })}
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
          onValueChange={([v]) => v !== undefined && onPatch({ size: v })}
          aria-label={t("text.size")}
        />
      </LabeledValue>

      <div className="space-y-2">
        <p className="text-sm">{t("text.color")}</p>
        <Swatches colors={COLORS} value={text.color} onChange={(c) => onPatch({ color: c })} label={t("text.color")} />
      </div>

      <div className="space-y-2">
        <p className="text-sm">{t("text.effect")}</p>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={text.style}
          onValueChange={(v) => v && onPatch({ style: v as TextLook["style"] })}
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
            onChange={(c) => onPatch({ accent: c })}
            label={t("text.accent")}
          />
        )}
      </div>
    </div>
  );
}

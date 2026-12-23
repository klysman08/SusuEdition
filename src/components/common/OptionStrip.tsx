import type { LucideIcon } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import { cn } from "@/lib/utils";

export interface StripOption<Id extends string> {
  id: Id;
  label: string;
  icon: LucideIcon;
}

/**
 * Opções lado a lado, com ícone e nome, numa tira que rola na horizontal: no lugar de uma
 * lista suspensa, mostra as escolhas de uma vez e aplica com um toque. A escolhida começa
 * visível.
 */
export function OptionStrip<Id extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly StripOption<Id>[];
  value: Id;
  onChange: (id: Id) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = ref.current;
    const on = strip?.querySelector<HTMLElement>("[aria-checked=true]");
    if (strip && on) strip.scrollLeft = on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2;
    // Só ao abrir: depois quem rola é a pessoa.
  }, []);
  return (
    <div className="space-y-2">
      <p className="text-sm">{label}</p>
      <div
        ref={ref}
        role="radiogroup"
        aria-label={label}
        className="relative -mx-4 flex gap-1.5 overflow-x-auto scroll-smooth px-4"
      >
        {options.map(({ id, label: name, icon: Icon }) => {
          const on = id === value;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => onChange(id)}
              className={cn(
                "flex min-h-15 w-19 shrink-0 flex-col items-center justify-center gap-1.5 rounded-lg border px-1 py-1.5 text-center text-[11px] leading-tight transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                on && "border-primary bg-primary/10 text-primary hover:bg-primary/15",
              )}
            >
              <Icon className={cn("size-4.5", !on && "text-muted-foreground")} aria-hidden />
              {name}
            </button>
          );
        })}
      </div>
    </div>
  );
}

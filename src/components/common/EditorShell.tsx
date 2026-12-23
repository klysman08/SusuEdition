/**
 * Esqueleto dos editores em tela cheia (Video Maker, Photo Collage): barra superior,
 * painel da ferramenta aberta e barra de ferramentas no rodapé. Os dois editores usam
 * as mesmas peças, então se comportam igual no desktop e no celular.
 */
import { AnimateIcon } from "@animate-ui/react/icons";
import { ArrowRight } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { Link } from "react-router";

import type { AnimatedIcon } from "@/app/navigation";
import { ArrowLeft } from "@/components/animate-ui/icons/arrow-left";
import { X } from "@/components/animate-ui/icons/x";
import { WindowControls } from "@/components/common/WindowControls";
import { Button } from "@/components/ui/button";
import { ScrollContainerContext } from "@/lib/scroll-container";
import { useBackClose } from "@/lib/use-back-close";
import { useDragDismiss } from "@/lib/use-drag-dismiss";
import { cn } from "@/lib/utils";
import { dragRegion } from "@/platform/window";

/**
 * Barra do editor. No Windows ela também é a alça da janela (o espaço vazio arrasta,
 * duplo clique maximiza) e termina nos controles da janela.
 */
export function EditorTopBar({ exitLabel, children }: { exitLabel: string; children?: ReactNode }) {
  const drag = dragRegion();
  return (
    <header {...drag} className="flex shrink-0 border-b bg-card pt-safe">
      <div {...drag} className="flex h-12 min-w-0 flex-1 items-center gap-1 pr-2 pl-1 sm:gap-1.5 sm:pr-3 md:pl-3">
        <AnimateIcon animateOnHover asChild>
          <Button asChild variant="ghost" size="icon" className="md:hidden">
            <Link to="/" aria-label={exitLabel}>
              <ArrowLeft />
            </Link>
          </Button>
        </AnimateIcon>
        {children}
      </div>
      <WindowControls className="h-12 border-l border-border/60" />
    </header>
  );
}

/**
 * Painel da ferramenta aberta: ao lado do palco em telas largas, numa gaveta baixa
 * (puxador para fechar) no celular.
 */
export function EditorPanel({
  title,
  panelKey,
  closeLabel,
  onClose,
  children,
}: {
  title: string;
  /** Troca de ferramenta: o conteúdo volta ao topo. */
  panelKey: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const grip = useDragDismiss(onClose);
  // Celular: o Voltar fecha a gaveta da ferramenta antes de sair do editor.
  useBackClose(onClose);
  return (
    <aside
      data-drag-root=""
      aria-label={title}
      className="flex max-h-[38dvh] min-h-0 shrink flex-col border-t bg-background lg:max-h-none lg:w-[380px] lg:shrink-0 lg:border-t-0 lg:border-l xl:w-[420px]"
    >
      <button
        type="button"
        aria-label={closeLabel}
        onClick={onClose}
        {...grip}
        className="flex h-6 shrink-0 touch-none items-center justify-center outline-none focus-visible:bg-accent lg:hidden"
      >
        <span className="h-1 w-9 rounded-full bg-muted-foreground/40" />
      </button>
      <header className="hidden h-11 shrink-0 items-center justify-between border-b pr-2 pl-4 lg:flex">
        <h2 className="text-sm font-semibold">{title}</h2>
        <AnimateIcon animateOnHover asChild>
          <Button variant="ghost" size="icon-sm" aria-label={closeLabel} onClick={onClose}>
            <X />
          </Button>
        </AnimateIcon>
      </header>
      <ScrollContainerContext value={panelRef}>
        <div
          key={panelKey}
          ref={panelRef}
          className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 sm:px-4 sm:pb-4 lg:pt-4"
        >
          {children}
        </div>
      </ScrollContainerContext>
    </aside>
  );
}

export interface EditorTool<Id extends string> {
  id: Id;
  icon: AnimatedIcon;
  label: string;
  /** Ponto de "tem ajuste aqui". */
  dot?: boolean;
}

/** Barra fixa de ferramentas no rodapé: um toque abre a ferramenta, outro fecha. */
export function EditorToolbar<Id extends string>({
  label,
  tools,
  active,
  onSelect,
}: {
  label: string;
  tools: readonly EditorTool<Id>[];
  active: Id | null;
  onSelect: (id: Id | null) => void;
}) {
  return (
    <nav aria-label={label} className="shrink-0 border-t bg-card pb-safe">
      <ul className="mx-auto flex max-w-2xl items-stretch px-1 sm:justify-center sm:gap-2">
        {tools.map(({ id, icon: Icon, label: toolLabel, dot }) => {
          const on = active === id;
          return (
            <li key={id} className="min-w-0 flex-1 sm:w-20 sm:flex-none">
              <AnimateIcon animateOnHover animateOnTap asChild>
                <button
                  type="button"
                  aria-pressed={on}
                  onClick={() => onSelect(on ? null : id)}
                  className="group flex h-12 w-full flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:text-foreground sm:h-15 sm:gap-1"
                >
                  <span
                    className={cn(
                      "relative flex h-6 w-10 items-center justify-center rounded-full transition-colors sm:h-7 sm:w-12",
                      on
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-foreground group-hover:bg-accent-foreground/15",
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                    {dot && !on && <span className="absolute top-0.5 right-1.5 size-1.5 rounded-full bg-primary" />}
                  </span>
                  <span className="max-w-full truncate px-0.5">{toolLabel}</span>
                </button>
              </AnimateIcon>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Seta "próxima ferramenta" no fim de um painel: guia o fluxo sem fechar o painel. */
export function NextToolButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button variant="outline" className="mt-3 w-full sm:mt-4" onClick={onClick}>
      {label}
      <ArrowRight />
    </Button>
  );
}

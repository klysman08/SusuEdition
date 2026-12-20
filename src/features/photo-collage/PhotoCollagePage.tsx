import { AnimateIcon } from "@animate-ui/react/icons";
import { Loader2, Type } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import type { AnimatedIcon } from "@/app/navigation";
import { Download } from "@/components/animate-ui/icons/download";
import { Image } from "@/components/animate-ui/icons/image";
import { LayoutDashboard } from "@/components/animate-ui/icons/layout-dashboard";
import { RectangleVertical } from "@/components/animate-ui/icons/rectangle-vertical";
import { Sparkles } from "@/components/animate-ui/icons/sparkles";
import { EditorPanel, EditorToolbar, EditorTopBar, NextToolButton } from "@/components/common/EditorShell";
import { Button } from "@/components/ui/button";
import { MediaLibrary } from "@/features/media-library";
import { isWideScreen } from "@/lib/screen";
import { dragRegion } from "@/platform/window";

import { collageSession, newCollage } from "./collage-session";
import { CollageCanvas } from "./components/CollageCanvas";
import { CollageGrid } from "./components/CollageList";
import { useCollages } from "./components/use-collages";
import { CollageMenu } from "./components/CollageMenu";
import { CropPhotoDialog } from "./components/CropPhotoDialog";
import { FiltersPanel } from "./components/FiltersPanel";
import { FormatPanel } from "./components/FormatPanel";
import { LayoutPanel } from "./components/LayoutPanel";
import { PhotoPanel } from "./components/PhotoPanel";
import { StylePanel } from "./components/StylePanel";
import { TextPanel } from "./components/TextPanel";
import { CollageExportPanel } from "./export/CollageExportPanel";
import { useCollage } from "./hooks";
import { collageMediaStore } from "./store";

type ToolId = "photos" | "format" | "layout" | "spacing" | "text" | "filters" | "photo" | "export";
type BarTool = Exclude<ToolId, "export" | "photo">;

/**
 * Ferramentas da barra inferior, na ordem do fluxo ("export" fica no topo, como no vídeo;
 * "photo" abre pela foto selecionada na prévia).
 */
const TOOLS: { id: BarTool; icon: AnimatedIcon }[] = [
  { id: "photos", icon: Image },
  { id: "format", icon: RectangleVertical },
  { id: "layout", icon: LayoutDashboard },
  { id: "spacing", icon: SpacingIcon },
  { id: "text", icon: Type },
  { id: "filters", icon: Sparkles },
];

/** Margens: um quadro dentro de outro. */
function SpacingIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      className={className}
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <rect x="7.5" y="7.5" width="9" height="9" rx="1" strokeDasharray="2 2" />
    </svg>
  );
}

/** Próxima ferramenta do fluxo (depois de "Filtros" vem "Exportar"). */
const NEXT: Record<BarTool, ToolId> = {
  photos: "format",
  format: "layout",
  layout: "spacing",
  spacing: "text",
  text: "filters",
  filters: "export",
};

function TopBar({ children }: { children?: ReactNode }) {
  const { t } = useTranslation();
  return <EditorTopBar exitLabel={t("photoCollage.exit")}>{children}</EditorTopBar>;
}

/** Sem fotos: começar uma colagem nova ou continuar uma das salvas. */
function StartScreen() {
  const { t } = useTranslation();
  const loading = useStore(collageSession, (s) => s.status === "loading");
  const collages = useCollages();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <TopBar>
        <h1 {...dragRegion()} className="truncate pl-2 text-sm font-semibold tracking-tight">
          {t("photoCollage.title")}
        </h1>
        <span {...dragRegion()} className="h-full flex-1" />
      </TopBar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-4xl space-y-6 px-4 py-4 sm:space-y-8 sm:px-6 sm:py-6 md:py-10">
          {loading ? (
            <div
              role="status"
              className="flex flex-col items-center justify-center gap-3 py-24 text-sm text-muted-foreground"
            >
              <Loader2 className="size-6 animate-spin" aria-hidden />
              {t("collages.loading")}
            </div>
          ) : (
            <>
              <section aria-labelledby="new-collage" className="space-y-3">
                <h2 id="new-collage" className="text-base font-semibold">
                  {t("collages.new")}
                </h2>
                <MediaLibrary store={collageMediaStore} imagesOnly compact={!!collages?.length} />
              </section>
              <section aria-labelledby="saved-collages" className="space-y-3 empty:hidden">
                <CollageGrid
                  collages={collages}
                  header={
                    <h2 id="saved-collages" className="text-base font-semibold">
                      {t("collages.continue")}
                    </h2>
                  }
                />
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * Editor da colagem, no mesmo formato do Video Maker: prévia no centro, a ferramenta
 * aberta ao lado (telas largas) ou numa gaveta baixa (celular) e a barra de ferramentas
 * no rodapé. Cada painel termina com um atalho para a próxima etapa.
 */
function Editor() {
  const { t } = useTranslation();
  const [tool, setTool] = useState<ToolId | null>(() => (isWideScreen() ? "layout" : null));
  const count = useStore(collageMediaStore, (s) => s.order.length);
  const aspect = useCollage((s) => s.aspect);
  const hasFilter = useCollage(
    (s) => s.filter.preset !== "none" || Object.values(s.filter.adjust).some((v) => v !== 0),
  );
  const hasStyle = useCollage(
    (s) => s.margin > 0 || s.spacing > 0 || s.radius > 0 || !!s.backdrop.id || s.frame.border > 0,
  );
  const hasText = useCollage((s) => s.texts.length > 0);

  const panels: Record<ToolId, ReactNode> = {
    photos: <MediaLibrary store={collageMediaStore} imagesOnly embedded />,
    format: <FormatPanel />,
    layout: <LayoutPanel />,
    spacing: <StylePanel />,
    text: <TextPanel />,
    filters: <FiltersPanel />,
    photo: <PhotoPanel />,
    export: <CollageExportPanel />,
  };
  const next = tool && tool !== "export" && tool !== "photo" ? NEXT[tool] : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <TopBar>
        <CollageMenu />
        <p className="ml-1 shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground tabular-nums max-sm:hidden">
          {t("photoCollage.summary", { count, aspect })}
        </p>
        <span {...dragRegion()} className="h-full flex-1" />
        <AnimateIcon animateOnHover asChild>
          <Button
            size="sm"
            variant={tool === "export" ? "secondary" : "default"}
            aria-pressed={tool === "export"}
            onClick={() => setTool((cur) => (cur === "export" ? null : "export"))}
          >
            <Download />
            {t("photoCollage.steps.export.title")}
          </Button>
        </AnimateIcon>
      </TopBar>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="relative flex min-h-[34dvh] min-w-0 flex-1 flex-col bg-zinc-950 p-2 sm:p-4 lg:min-h-0">
          <CollageCanvas fill onAddPhotos={() => setTool("photos")} onOpenTool={setTool} />
        </div>

        {tool && (
          <EditorPanel
            title={t(`photoCollage.steps.${tool}.title`)}
            panelKey={tool}
            closeLabel={t("videoMaker.closePanel")}
            onClose={() => setTool(null)}
          >
            {panels[tool]}
            {next && (
              <NextToolButton
                label={t("photoCollage.next", { tool: t(`photoCollage.steps.${next}.title`) })}
                onClick={() => setTool(next)}
              />
            )}
          </EditorPanel>
        )}
      </div>

      <EditorToolbar
        label={t("photoCollage.toolbar")}
        tools={TOOLS.map(({ id, icon }) => ({
          id,
          icon,
          label: t(`photoCollage.steps.${id}.title`),
          dot: (id === "filters" && hasFilter) || (id === "spacing" && hasStyle) || (id === "text" && hasText),
        }))}
        active={tool === "export" || tool === "photo" ? null : tool}
        onSelect={setTool}
      />
      <CropPhotoDialog />
    </div>
  );
}

export function PhotoCollagePage() {
  const hasPhotos = useStore(collageMediaStore, (s) => s.order.length > 0);
  const id = useStore(collageSession, (s) => s.id);
  const loading = useStore(collageSession, (s) => s.status === "loading");

  useEffect(() => {
    // Todas as fotos saíram: a próxima foto começa uma colagem nova (a salva fica como estava).
    if (!hasPhotos && id && !loading) void newCollage();
  }, [hasPhotos, id, loading]);

  return hasPhotos ? <Editor /> : <StartScreen />;
}

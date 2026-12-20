import { Copy, LayoutDashboard, Loader2, MoreHorizontal, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useStore } from "zustand";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

import { collageSession, deleteCollage, duplicateCollage, type CollageListItem } from "../collage-session";
import { useCollages } from "./use-collages";
import { useOpenCollage } from "./use-open-collage";

/** Confirmação antes de apagar uma colagem (as fotos originais não são tocadas). */
export function DeleteCollageDialog({
  name,
  open,
  onCancel,
  onConfirm,
}: {
  name: string;
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("collages.deleteConfirmTitle", { name })}</DialogTitle>
          <DialogDescription>{t("collages.deleteConfirmDescription")}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">{t("projects.cancel")}</Button>
          </DialogClose>
          <Button variant="destructive" onClick={onConfirm}>
            {t("collages.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Colagens salvas, da mais recente para a mais antiga, com a miniatura da colagem
 * pronta. Um toque abre a colagem para continuar a edição.
 */
export function CollageList(props: {
  onOpened?: () => void;
  /** Título mostrado acima da lista (só quando há colagens). */
  header?: ReactNode;
  /** Mostrado quando não há colagens. */
  empty?: ReactNode;
  className?: string;
}) {
  const collages = useCollages();
  return <CollageGrid {...props} collages={collages} />;
}

/** A grade em si, para quem já tem a lista (a tela inicial usa a lista também). */
export function CollageGrid({
  collages,
  onOpened,
  header = null,
  empty = null,
  className,
}: {
  collages: CollageListItem[] | null;
  onOpened?: () => void;
  header?: ReactNode;
  empty?: ReactNode;
  className?: string;
}) {
  const { t, i18n } = useTranslation();
  const currentId = useStore(collageSession, (s) => s.id);
  const [toDelete, setToDelete] = useState<CollageListItem | null>(null);
  const { open, opening } = useOpenCollage();

  if (!collages) return null;
  if (collages.length === 0) return <>{empty}</>;

  const dateFormat = new Intl.DateTimeFormat(i18n.language, { dateStyle: "medium", timeStyle: "short" });

  return (
    <>
      {header}
      <ul className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4", className)}>
        {collages.map((c) => {
          const name = c.name || t("collages.untitled");
          const current = c.id === currentId;
          return (
            <li key={c.id} className="relative min-w-0">
              <button
                type="button"
                disabled={opening !== null}
                onClick={() => {
                  if (current) onOpened?.();
                  else void open(c.id).then((ok) => ok && onOpened?.());
                }}
                className="group block w-full rounded-xl text-left outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                <span
                  className={cn(
                    "relative flex aspect-[4/5] items-center justify-center overflow-hidden rounded-xl border bg-muted/60 p-2 transition-colors group-hover:border-primary/50",
                    current && "border-primary/70",
                  )}
                >
                  {c.cover ? (
                    <img
                      src={c.cover}
                      alt=""
                      decoding="async"
                      className="max-h-full max-w-full rounded-[3px] object-contain shadow-sm"
                    />
                  ) : (
                    <LayoutDashboard className="size-7 text-muted-foreground" aria-hidden />
                  )}
                  {opening === c.id && (
                    <span className="absolute inset-0 flex items-center justify-center bg-background/60">
                      <Loader2 className="size-6 animate-spin text-foreground" aria-hidden />
                    </span>
                  )}
                  {current && (
                    <span className="absolute top-2 left-2 rounded-full bg-primary px-2 py-0.5 text-[10px] font-medium text-primary-foreground">
                      {t("collages.current")}
                    </span>
                  )}
                </span>
                <span className="mt-1.5 block px-0.5">
                  <span className="block truncate text-sm font-medium">{name}</span>
                  <span className="block truncate text-xs text-muted-foreground tabular-nums">
                    {t("collages.photos", { count: c.photoCount })} · {c.aspect}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {c.updatedAt > 0 ? dateFormat.format(c.updatedAt) : ""}
                  </span>
                </span>
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    disabled={opening !== null}
                    aria-label={t("collages.more", { name })}
                    className="absolute top-1.5 right-1.5 rounded-full bg-black/55 text-white hover:bg-black/70 hover:text-white"
                  >
                    <MoreHorizontal />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuItem onSelect={() => void duplicateCollage(c.id)}>
                    <Copy />
                    {t("projects.duplicate")}
                  </DropdownMenuItem>
                  <DropdownMenuItem variant="destructive" onSelect={() => setToDelete(c)}>
                    <Trash2 />
                    {t("collages.delete")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </li>
          );
        })}
      </ul>

      <DeleteCollageDialog
        open={toDelete !== null}
        name={toDelete?.name || t("collages.untitled")}
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const id = toDelete?.id;
          setToDelete(null);
          if (id) void deleteCollage(id);
        }}
      />
    </>
  );
}

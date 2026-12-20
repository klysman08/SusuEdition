import { Check, ChevronDown, CircleAlert, Copy, FilePlus2, FolderOpen, Loader2, Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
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
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";

import { collageSession, deleteCollage, duplicateCollage, newCollage, renameCollage } from "../collage-session";
import { CollageList, DeleteCollageDialog } from "./CollageList";
import { useOpenCollage } from "./use-open-collage";

function RenameDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [value, setValue] = useState(name);
  return (
    <DialogContent>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          renameCollage(value);
          onClose();
        }}
      >
        <DialogHeader>
          <DialogTitle>{t("projects.rename")}</DialogTitle>
        </DialogHeader>
        <Input
          autoFocus
          value={value}
          maxLength={80}
          aria-label={t("collages.nameLabel")}
          onChange={(e) => setValue(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
        />
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              {t("projects.cancel")}
            </Button>
          </DialogClose>
          <Button type="submit" disabled={!value.trim()}>
            {t("projects.save")}
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
}

/**
 * Nome da colagem na barra do editor, com o estado do salvamento automático (telas
 * largas) e o menu: renomear, duplicar, nova colagem, abrir outra e apagar.
 */
export function CollageMenu() {
  const { t } = useTranslation();
  const id = useStore(collageSession, (s) => s.id);
  const name = useStore(collageSession, (s) => s.name);
  const status = useStore(collageSession, (s) => s.status);
  const [dialog, setDialog] = useState<"rename" | "open" | "delete" | null>(null);
  const label = name || t("collages.untitled");
  const { open } = useOpenCollage();
  /** Copia a colagem atual e continua a edição na cópia (a original fica como estava). */
  const duplicate = async () => {
    const copy = id ? await duplicateCollage(id) : null;
    if (copy) await open(copy);
  };

  const statusLabel =
    status === "saving" || status === "loading"
      ? t("projects.saving")
      : status === "error"
        ? t("projects.saveError")
        : status === "saved"
          ? t("projects.saved")
          : t("projects.notSaved");

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="sm"
            className="max-w-[46vw] min-w-0 shrink gap-1 px-2 sm:max-w-xs"
            title={label}
            aria-label={t("collages.menu", { name: label })}
          >
            <span className="truncate text-sm font-semibold tracking-tight">{label}</span>
            <ChevronDown className="size-3.5 shrink-0 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-52">
          <DropdownMenuItem disabled={!id} onSelect={() => setDialog("rename")}>
            <Pencil />
            {t("projects.rename")}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!id} onSelect={() => void duplicate()}>
            <Copy />
            {t("projects.duplicate")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => void newCollage()}>
            <FilePlus2 />
            {t("collages.new")}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog("open")}>
            <FolderOpen />
            {t("collages.openOther")}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={!id} variant="destructive" onSelect={() => setDialog("delete")}>
            <Trash2 />
            {t("collages.delete")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <span
        role="status"
        aria-label={statusLabel}
        title={statusLabel}
        className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground max-md:hidden"
      >
        {status === "saving" || status === "loading" ? (
          <Loader2 className="size-3.5 animate-spin" aria-hidden />
        ) : status === "error" ? (
          <CircleAlert className="size-3.5 text-destructive" aria-hidden />
        ) : status === "saved" ? (
          <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden />
        ) : null}
        <span>{statusLabel}</span>
      </span>

      <Dialog open={dialog === "rename"} onOpenChange={(o) => !o && setDialog(null)}>
        {dialog === "rename" && <RenameDialog name={label} onClose={() => setDialog(null)} />}
      </Dialog>

      <Dialog open={dialog === "open"} onOpenChange={(o) => !o && setDialog(null)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>{t("collages.openOther")}</DialogTitle>
            <DialogDescription>{t("collages.openDescription")}</DialogDescription>
          </DialogHeader>
          {dialog === "open" && (
            <CollageList
              onOpened={() => setDialog(null)}
              className="sm:grid-cols-3 lg:grid-cols-3"
              empty={<p className="py-6 text-center text-sm text-muted-foreground">{t("collages.empty")}</p>}
            />
          )}
        </DialogContent>
      </Dialog>

      <DeleteCollageDialog
        open={dialog === "delete"}
        name={label}
        onCancel={() => setDialog(null)}
        onConfirm={() => {
          setDialog(null);
          if (id) void deleteCollage(id);
        }}
      />
    </>
  );
}

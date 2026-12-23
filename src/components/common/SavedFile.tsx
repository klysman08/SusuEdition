import { FolderOpen, Images, Play, Share2, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getExportPlatform, openExported, shareExported, type ExportKind } from "@/platform/export";

import { useExportTarget } from "./export-target";

/** Arquivo pronto: onde ficou e o que dá para fazer com ele neste sistema. */
export function SavedFile({
  kind,
  location,
  label,
  fileName,
  openLabel,
  openIcon: OpenIcon = Play,
}: {
  kind: ExportKind;
  location: string;
  label: string;
  fileName: string;
  openLabel: string;
  openIcon?: LucideIcon;
}) {
  const { t } = useTranslation();
  const info = useExportTarget(kind);
  const second = info?.canShare || info?.canReveal;

  return (
    <>
      <p className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground" title={label}>
        {info?.gallery && <Images className="size-3.5 shrink-0" aria-hidden />}
        <span className="min-w-0 truncate">{label}</span>
      </p>
      <div className="grid gap-2 sm:grid-cols-2">
        {info?.canShare && (
          <Button onClick={() => void shareExported(location, fileName)}>
            <Share2 />
            {t("export.share")}
          </Button>
        )}
        {info?.canOpen && (
          <Button
            variant={info.canShare ? "outline" : "default"}
            onClick={() => void openExported(location)}
            className={cn(!second && "sm:col-span-2")}
          >
            <OpenIcon />
            {openLabel}
          </Button>
        )}
        {info?.canReveal && (
          <Button variant="outline" onClick={() => void getExportPlatform().then((p) => p.reveal(location))}>
            <FolderOpen />
            {t("export.reveal")}
          </Button>
        )}
      </div>
    </>
  );
}

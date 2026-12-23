import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { getExportPlatform, type ExportKind, type ExportTargetInfo } from "@/platform/export";

/** Capacidades e pasta padrão do destino; relê quando `refresh` muda (o espaço livre varia). */
export function useExportTarget(kind: ExportKind, refresh?: unknown): ExportTargetInfo | null {
  const [info, setInfo] = useState<ExportTargetInfo | null>(null);
  useEffect(() => {
    let alive = true;
    void getExportPlatform()
      .then((p) => p.info(kind))
      .then((i) => alive && setInfo(i));
    return () => {
      alive = false;
    };
  }, [kind, refresh]);
  return info;
}

/** Texto do destino: "Galeria · Movies/SusuEdition", a pasta do computador ou "você escolhe". */
export function useDestinationLabel(info: ExportTargetInfo | null, ask: boolean): string {
  const { t } = useTranslation();
  if (!info) return "…";
  if (info.mustPickDestination || ask) return t("export.destinationPick");
  if (!info.defaultDir) return t("export.destinationDownload");
  return info.gallery ? t("export.destinationGallery") : info.defaultDir;
}

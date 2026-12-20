import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";

import { errorMessage } from "@/lib/errors";

import { openCollage } from "../collage-session";

/**
 * Abre uma colagem salva e avisa o que não deu certo (foto movida ou apagada).
 * `opening` é o id em carregamento, para a lista mostrar o progresso.
 */
export function useOpenCollage(): { open: (id: string) => Promise<boolean>; opening: string | null } {
  const { t } = useTranslation();
  const [opening, setOpening] = useState<string | null>(null);

  const open = useCallback(
    async (id: string) => {
      setOpening(id);
      try {
        const result = await openCollage(id);
        if (result.status !== "ok") {
          toast.error(t(result.status === "notFound" ? "collages.notFound" : "collages.invalid"));
          return false;
        }
        if (result.missing.length > 0) {
          toast.warning(t("collages.missing", { count: result.missing.length }), {
            description: result.missing.slice(0, 4).join("\n"),
          });
        }
        return true;
      } catch (err) {
        toast.error(t("collages.openError"), { description: errorMessage(err) });
        return false;
      } finally {
        setOpening(null);
      }
    },
    [t],
  );

  return { open, opening };
}

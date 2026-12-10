import { useTranslation } from "react-i18next";

import { AspectPicker } from "@/components/common/AspectPicker";
import { Section } from "@/components/common/Section";

import { useCollage } from "../hooks";
import { collageProjectStore } from "../store";

/** Ferramenta "Formato": proporção da imagem final. */
export function FormatPanel() {
  const { t } = useTranslation();
  const aspect = useCollage((s) => s.aspect);
  return (
    <Section title={t("format.aspectTitle")} description={t("collage.aspectDescription")}>
      <AspectPicker value={aspect} onChange={(a) => collageProjectStore.getState().patch({ aspect: a })} />
    </Section>
  );
}

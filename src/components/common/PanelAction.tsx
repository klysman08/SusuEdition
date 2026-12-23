import type { ReactNode } from "react";

/** Ação principal de um painel do editor: fica presa ao rodapé, visível sem rolar. */
export function PanelAction({ children }: { children: ReactNode }) {
  return (
    <div className="sticky -bottom-3 z-10 -mx-3 -mb-3 border-t bg-background px-3 py-3 sm:-bottom-4 sm:-mx-4 sm:-mb-4 sm:px-4">
      {children}
    </div>
  );
}

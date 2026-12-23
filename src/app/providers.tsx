import type { ReactNode } from "react";

import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/lib/theme";

const BELOW_STATUS_BAR = { top: "calc(env(safe-area-inset-top, 0px) + 12px)" };

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider>
      <TooltipProvider delayDuration={300}>
        {children}
        {/* Abaixo da barra de status do Android, que fica por cima da página. */}
        <Toaster
          position="top-center"
          richColors
          closeButton
          offset={BELOW_STATUS_BAR}
          mobileOffset={BELOW_STATUS_BAR}
        />
      </TooltipProvider>
    </ThemeProvider>
  );
}

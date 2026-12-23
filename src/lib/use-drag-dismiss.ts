import { useLayoutEffect, useMemo, useRef, type MouseEvent, type PointerEvent } from "react";

/** Puxar até aqui (fração da altura) fecha ao soltar. */
const CLOSE_FRACTION = 0.3;
/** Um puxão rápido (px/ms) fecha antes disso. */
const FLICK_SPEED = 0.5;

function slide(el: HTMLElement | null, dy: number, animated: boolean) {
  if (!el) return;
  el.style.transition = animated ? "translate 200ms cubic-bezier(0.2, 0.8, 0.2, 1)" : "none";
  el.style.translate = dy > 0 ? `0 ${dy}px` : "";
}

/**
 * Gaveta que se fecha puxando para baixo. Devolve os eventos do puxador; quem acompanha o
 * dedo é o ancestral marcado com `data-drag-root`. Usa a propriedade `translate`, então
 * não briga com animações de `transform` do próprio elemento.
 */
export function useDragDismiss(onClose: () => void) {
  const drag = useRef<{ root: HTMLElement | null; y: number; at: number; dy: number } | null>(null);
  const moved = useRef(false);
  const close = useRef(onClose);
  useLayoutEffect(() => {
    close.current = onClose;
  });

  return useMemo(
    () => ({
      onPointerDown: (e: PointerEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        moved.current = false;
        const root = e.currentTarget.closest<HTMLElement>("[data-drag-root]");
        drag.current = { root, y: e.clientY, at: e.timeStamp, dy: 0 };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove: (e: PointerEvent<HTMLElement>) => {
        const st = drag.current;
        if (!st) return;
        st.dy = Math.max(0, e.clientY - st.y);
        if (st.dy > 4) moved.current = true;
        slide(st.root, st.dy, false);
      },
      onPointerUp: (e: PointerEvent<HTMLElement>) => {
        const st = drag.current;
        drag.current = null;
        if (!st || !moved.current) return;
        const speed = st.dy / Math.max(1, e.timeStamp - st.at);
        const far = st.dy > (st.root?.offsetHeight ?? 1) * CLOSE_FRACTION;
        if (far || (st.dy > 24 && speed > FLICK_SPEED)) close.current();
        else slide(st.root, 0, true);
      },
      onPointerCancel: () => {
        slide(drag.current?.root ?? null, 0, true);
        drag.current = null;
      },
      /** Arrastar e soltar sobre um botão não conta como toque nele. */
      onClickCapture: (e: MouseEvent) => {
        if (!moved.current) return;
        moved.current = false;
        e.preventDefault();
        e.stopPropagation();
      },
    }),
    [],
  );
}

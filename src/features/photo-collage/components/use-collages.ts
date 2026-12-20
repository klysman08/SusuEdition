import { useEffect, useState } from "react";
import { useStore } from "zustand";

import { collageSession, listCollages, type CollageListItem } from "../collage-session";

/** Colagens salvas (recarrega a cada gravação ou remoção); `null` enquanto carrega. */
export function useCollages(): CollageListItem[] | null {
  const revision = useStore(collageSession, (s) => s.revision);
  const [collages, setCollages] = useState<CollageListItem[] | null>(null);
  useEffect(() => {
    let alive = true;
    void listCollages()
      .then((c) => alive && setCollages(c))
      .catch(() => alive && setCollages([]));
    return () => {
      alive = false;
    };
  }, [revision]);
  return collages;
}

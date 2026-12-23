import { useCallback, useEffect, useRef, useState } from "react";

import { musicCues, partIndexAt } from "@/engine/audio";

import { MusicDeck } from "./music-deck";
import { SfxPlayer } from "./sfx-player";
import type { MusicStore } from "./store";

/** Quanto se ouve antes e depois da emenda. */
const AROUND_SEC = 3;
/** Igual ao volume padrão dos efeitos no vídeo. */
const CUE_GAIN = 0.7;

/**
 * Ouvir só a emenda entre dois áudios, sem procurar o ponto no vídeo: toca alguns segundos
 * antes e depois dela, com o mesmo toca-música da prévia.
 */
export function useJoinPreview(store: MusicStore) {
  const session = useRef<{ deck: MusicDeck; sfx: SfxPlayer; raf: number } | null>(null);
  const [playing, setPlaying] = useState<string | null>(null);

  const stop = useCallback(() => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    cancelAnimationFrame(s.raf);
    s.deck.dispose();
    s.sfx.dispose();
    setPlaying(null);
  }, []);

  useEffect(() => stop, [stop]);
  // Qualquer mudança na música: o que estava tocando não vale mais.
  useEffect(() => store.subscribe((s, p) => s.parts !== p.parts && stop()), [store, stop]);

  const play = useCallback(
    (clipId: string) => {
      stop();
      const { parts, clips, selection } = store.getState();
      const index = parts.findIndex((p) => p.clipId === clipId);
      const part = parts[index];
      const prev = parts[index - 1];
      if (!part || !prev || !selection) return;
      const urls = new Map(clips.map((c) => [c.clipId, c.track.url]));
      const deck = new MusicDeck();
      const sfx = new SfxPlayer();
      const s = { deck, sfx, raf: 0 };
      session.current = s;
      deck.setParts(parts.map((p) => ({ ...p, url: urls.get(p.clipId) ?? "" })));
      const start = Math.max(prev.startSec, Math.min(part.startSec, prev.endSec - prev.fadeOutSec) - AROUND_SEC);
      const end = Math.min(part.endSec, Math.max(prev.endSec, part.startSec + part.fadeInSec) + AROUND_SEC);
      const origin = selection.inSec;
      sfx.setSegments([], start - origin, musicCues(parts, origin, selection.outSec));

      let at = start;
      let last = performance.now();
      deck.sync(at, 1, true, true);
      const step = () => {
        if (session.current !== s) return;
        const now = performance.now();
        const clock = deck.clock(at);
        // O áudio manda no tempo; parado (carregando), espera por ele.
        if (clock === null) at += (now - last) / 1000;
        else if (clock.position !== null) at = Math.max(at, clock.position);
        last = now;
        if (at >= end || partIndexAt(parts, at) > index) return stop();
        deck.sync(at, 1, true);
        sfx.tick(at - origin, CUE_GAIN);
        s.raf = requestAnimationFrame(step);
      };
      s.raf = requestAnimationFrame(step);
      setPlaying(clipId);
    },
    [store, stop],
  );

  const toggle = useCallback((clipId: string) => (playing === clipId ? stop() : play(clipId)), [playing, play, stop]);

  return { playing, toggle, stop };
}

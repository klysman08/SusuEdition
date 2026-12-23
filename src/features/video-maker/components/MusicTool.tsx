import type { TimelineResult } from "@/engine/timeline";
import { MusicPanel } from "@/features/music";

import { videoMusicStore } from "../store";
import { ExtractAudioSection } from "./ExtractAudioSection";
import { MusicShortNotice } from "./MusicShortNotice";

/** Ferramenta "Música": os áudios da faixa e, logo abaixo, tirar o som de um vídeo. */
export function MusicTool({ timeline }: { timeline: TimelineResult }) {
  return (
    <div className="space-y-3 sm:space-y-4">
      <MusicShortNotice timeline={timeline} />
      <MusicPanel store={videoMusicStore} />
      <ExtractAudioSection />
    </div>
  );
}

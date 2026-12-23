/**
 * Análise da música quando o leitor nativo não abre o arquivo.
 *
 * O WebView decodifica a trilha (Mediabunny ou o decodificador do navegador). Um arquivo
 * de áudio vira uma cópia WAV no cache — daí em diante análise, prévia e exportação usam
 * essa cópia. O áudio de um MP4 (vídeo, ou áudio HE-AAC baixado do Instagram) é só
 * analisado aqui: a prévia e a exportação já leem o original pelo WebView.
 */
import { encodeWav, type AudioAnalysis } from "@/engine/audio";
import { decodeAudioMono, decodeAudioPcm } from "@/engine/decode/decode-audio";
import type { MediaBackend } from "@/platform/media";

/** Mesma taxa da análise nativa. */
const ANALYSIS_RATE = 11_025;

export class UndecodableAudioError extends Error {
  constructor() {
    super("formato de áudio não suportado");
  }
}

export async function analyzeAudioWithFallback(
  backend: MediaBackend,
  id: string,
  kind: "audio" | "video",
): Promise<AudioAnalysis> {
  try {
    return await backend.analyzeAudio(id);
  } catch (err) {
    // No navegador a análise já usa o decodificador do WebView: não há reserva.
    if (backend.name !== "tauri") throw err;
    const source = backend.probeSource(id);
    const url = backend.mediaUrl(id);

    if (kind === "audio") {
      const pcm = await decodeAudioPcm(source, url);
      if (!pcm) throw new UndecodableAudioError();
      await backend.storeConverted(id, encodeWav(pcm), "wav");
      return backend.analyzeAudio(id);
    }

    // Vídeo (ou áudio dentro de MP4): só a análise; prévia e exportação leem o original.
    const mono = await decodeAudioMono(source, url, ANALYSIS_RATE);
    if (!mono || mono.samples.length === 0) throw new UndecodableAudioError();
    return backend.analyzePcm(id, mono);
  }
}

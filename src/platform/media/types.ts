import type { MediaKind, MediaMeta } from "@/engine/types";
import type { AudioAnalysis } from "@/engine/audio";
import type { ProbeSource } from "@/engine/decode";

/** Formatos das cópias convertidas. */
export type ConvertedExt = "jpg" | "wav";

/** Arquivo escolhido pelo usuário, antes do registro. */
export type PickedMedia = { type: "native"; uri: string } | { type: "web"; file: File };

export interface RegisteredMedia {
  /** Estável entre sessões (hash de uri+tamanho+data): também é a chave do cache. */
  id: string;
  uri: string;
  name: string;
  /** `unknown`: formato não reconhecido. `audio`: só aceito como música. */
  kind: MediaKind | "audio" | "unknown";
  mime: string;
  size: number;
  modifiedMs?: number;
}

/** Referência a um arquivo já importado antes (projeto salvo). */
export interface MediaRef {
  id: string;
  uri: string;
}

export type RegisterOutcome = ({ status: "ok" } & RegisteredMedia) | { status: "error"; uri: string; error: string };

export type ProcessEvent =
  { type: "done"; id: string; meta: MediaMeta } | { type: "failed"; id: string; error: string };

/**
 * Operações de mídia dependentes de plataforma. Duas implementações:
 * - `tauri`: Rust (fotos multi-core, cache em disco, protocolo `susu://`)
 * - `web`: navegador comum, para iterar na UI com `pnpm dev`
 */
export interface MediaBackend {
  readonly name: "tauri" | "web";
  /** Abre o seletor nativo. Retorna lista vazia se o usuário cancelar. */
  pick(opts?: { imagesOnly?: boolean }): Promise<PickedMedia[]>;
  /**
   * Seletor de música: arquivos de áudio ou, com `from: "video"`, vídeos de onde tirar o
   * áudio. Um arquivo por vez, a não ser com `multiple`.
   */
  pickAudio(opts?: { from?: "audio" | "video"; multiple?: boolean }): Promise<PickedMedia[]>;
  /** Waveform, BPM e batidas da música (Rust; no navegador só a waveform). */
  analyzeAudio(id: string): Promise<AudioAnalysis>;
  register(picked: PickedMedia[]): Promise<RegisterOutcome[]>;
  /**
   * Registra de novo arquivos de um projeto salvo, a partir do caminho/URI guardado.
   * Um resultado por referência, na mesma ordem; arquivo movido ou apagado vira `error`.
   * O `id` devolvido difere do salvo quando o arquivo foi modificado desde então.
   */
  reopen(refs: readonly MediaRef[]): Promise<RegisterOutcome[]>;
  unregister(ids: string[]): Promise<void>;
  /** Processa fotos (metadados + thumbnail); eventos chegam conforme ficam prontos. */
  processImages(ids: string[], onEvent: (e: ProcessEvent) => void): Promise<void>;
  /** Fonte para o worker de probe ler o arquivo original. */
  probeSource(id: string): ProbeSource;
  cacheGet(ids: string[]): Promise<(MediaMeta | null)[]>;
  /** Grava o thumbnail gerado no WebView e devolve a URL para exibi-lo. */
  cachePut(id: string, meta: MediaMeta, thumb: Blob): Promise<string>;
  thumbUrl(id: string): string;
  mediaUrl(id: string): string;
  /** Arquivos soltos sobre a janela (desktop). Retorna função para cancelar. */
  onFileDrop(cb: (picked: PickedMedia[]) => void, onHover?: (hovering: boolean) => void): Promise<() => void>;
  /**
   * Guarda uma cópia convertida pelo WebView (JPEG de uma foto HEIC, WAV de um áudio que
   * o leitor nativo não abre). Daí em diante a mídia é lida e servida por essa cópia.
   */
  storeConverted(id: string, data: Blob, ext: ConvertedExt): Promise<void>;
  /**
   * Analisa um áudio que só o WebView decodifica (mono a 11.025 Hz) e guarda o resultado
   * no cache, para a próxima vez que o arquivo for usado como música.
   */
  analyzePcm(id: string, mono: { samples: Float32Array; sourceRate: number; channels: number }): Promise<AudioAnalysis>;
  /** Workers de vídeo recomendados para o dispositivo. */
  readonly videoProbeConcurrency: number;
}

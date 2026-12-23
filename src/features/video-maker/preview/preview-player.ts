import { clamp01, musicVolumeAt, type AudioMix } from "@/engine/audio";
import {
  beatPulseAt,
  createWebGLCompositor,
  cropDecodeTarget,
  frameEffects,
  layersAt,
  lookFilter,
  motionTransform,
  TextLayerRenderer,
  upcomingSegments,
  withPulse,
  type Compositor,
  type CompositorLayer,
  type FilterAdjust,
  type TextOverlay,
  type VideoEffects,
} from "@/engine/render";
import type { AudioPlan, TimelineSegment } from "@/engine/timeline";
import type { Beat, FitBackground, FitMode, Size } from "@/engine/types";

import { ImageCache } from "@/engine/decode/image-cache";
import { SfxPlayer } from "./sfx-player";
import { VideoPool } from "./video-pool";

export interface PreviewMedia {
  id: string;
  kind: "image" | "video";
  url: string;
  thumbUrl?: string;
  /** Tamanho de exibição. */
  size: Size;
}

export interface PreviewInput {
  segments: readonly TimelineSegment[];
  durationSec: number;
  audio: AudioPlan | null;
  media: ReadonlyMap<string, PreviewMedia>;
  musicUrl: string | null;
  fit: FitMode;
  background: FitBackground;
  /** Filtro global já resolvido; `null` = sem filtro. */
  filter: FilterAdjust | null;
  /** Barras de cinema e pulso na batida. */
  effects: VideoEffects;
  /** Batidas da música em tempo de timeline, em ordem (para o pulso na batida). */
  beats: readonly Beat[];
  mix: AudioMix;
  /** Textos sobre o vídeo. */
  texts: readonly TextOverlay[];
}

export interface PlayerState {
  timeSec: number;
  durationSec: number;
  playing: boolean;
}

/** Resolução máxima de decodificação das fotos no preview (lado menor). */
const IMAGE_TARGET_SHORT = 720;
const PRELOAD_AHEAD_SEC = 6;
/** Placeholder de vídeo: o thumbnail no tamanho em que foi gerado (lado menor 320). */
const THUMB_TARGET: Size = { width: 320, height: 320 };
const VIDEO_DRIFT_SEC = 0.3;
/**
 * Música como relógio mestre: a imagem acompanha o áudio com ajustes suaves e o áudio
 * só é reposicionado num desvio grande. Reposicionar o <audio> faz ele parar para
 * recarregar (no Android ~150 ms), então corrigir desvios pequenos assim gerava cortes
 * em cadeia.
 */
const MUSIC_RESYNC_SEC = 0.6;
/** Fração do desvio que a imagem corrige por quadro ao seguir a música. */
const MUSIC_SLEW = 0.08;
/** Desvio ignorado: a posição do áudio chega em degraus. */
const MUSIC_DEADBAND_SEC = 0.02;
/**
 * Passando rápido pelas mídias (rolar a faixa): enquanto a mídia sob o cursor muda mais
 * depressa que isto, aparece só o que já está na memória ou o thumbnail. Decodificar cada
 * foto de 12 MP e abrir cada vídeo pelo caminho travava a rolagem no celular.
 */
const SKIM_SWITCH_MS = 250;
/** Tempo parado na mesma mídia para carregar a versão nítida. */
const SKIM_DWELL_MS = 110;
/** Tempo máximo segurando a imagem à espera da música (ex.: reprodução bloqueada). */
const MUSIC_WAIT_MAX_MS = 1500;

/**
 * Player do preview: relógio próprio (performance.now), composição WebGL a cada
 * quadro, vídeos via <video> (decodificação por hardware, leitura por HTTP Range)
 * e a música num <audio> sincronizado. Sem React: a UI só chama play/pause/seek.
 */
export class PreviewPlayer {
  private compositor: Compositor;
  private images: ImageCache;
  private videos: VideoPool;
  private music: HTMLAudioElement;
  private sfx = new SfxPlayer();
  private textLayer = new TextLayerRenderer();
  private input: PreviewInput | null = null;
  private time = 0;
  private playing = false;
  private wallStart = 0;
  private timeStart = 0;
  private raf = 0;
  private lastEmit = 0;
  /** Continua redesenhando até este instante (quadros de vídeo chegando após uma busca). */
  private settleUntil = 0;
  /** Ao chegar no fim, volta ao início e continua tocando. */
  private looping = false;
  /** Desde quando a imagem espera a música começar (0 = não está esperando). */
  private musicWaitSince = 0;
  /** Mídia sob o cursor e desde quando (para reconhecer a passagem rápida). */
  private cue = { key: "", since: 0, fast: false };
  /** Recursos entregues a quem precisa deles agora (a exportação): nada é desenhado. */
  private suspended = false;
  private listeners = new Set<(s: PlayerState) => void>();
  private tickers = new Set<(timeSec: number, playing: boolean) => void>();

  constructor(canvas: HTMLCanvasElement) {
    this.compositor = createWebGLCompositor(canvas);
    this.images = new ImageCache(() => this.invalidate());
    this.videos = new VideoPool(() => this.settle(300));
    this.music = new Audio();
    this.music.preload = "auto";
    this.music.crossOrigin = "anonymous";
  }

  get state(): PlayerState {
    return { timeSec: this.time, durationSec: this.input?.durationSec ?? 0, playing: this.playing };
  }

  get timeSec(): number {
    return this.time;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  /** Estado para a interface: ~15 avisos por segundo tocando, mais um a cada mudança. */
  subscribe(cb: (s: PlayerState) => void): () => void {
    this.listeners.add(cb);
    cb(this.state);
    return () => this.listeners.delete(cb);
  }

  /** Avisado a cada quadro desenhado (o cursor da faixa anda junto com a imagem). */
  onTick(cb: (timeSec: number, playing: boolean) => void): () => void {
    this.tickers.add(cb);
    cb(this.time, this.playing);
    return () => this.tickers.delete(cb);
  }

  /**
   * Pausa e devolve memória e decodificadores de vídeo (`true`), ou volta a desenhar
   * (`false`). Usado durante a exportação, que disputa os mesmos recursos.
   */
  setSuspended(on: boolean): void {
    if (on === this.suspended) return;
    if (on) {
      this.pause();
      this.suspended = true;
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.videos.release();
      this.images.clear();
    } else {
      this.suspended = false;
      this.settle();
    }
  }

  setInput(input: PreviewInput): void {
    const prevMusic = this.input?.musicUrl ?? null;
    this.input = input;
    if (input.musicUrl !== prevMusic) {
      this.music.pause();
      if (input.musicUrl) this.music.src = input.musicUrl;
      else this.music.removeAttribute("src");
      if (this.playing) this.syncMusic(true);
    }
    if (this.time > input.durationSec) this.time = input.durationSec;
    this.sfx.setSegments(input.segments, this.time);
    this.settle();
    this.emit(true);
  }

  setLoop(loop: boolean): void {
    this.looping = loop;
  }

  resize(size: Size): void {
    this.compositor.resize(size);
    this.invalidate();
  }

  play(): void {
    const input = this.input;
    if (!input || input.durationSec <= 0 || this.playing) return;
    if (this.time >= input.durationSec - 0.05) this.time = 0;
    this.playing = true;
    this.timeStart = this.time;
    this.wallStart = performance.now();
    this.musicWaitSince = 0;
    this.syncMusic(true);
    this.sfx.rewind(this.time);
    this.invalidate();
    this.emit(true);
  }

  pause(): void {
    if (!this.playing) return;
    this.playing = false;
    this.music.pause();
    this.sfx.stop();
    this.videos.pauseAll();
    this.invalidate();
    this.emit(true);
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(t: number): void {
    const d = this.input?.durationSec ?? 0;
    this.time = Math.min(d, Math.max(0, t));
    if (this.playing) {
      this.timeStart = this.time;
      this.wallStart = performance.now();
      this.musicWaitSince = 0;
      this.syncMusic(true);
      this.sfx.stop();
    }
    this.sfx.rewind(this.time);
    // Quem mostra o tempo é avisado no próximo quadro: rolar a faixa busca várias vezes por quadro.
    this.settle();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.listeners.clear();
    this.tickers.clear();
    this.music.pause();
    this.music.removeAttribute("src");
    this.music.load();
    this.sfx.dispose();
    this.videos.dispose();
    this.images.dispose();
    this.compositor.dispose();
  }

  /** Redesenha por alguns instantes (ex.: depois de buscar ou trocar a entrada). */
  private settle(ms = 700): void {
    this.settleUntil = Math.max(this.settleUntil, performance.now() + ms);
    this.invalidate();
  }

  /** Agenda um quadro (no máximo um por refresh). */
  private invalidate(): void {
    if (!this.raf && !this.suspended) this.raf = requestAnimationFrame(this.frame);
  }

  private emit(force = false): void {
    const now = performance.now();
    if (!force && now - this.lastEmit < 66) return; // ~15 atualizações/s para a UI
    this.lastEmit = now;
    const s = this.state;
    for (const l of this.listeners) l(s);
  }

  private frame = (): void => {
    this.raf = 0;
    const input = this.input;
    if (!input) return;

    if (this.playing) {
      this.advanceClock(input);
      if (this.time >= input.durationSec) {
        if (this.looping && input.durationSec > 0.05) this.restart();
        else {
          this.time = input.durationSec;
          this.pause();
        }
      }
    }

    this.render(input);
    for (const tick of this.tickers) tick(this.time, this.playing);
    this.emit();
    if (this.playing || performance.now() < this.settleUntil) this.invalidate();
  };

  /**
   * Avança o tempo da prévia. Com música tocando, ela manda: a imagem espera o áudio
   * começar (latência do play/busca) e depois segue a posição dele com ajustes suaves.
   */
  private advanceClock(input: PreviewInput): void {
    const now = performance.now();
    const audio = input.audio;
    const musicOn = !!audio && !!input.musicUrl && audio.musicInSec + this.time < audio.musicOutSec;
    if (!musicOn) {
      this.musicWaitSince = 0;
      this.time = this.timeStart + (now - this.wallStart) / 1000;
      return;
    }
    const m = this.music;
    if (m.paused || m.seeking || m.readyState < 3) {
      this.musicWaitSince ||= now;
      if (now - this.musicWaitSince < MUSIC_WAIT_MAX_MS) {
        // Imagem parada até o áudio sair.
        this.timeStart = this.time;
        this.wallStart = now;
        return;
      }
      this.time = this.timeStart + (now - this.wallStart) / 1000;
      return;
    }
    this.musicWaitSince = 0;
    const wall = this.timeStart + (now - this.wallStart) / 1000;
    const err = m.currentTime - audio.musicInSec - wall;
    // Desvio grande: syncMusic reposiciona o áudio.
    if (Math.abs(err) <= MUSIC_RESYNC_SEC && Math.abs(err) > MUSIC_DEADBAND_SEC) this.timeStart += err * MUSIC_SLEW;
    // Nunca volta no tempo: com o áudio atrás, a imagem só espera.
    const next = this.timeStart + (now - this.wallStart) / 1000;
    if (next < this.time) this.timeStart += this.time - next;
    else this.time = next;
  }

  /** Repetição: volta ao início sem parar (música, vídeos e efeitos sonoros juntos). */
  private restart(): void {
    this.time = 0;
    this.timeStart = 0;
    this.wallStart = performance.now();
    this.musicWaitSince = 0;
    this.syncMusic(true);
    this.sfx.stop();
    this.sfx.rewind(0);
    this.emit(true);
  }

  /**
   * O cursor está passando rápido pelas mídias? Só vale com a prévia parada: tocando, as
   * próximas mídias são sempre preparadas.
   */
  private skimming(key: string): boolean {
    const now = performance.now();
    if (key !== this.cue.key) {
      this.cue = { key, since: now, fast: now - this.cue.since < SKIM_SWITCH_MS };
    }
    if (this.playing || !this.cue.fast) return false;
    if (now - this.cue.since < SKIM_DWELL_MS) {
      // Garante um quadro depois da pausa, para a versão nítida entrar.
      this.settleUntil = Math.max(this.settleUntil, now + SKIM_DWELL_MS + 50);
      return true;
    }
    return false;
  }

  private imageTarget(): Size {
    const { width, height } = this.compositor.size;
    const s = IMAGE_TARGET_SHORT / Math.max(1, Math.min(width, height));
    return { width: Math.round(width * s), height: Math.round(height * s) };
  }

  private render(input: PreviewInput): void {
    const t = this.time;
    const layers = layersAt(input.segments, t);
    const target = this.imageTarget();
    const activeIds = new Set(layers.map((l) => l.segment.mediaId));
    const skim = this.skimming(layers.at(-1)?.segment.mediaId ?? "");
    const upcoming = skim ? [] : upcomingSegments(input.segments, t, PRELOAD_AHEAD_SEC);
    this.images.keepQueued(new Set([...activeIds, ...upcoming.map((s) => s.mediaId)]));
    const protect = new Set([...activeIds, ...upcoming.slice(0, 3).map((s) => s.mediaId)]);

    const drawn: CompositorLayer[] = [];
    let duck = 0;
    const pulse = beatPulseAt(input.beats, t, input.effects.beatPulse);

    for (const layer of layers) {
      const seg = layer.segment;
      const media = input.media.get(seg.mediaId);
      if (!media) continue;
      const fit = seg.fit ?? input.fit;
      // Movimento (Ken Burns) e filtro próprios da mídia, iguais aos do export.
      const fx = {
        motion: withPulse(motionTransform(seg.motion, layer.progress), pulse),
        filter: lookFilter(seg.look),
        crop: seg.crop,
        transition: layer.transition,
      };

      if (media.kind === "image") {
        const req = { id: media.id, url: media.url, thumbUrl: media.thumbUrl, size: media.size };
        const bmp = skim ? this.images.peek(req) : this.images.get(req, cropDecodeTarget(target, seg.crop), true);
        if (bmp) {
          const key = `${media.id}:${bmp.width}`;
          drawn.push({ key, source: bmp, size: media.size, dynamic: false, fit, alpha: layer.alpha, ...fx });
        }
        continue;
      }

      const el = skim ? this.videos.peek(media.id) : this.videos.acquire(media.id, media.url, protect);
      if (el) this.syncVideo(el, layer.sourceTimeSec, seg, layer.alpha, input.mix);
      if (seg.keepAudio) duck += layer.alpha;
      if (el && el.readyState >= 2 && el.videoWidth > 0) {
        drawn.push({
          key: `${media.id}:video`,
          source: el,
          size: media.size,
          dynamic: true,
          fit,
          alpha: layer.alpha,
          ...fx,
        });
      } else {
        // Placeholder enquanto o vídeo carrega/busca o quadro: o thumbnail.
        const bmp = media.thumbUrl
          ? this.images.get({ id: `${media.id}:thumb`, url: media.thumbUrl, size: media.size }, THUMB_TARGET, true)
          : null;
        if (bmp)
          drawn.push({
            key: `${media.id}:thumb`,
            source: bmp,
            size: media.size,
            dynamic: false,
            fit,
            alpha: layer.alpha,
            ...fx,
          });
      }
    }

    // Pré-carrega as próximas fontes.
    for (const seg of upcoming) {
      if (activeIds.has(seg.mediaId)) continue;
      const media = input.media.get(seg.mediaId);
      if (!media) continue;
      if (media.kind === "image") {
        this.images.prefetch(
          { id: media.id, url: media.url, thumbUrl: media.thumbUrl, size: media.size },
          cropDecodeTarget(target, seg.crop),
        );
      } else if (protect.has(media.id)) {
        const el = this.videos.acquire(media.id, media.url, protect);
        if (el.paused && Math.abs(el.currentTime - seg.sourceInSec) > 0.05 && !el.seeking)
          el.currentTime = seg.sourceInSec;
      }
    }

    this.videos.pauseExcept(activeIds);
    // Pausada: textos inteiros (sem animação) para editar vendo o resultado.
    const overlay = this.textLayer.render(input.texts, t, input.durationSec, this.compositor.size, !this.playing);
    const effects = frameEffects(input.effects, input.beats, t);
    this.compositor.draw(drawn, input.background, input.filter, effects, overlay);
    this.compositor.retain(new Set(drawn.map((d) => d.key)));

    // Música: volume com fade-out e ducking; corrige deriva do relógio.
    this.music.volume = musicVolumeAt(t, input.audio, input.durationSec, input.mix, duck);
    if (this.playing) {
      this.syncMusic(false);
      this.sfx.tick(t, input.mix.sfxGain);
    }
  }

  private syncVideo(el: HTMLVideoElement, sourceTime: number, seg: TimelineSegment, alpha: number, mix: AudioMix) {
    const withSound = this.playing && seg.keepAudio;
    el.muted = !withSound;
    if (withSound) el.volume = clamp01(seg.gain * mix.videoGain * alpha);
    const target = Math.min(sourceTime, Number.isFinite(el.duration) ? Math.max(0, el.duration - 0.05) : sourceTime);

    if (this.playing) {
      if (el.paused) {
        if (Math.abs(el.currentTime - target) > 0.1) el.currentTime = target;
        void el.play().catch(() => {});
      } else if (Math.abs(el.currentTime - target) > VIDEO_DRIFT_SEC) {
        el.currentTime = target;
      }
    } else {
      if (!el.paused) el.pause();
      if (!el.seeking && Math.abs(el.currentTime - target) > 0.04) el.currentTime = target;
    }
  }

  private syncMusic(force: boolean): void {
    const input = this.input;
    if (!input?.audio || !input.musicUrl) return;
    const target = input.audio.musicInSec + this.time;
    if (target >= input.audio.musicOutSec) {
      this.music.pause();
      return;
    }
    const drift = Math.abs(this.music.currentTime - target);
    if (force || (drift > MUSIC_RESYNC_SEC && !this.music.seeking)) this.music.currentTime = target;
    if (this.music.paused) void this.music.play().catch(() => {});
  }
}

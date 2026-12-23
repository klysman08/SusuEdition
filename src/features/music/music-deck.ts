import { partGainAt, type MusicPart } from "@/engine/audio";

/** Uma parte da música com o endereço do arquivo dela. */
export interface DeckPart extends MusicPart {
  url: string;
}

/**
 * O áudio só é reposicionado num desvio grande: reposicionar o <audio> faz ele parar para
 * recarregar (no Android ~150 ms), então corrigir desvios pequenos assim gerava cortes em
 * cadeia. Quem toca acompanha a posição do áudio (`clock`).
 */
export const DECK_RESYNC_SEC = 0.6;
/** Carrega a próxima parte com esta antecedência. */
const PRELOAD_SEC = 5;
/** A próxima parte começa a tocar, inaudível, um pouco antes da entrada: já entra embalada. */
const PREROLL_SEC = 1.2;
/**
 * Volume "mudo" (−60 dB). Com zero de verdade o Android só liga a saída de som quando o
 * volume sobe, e o áudio atrasa ~200 ms bem na hora da emenda.
 */
const SILENT_VOLUME = 0.001;
/**
 * Quanto o aparelho demora entre o `play()` e o som sair: ~20 ms no computador, 225 a
 * 290 ms num Pixel 10. A próxima parte recebe o play com essa antecedência; o valor
 * inicial é ajustado a cada início medido.
 */
let startLatency = /Android/.test(navigator.userAgent) ? 0.25 : 0.03;
const MAX_LATENCY_SEC = 0.5;
/** No Android a posição do áudio só mostra a demora inteira depois de ~0,45 s tocando. */
const LATENCY_SETTLE_SEC = 0.6;
/**
 * A demora varia de um início para outro: o que sobrar é corrigido de uma vez, com a
 * velocidade alterada por uma fração de segundo antes de o áudio ser ouvido. Uma vez só:
 * o efeito aparece na posição ~0,4 s depois, e corrigir de novo antes disso oscilaria.
 */
const FIX_MIN_SEC = 0.03;
const FIX_RATE = 0.4;
/** Num cruzamento, a correção ainda pode acontecer no começo, com o volume bem baixo. */
const FIX_INTO_FADE = 0.2;

interface Slot {
  audio: HTMLAudioElement;
  /** Parte carregada neste elemento. */
  index: number;
  url: string;
  /** Início ainda não medido: quando foi o `play()` e de que ponto saiu. */
  started: { at: number; from: number } | null;
  /** Fim da correção de velocidade em andamento (0 = nenhuma). */
  fixUntil: number;
}

/**
 * Toca a música composta por vários arquivos: dois <audio> se revezam, então a próxima
 * parte já está carregada quando chega a vez dela e as duas soam juntas num cruzamento. O
 * WebView lê os arquivos aos pedaços, sem carregá-los inteiros na memória.
 */
export class MusicDeck {
  private slots: Slot[];
  private parts: readonly DeckPart[] = [];

  constructor() {
    this.slots = [0, 1].map(() => {
      const audio = new Audio();
      audio.preload = "auto";
      audio.crossOrigin = "anonymous";
      return { audio, index: -1, url: "", started: null, fixUntil: 0 };
    });
  }

  get empty(): boolean {
    return this.parts.length === 0;
  }

  /** Troca as partes. As que continuam no mesmo elemento não param de tocar. */
  setParts(parts: readonly DeckPart[]): void {
    if (parts === this.parts) return;
    this.parts = parts;
    for (const slot of this.slots) {
      const part = parts[slot.index];
      if (part && part.url === slot.url) continue;
      this.stop(slot);
      slot.index = -1;
    }
  }

  /** Parado: já carrega o que toca a partir de `at`, para o play sair sem espera. */
  prime(at: number): void {
    const index = this.parts.findIndex((p) => at < p.endSec);
    if (index < 0) return;
    for (const [i, part] of this.parts.slice(index, index + 2).entries()) {
      const slot = this.slots[(index + i) % 2]!;
      if (slot.url === part.url || !slot.audio.paused) continue;
      slot.index = -1;
      slot.url = part.url;
      slot.audio.src = part.url;
    }
  }

  /**
   * Parte que manda no tempo em `at` (a que já vinha tocando) e onde ela está no eixo da
   * música. `null` se nada toca nesse ponto; `position: null` enquanto o áudio não sai.
   */
  clock(at: number): { position: number | null } | null {
    const index = this.parts.findIndex((p) => at >= p.startSec && at < p.endSec);
    if (index < 0) return null;
    const { audio, index: loaded } = this.slots[index % 2]!;
    if (loaded !== index || audio.paused || audio.seeking || audio.readyState < 3) return { position: null };
    const part = this.parts[index]!;
    return { position: audio.currentTime - part.fileInSec + part.startSec };
  }

  /**
   * Deixa os elementos como devem estar em `at`. `volume` vale para a música toda; o das
   * emendas entra por cima. `force`: reposiciona mesmo com desvio pequeno (play, busca).
   */
  sync(at: number, volume: number, playing: boolean, force = false): void {
    const wanted = new Set<number>();
    this.parts.forEach((part, index) => {
      if (at >= part.endSec || at < part.startSec - PRELOAD_SEC) return;
      // Duas partes à frente disputariam o elemento da que está tocando.
      if (wanted.size >= 2) return;
      wanted.add(index);
      this.drive(index, part, at, volume, playing, force);
    });
    for (const slot of this.slots) if (!wanted.has(slot.index)) this.stop(slot);
  }

  private drive(index: number, part: DeckPart, at: number, volume: number, playing: boolean, force: boolean) {
    const slot = this.slots[index % 2]!;
    const { audio } = slot;
    const preroll = Math.min(PREROLL_SEC, part.fileInSec);
    const cue = part.startSec - preroll;
    const target = Math.max(at, cue) - part.startSec + part.fileInSec;
    let place = force;
    if (slot.index !== index) {
      slot.index = index;
      if (slot.url !== part.url) {
        slot.url = part.url;
        audio.src = part.url;
      }
      place = true;
    }
    const gain = partGainAt(part, at);
    audio.volume = volume > 0 ? Math.min(1, Math.max(SILENT_VOLUME, volume * gain)) : 0;
    const drift = audio.currentTime - target;
    if (place || (Math.abs(drift) > DECK_RESYNC_SEC && !audio.seeking)) {
      this.settle(slot);
      audio.currentTime = target;
    }
    if (playing && at >= cue - startLatency) {
      if (audio.paused) this.start(slot);
      else if (!audio.seeking) this.align(slot, drift, at < part.startSec + part.fadeInSec * FIX_INTO_FADE);
    } else this.stop(slot);
  }

  private start(slot: Slot): void {
    const { audio } = slot;
    // Só um início com o áudio já carregado diz a demora do aparelho.
    const primed = audio.readyState >= 3 && !audio.seeking;
    slot.started = primed ? { at: performance.now(), from: audio.currentTime } : null;
    void audio.play().catch(() => {});
  }

  /** Pouco depois de começar: mede a demora do aparelho e acerta o que faltou. */
  private align(slot: Slot, drift: number, inaudible: boolean): void {
    const { audio, started } = slot;
    const now = performance.now();
    if (slot.fixUntil > 0 && now >= slot.fixUntil) this.settle(slot);
    if (!started) return;
    const elapsed = (now - started.at) / 1000;
    if (elapsed < LATENCY_SETTLE_SEC) return;
    slot.started = null;
    const measured = Math.min(MAX_LATENCY_SEC, Math.max(0, elapsed - (audio.currentTime - started.from)));
    startLatency = (startLatency + measured) / 2;
    if (!inaudible || Math.abs(drift) < FIX_MIN_SEC) return;
    audio.playbackRate = drift > 0 ? 1 - FIX_RATE : 1 + FIX_RATE;
    slot.fixUntil = now + (Math.abs(drift) / FIX_RATE) * 1000;
  }

  /** Volta à velocidade normal e esquece a medição em andamento. */
  private settle(slot: Slot): void {
    slot.started = null;
    slot.fixUntil = 0;
    if (slot.audio.playbackRate !== 1) slot.audio.playbackRate = 1;
  }

  private stop(slot: Slot): void {
    this.settle(slot);
    if (!slot.audio.paused) slot.audio.pause();
  }

  pause(): void {
    for (const slot of this.slots) this.stop(slot);
  }

  dispose(): void {
    this.parts = [];
    for (const slot of this.slots) {
      this.stop(slot);
      slot.audio.removeAttribute("src");
      slot.audio.load();
      slot.index = -1;
      slot.url = "";
    }
  }
}

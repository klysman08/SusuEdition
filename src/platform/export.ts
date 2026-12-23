/**
 * Destino da exportação.
 * - Tauri: bytes vão para um temporário no Rust (escrita posicional) e depois para
 *   Vídeos/SusuEdition (desktop), a galeria (Android 10+) ou onde o usuário escolher.
 * - Navegador: pedaços em memória e download no fim.
 */
import { getPlatform, isMobilePlatform, isTauri } from "./index";
import { binaryParts, invokeBinary } from "./ipc";

/** `video` → Vídeos/SusuEdition · `image` → Imagens/SusuEdition · `audio` → Músicas/SusuEdition. */
export type ExportKind = "video" | "image" | "audio";

const FILTERS: Record<string, { name: string; extensions: string[] }> = {
  mp4: { name: "MP4", extensions: ["mp4"] },
  jpg: { name: "JPEG", extensions: ["jpg", "jpeg"] },
  png: { name: "PNG", extensions: ["png"] },
  m4a: { name: "M4A", extensions: ["m4a"] },
  wav: { name: "WAV", extensions: ["wav"] },
};

const MIME: Record<string, string> = {
  mp4: "video/mp4",
  jpg: "image/jpeg",
  png: "image/png",
  m4a: "audio/mp4",
  wav: "audio/wav",
};
const ext = (fileName: string) => fileName.split(".").pop()?.toLowerCase() ?? "";

export interface ExportTargetInfo {
  freeBytes: number | null;
  /** Pasta padrão; no Android, a pasta da galeria. `null`: o usuário escolhe ao salvar. */
  defaultDir: string | null;
  /** Não há pasta padrão: o usuário precisa escolher o destino. */
  mustPickDestination: boolean;
  /** A pasta padrão é a galeria do celular. */
  gallery: boolean;
  /** Espaço ocupado durante o salvamento, em vezes o tamanho do arquivo. */
  spaceFactor: number;
  canReveal: boolean;
  canShare: boolean;
  /** Dá para abrir o arquivo no player do sistema. */
  canOpen: boolean;
}

export interface SavedExport {
  /** Caminho local, URI `content://` ou nome do arquivo baixado. */
  location: string;
  /** Onde ficou, para mostrar ao usuário (uma URI `content://` não diz nada). */
  label: string;
}

export interface ExportSink {
  write(position: number, data: Uint8Array): Promise<void>;
  finish(): Promise<{ bytes: number }>;
  /** `destination`: caminho/URI escolhido; `null` = pasta padrão do `kind`. */
  save(fileName: string, destination: string | null, kind?: ExportKind): Promise<SavedExport>;
  discard(): Promise<void>;
}

export interface ExportPlatform {
  info(kind?: ExportKind): Promise<ExportTargetInfo>;
  createSink(): Promise<ExportSink>;
  /** Diálogo "Salvar como". `null` se cancelado. */
  pickDestination(fileName: string): Promise<string | null>;
  open(location: string): Promise<void>;
  reveal(location: string): Promise<void>;
  /** Folha de compartilhamento do sistema. */
  share(location: string, title: string): Promise<void>;
}

async function tauriPlatform(): Promise<ExportPlatform> {
  const { invoke } = await import("@tauri-apps/api/core");
  const mobile = isMobilePlatform(await getPlatform());

  return {
    async info(kind = "video") {
      const r = await invoke<{ freeBytes: number | null; defaultDir: string | null }>("export_info", { kind });
      return {
        ...r,
        mustPickDestination: !r.defaultDir,
        gallery: mobile && !!r.defaultDir,
        // No celular o temporário é copiado para o destino antes de ser apagado, e o
        // codificador chega a passar 40% da taxa pedida em imagens com muita textura.
        spaceFactor: mobile ? 3 : 1.2,
        canReveal: !mobile,
        canShare: mobile,
        canOpen: true,
      };
    },

    async createSink() {
      const id = await invoke<string>("export_begin");
      return {
        async write(position, data) {
          for (const part of await binaryParts(data))
            await invokeBinary("export_write", part.data, {
              "x-export-id": id,
              "x-position": String(position + part.offset),
            });
        },
        async finish() {
          const r = await invoke<{ tempPath: string; bytes: number }>("export_finish", { id });
          return { bytes: r.bytes };
        },
        async save(fileName, destination, kind = "video") {
          const location = await invoke<string>("export_save", { id, fileName, destination, kind });
          if (!location.startsWith("content://")) return { location, label: location };
          if (destination) return { location, label: fileName };
          const { defaultDir } = await invoke<{ defaultDir: string | null }>("export_info", { kind });
          return { location, label: defaultDir ? `${defaultDir}/${fileName}` : fileName };
        },
        async discard() {
          await invoke("export_discard", { id });
        },
      };
    },

    async pickDestination(fileName) {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const filter = FILTERS[ext(fileName)];
      return save({ defaultPath: fileName, filters: filter ? [filter] : [] });
    },

    async open(location) {
      // Android: o arquivo salvo é um `content://`; o comando nativo concede leitura ao player.
      if (location.startsWith("content://")) {
        await invoke("export_open_uri", { uri: location, mime: MIME[ext(location)] ?? null });
        return;
      }
      const { openPath, openUrl } = await import("@tauri-apps/plugin-opener");
      if (location.includes("://")) await openUrl(location);
      else await openPath(location);
    },

    async reveal(location) {
      const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
      await revealItemInDir(location);
    },

    async share(location, title) {
      await invoke("device_share", { uri: location, title });
    },
  };
}

function webPlatform(): ExportPlatform {
  return {
    async info() {
      const est = await navigator.storage?.estimate?.().catch(() => undefined);
      const free = est?.quota !== undefined && est.usage !== undefined ? est.quota - est.usage : null;
      return {
        freeBytes: free,
        defaultDir: null,
        mustPickDestination: false,
        gallery: false,
        spaceFactor: 1.2,
        canReveal: false,
        canShare: false,
        canOpen: false,
      };
    },
    async createSink() {
      let chunks: { position: number; data: Uint8Array }[] = [];
      let bytes: Uint8Array<ArrayBuffer> | null = null;
      return {
        async write(position, data) {
          chunks.push({ position, data });
        },
        async finish() {
          const size = chunks.reduce((m, c) => Math.max(m, c.position + c.data.length), 0);
          const out = new Uint8Array(size);
          for (const c of chunks) out.set(c.data, c.position);
          chunks = [];
          bytes = out;
          return { bytes: size };
        },
        async save(fileName) {
          if (!bytes) throw new Error("exportação não finalizada");
          const blob = new Blob([bytes], { type: MIME[ext(fileName)] ?? "application/octet-stream" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = fileName;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 60_000);
          return { location: fileName, label: fileName };
        },
        async discard() {
          chunks = [];
          bytes = null;
        },
      };
    },
    async pickDestination(fileName) {
      return fileName;
    },
    async open() {},
    async reveal() {},
    async share() {},
  };
}

let platform: Promise<ExportPlatform> | null = null;

/** Executa a ação num arquivo salvo; falha vira aviso (o botão não fica mudo). */
async function withNotice(failed: "export.openFailed" | "export.shareFailed", action: () => Promise<void>) {
  try {
    await action();
  } catch (err) {
    const [{ toast }, { default: i18n }, { errorMessage }] = await Promise.all([
      import("sonner"),
      import("@/i18n"),
      import("@/lib/errors"),
    ]);
    toast.error(i18n.t(failed), { description: errorMessage(err) });
  }
}

/** Abre o arquivo salvo no app do sistema. */
export function openExported(location: string): Promise<void> {
  return withNotice("export.openFailed", async () => (await getExportPlatform()).open(location));
}

/** Oferece o arquivo salvo aos outros apps (WhatsApp, Instagram…). */
export function shareExported(location: string, title: string): Promise<void> {
  return withNotice("export.shareFailed", async () => (await getExportPlatform()).share(location, title));
}

export function getExportPlatform(): Promise<ExportPlatform> {
  platform ??= isTauri() ? tauriPlatform() : Promise.resolve(webPlatform());
  return platform;
}

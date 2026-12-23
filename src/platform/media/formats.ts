export const IMAGE_EXTENSIONS = ["jpg", "jpeg", "png", "webp", "gif", "bmp", "heic", "heif", "avif"] as const;
export const VIDEO_EXTENSIONS = ["mp4", "m4v", "mov", "webm", "mkv"] as const;
export const SUPPORTED_EXTENSIONS = [...IMAGE_EXTENSIONS, ...VIDEO_EXTENSIONS] as const;
/**
 * Formatos de música. O Symphonia (Rust) lê a maioria; o que ele não abre (Opus, WAV RF64,
 * MP3 dentro de WAV…) é decodificado pelo WebView. Vídeos também servem como fonte de áudio.
 */
export const AUDIO_EXTENSIONS = [
  "mp3",
  "m4a",
  "m4b",
  "aac",
  "wav",
  "ogg",
  "oga",
  "opus",
  "flac",
  "aif",
  "aiff",
  "caf",
  "weba",
  "mka",
  "webm",
  "mp4",
  "mov",
] as const;

/**
 * Filtro do seletor do Android, em tipos MIME. Pelas extensões ele escondia quase tudo que
 * não fosse WAV: o sistema traduz cada extensão para um único MIME, e M4A chega como
 * `audio/mp4` (assim como muito ".mp3" baixado, que por dentro é M4A). O curinga aceita
 * todos, e o conteúdo do arquivo é que decide depois. Alguns provedores dão a OGG um tipo
 * fora de `audio/`.
 */
export const AUDIO_MIME_FILTER = ["audio/*", "application/ogg", "application/x-ogg"] as const;
export const VIDEO_MIME_FILTER = ["video/*"] as const;

/** Valor do atributo `accept` do <input type="file"> no modo navegador. */
export const ACCEPT_ATTRIBUTE = "image/*,video/*";
export const AUDIO_ACCEPT_ATTRIBUTE = "audio/*,video/mp4,video/quicktime";
export const VIDEO_ACCEPT_ATTRIBUTE = "video/*";

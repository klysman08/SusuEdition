/**
 * Chamadas IPC com corpo binário (pedaços do MP4, thumbnails, fotos convertidas).
 *
 * No desktop o Tauri envia o `Uint8Array` cru pelo protocolo customizado. No Android
 * o WebView não deixa o Rust ler o corpo de requisições, então o Tauri cai no
 * `postMessage` com JSON e transformaria os bytes num array de números (lento e
 * enorme: 8 MB viram ~30 MB de texto). Lá mandamos `{ b64 }`, que o Rust decodifica
 * (`commands/body.rs`).
 */
import { invoke } from "@tauri-apps/api/core";

import { getPlatform } from "./index";

let androidPromise: Promise<boolean> | null = null;
const isAndroid = () => (androidPromise ??= getPlatform().then((p) => p === "android"));

/** Maior pedaço enviado de uma vez pelo `postMessage` do Android (base64 ≈ +33%). */
export const ANDROID_MAX_PART = 2 * 1024 * 1024;

type WithToBase64 = Uint8Array & { toBase64?: () => string };

/** Base64 do buffer: nativo (`Uint8Array#toBase64`) ou via `FileReader` (também nativo). */
export async function toBase64(bytes: Uint8Array): Promise<string> {
  const native = (bytes as WithToBase64).toBase64;
  if (typeof native === "function") return native.call(bytes);
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error ?? new Error("falha ao codificar em base64"));
    reader.readAsDataURL(new Blob([bytes as Uint8Array<ArrayBuffer>]));
  });
  return url.slice(url.indexOf(",") + 1);
}

export async function invokeBinary<T>(cmd: string, bytes: Uint8Array, headers: Record<string, string>): Promise<T> {
  if (await isAndroid()) return invoke<T>(cmd, { b64: await toBase64(bytes) }, { headers });
  return invoke<T>(cmd, bytes, { headers });
}

/** Partes de `bytes` para escrita posicional: inteiro no desktop, até 2 MB no Android. */
export async function binaryParts(bytes: Uint8Array): Promise<{ offset: number; data: Uint8Array }[]> {
  const max = (await isAndroid()) ? ANDROID_MAX_PART : Infinity;
  if (bytes.length <= max) return [{ offset: 0, data: bytes }];
  const parts: { offset: number; data: Uint8Array }[] = [];
  for (let offset = 0; offset < bytes.length; offset += max)
    parts.push({ offset, data: bytes.subarray(offset, offset + max) });
  return parts;
}

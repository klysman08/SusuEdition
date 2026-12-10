/**
 * Texto legível de um erro qualquer. Comandos do Tauri rejeitam com `{ kind, message }`
 * (`AppError` no Rust) e plugins às vezes com strings: `String(err)` daria "[object Object]".
 */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  if (typeof err === "object" && err !== null && "message" in err) {
    const { message } = err as { message: unknown };
    if (typeof message === "string" && message) return message;
  }
  try {
    const json = JSON.stringify(err);
    if (json && json !== "{}") return json;
  } catch {
    // estrutura circular: cai no String() abaixo
  }
  return String(err);
}

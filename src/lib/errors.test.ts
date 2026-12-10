import { describe, expect, it } from "vitest";

import { errorMessage } from "./errors";

describe("errorMessage", () => {
  it("lê Error, string e o AppError do Rust", () => {
    expect(errorMessage(new Error("falhou"))).toBe("falhou");
    expect(errorMessage("texto")).toBe("texto");
    expect(errorMessage({ kind: "unsupported", message: "corpo deve ser binário" })).toBe("corpo deve ser binário");
  });

  it("nunca devolve [object Object]", () => {
    expect(errorMessage({ code: 42 })).toBe('{"code":42}');
    expect(errorMessage(null)).toBe("null");
  });
});

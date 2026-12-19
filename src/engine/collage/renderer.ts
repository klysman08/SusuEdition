/**
 * Renderizador WebGL2 da colagem. Mesmo código no preview (canvas da página) e no
 * export (OffscreenCanvas em Worker).
 *
 * Passe 1: cor de fundo, imagem de fundo (com desfoque num alvo reduzido) e cada foto
 * — célula da grade ou cartão girado do estilo livre, com cantos arredondados por SDF,
 * borda, sombra, giro/espelho/corte e filtro próprio. Passe 2 (só com filtro ativo):
 * filtro de cor sobre a imagem inteira. Por último, a camada de textos.
 */
import { fitRect } from "../render/fit";
import { FILTER_GLSL, FILTER_KEYS, FILTER_UNIFORMS, isNeutralFilter, type FilterAdjust } from "../render/filters";
import type { Size } from "../types";
import type { UvAffine } from "./edit";
import type { Rect } from "./layout";

export interface SceneItem {
  /** Chave estável da textura (id da mídia); `null` = foto ainda carregando. */
  key: string | null;
  source: TexImageSource | null;
  /** Centro e meia largura/altura da área da foto (px da saída). */
  cx: number;
  cy: number;
  hw: number;
  hh: number;
  /** Radianos, horário. */
  angle: number;
  /** Borda em volta da foto (px) e sua cor. */
  border: number;
  borderColor: string;
  /** Raio dos cantos (px), contado na borda de fora. */
  radius: number;
  /** Sombra 0..1 (0 = sem). */
  shadow: number;
  /** Retângulo (0..1) → coordenadas da textura (giro, espelho, corte e enquadramento). */
  uv: UvAffine;
  /** Filtro só desta foto. */
  filter: FilterAdjust | null;
}

export interface SceneBackdrop {
  key: string;
  source: TexImageSource;
  /** Tamanho de exibição da imagem (proporção para o "cover"). */
  size: Size;
  blur: number;
  dim: number;
}

/** Camada transparente do tamanho da saída (textos); `version` muda quando o conteúdo muda. */
export interface SceneOverlay {
  source: TexImageSource;
  version: number;
}

export interface CollageScene {
  size: Size;
  background: string;
  backdrop?: SceneBackdrop | null;
  items: readonly SceneItem[];
  filter: FilterAdjust;
  /** Cor das fotos ainda sem textura (preview). */
  placeholder?: string;
  overlay?: SceneOverlay | null;
}

export interface CollageRenderer {
  render(scene: CollageScene): void;
  /** Maior lado suportado pela GPU (texturas e framebuffers). */
  readonly maxSize: number;
  retain(keep: ReadonlySet<string>): void;
  /** Libera recursos GPU. `releaseContext` também descarta o contexto (canvas temporário). */
  dispose(opts?: { releaseContext?: boolean }): void;
}

const ITEM_VS = `#version 300 es
in vec2 a_pos;
uniform vec2 u_res;
uniform vec2 u_center;
uniform vec2 u_half;
uniform vec2 u_imgHalf;
uniform float u_angle;
uniform vec2 u_uv0;
uniform vec2 u_uvX;
uniform vec2 u_uvY;
out vec2 v_local;
out vec2 v_uv;
void main() {
  vec2 local = (a_pos * 2.0 - 1.0) * u_half;
  float c = cos(u_angle);
  float s = sin(u_angle);
  vec2 p = u_center + vec2(c * local.x - s * local.y, s * local.x + c * local.y);
  gl_Position = vec4(p.x / u_res.x * 2.0 - 1.0, 1.0 - p.y / u_res.y * 2.0, 0.0, 1.0);
  v_local = local;
  vec2 l = local / (2.0 * u_imgHalf) + 0.5;
  v_uv = u_uv0 + l.x * u_uvX + l.y * u_uvY;
}`;

const ITEM_FS = `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform bool u_hasTex;
uniform vec3 u_fill;
uniform vec2 u_imgHalf;
uniform float u_border;
uniform vec3 u_borderColor;
uniform float u_radius;
uniform bool u_shadowPass;
uniform float u_shadowBlur;
uniform float u_shadowAlpha;
uniform bool u_hasFilter;
${FILTER_GLSL}
out vec4 o;
float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
void main() {
  vec2 outer = u_imgHalf + u_border;
  float rOuter = min(u_radius, min(outer.x, outer.y));
  float dOuter = sdRoundBox(v_local, outer, rOuter);
  if (u_shadowPass) {
    float a = (1.0 - smoothstep(-u_shadowBlur, u_shadowBlur, dOuter)) * u_shadowAlpha;
    o = vec4(0.0, 0.0, 0.0, a);
    return;
  }
  float aOuter = clamp(0.5 - dOuter, 0.0, 1.0);
  vec4 t = u_hasTex ? texture(u_tex, v_uv) : vec4(u_fill, 1.0);
  vec3 img = t.rgb;
  if (u_hasFilter) img = applyFilter(img, clamp(v_local / (2.0 * u_imgHalf) + 0.5, 0.0, 1.0));
  float alpha;
  vec3 col;
  if (u_border > 0.0) {
    float rInner = min(max(0.0, rOuter - u_border), min(u_imgHalf.x, u_imgHalf.y));
    float aInner = clamp(0.5 - sdRoundBox(v_local, u_imgHalf, rInner), 0.0, 1.0) * t.a;
    col = mix(u_borderColor, img, aInner);
    alpha = aOuter;
  } else {
    col = img;
    alpha = aOuter * t.a;
  }
  o = vec4(col * alpha, alpha);
}`;

const QUAD_VS = `#version 300 es
in vec2 a_pos;
uniform vec4 u_rect;
uniform vec2 u_res;
uniform bool u_flipV;
out vec2 v_uv;
void main() {
  vec2 p = u_rect.xy + a_pos * u_rect.zw;
  gl_Position = vec4(p.x / u_res.x * 2.0 - 1.0, 1.0 - p.y / u_res.y * 2.0, 0.0, 1.0);
  v_uv = u_flipV ? vec2(a_pos.x, 1.0 - a_pos.y) : a_pos;
}`;

/** Cópia com escurecimento (fundo sem desfoque, ampliação do desfoque, textos). */
const COPY_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_dim;
out vec4 o;
void main() {
  vec4 t = texture(u_tex, v_uv);
  o = vec4(t.rgb * (1.0 - u_dim), t.a);
}`;

/** Gaussiano de 9 amostras (5 leituras com filtro linear) numa direção. */
const BLUR_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_dir;
out vec4 o;
void main() {
  vec3 c = texture(u_tex, v_uv).rgb * 0.2270270270;
  c += texture(u_tex, v_uv + u_dir * 1.3846153846).rgb * 0.3162162162;
  c += texture(u_tex, v_uv - u_dir * 1.3846153846).rgb * 0.3162162162;
  c += texture(u_tex, v_uv + u_dir * 3.2307692308).rgb * 0.0702702703;
  c += texture(u_tex, v_uv - u_dir * 3.2307692308).rgb * 0.0702702703;
  o = vec4(c, 1.0);
}`;

const FILTER_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
${FILTER_GLSL}
out vec4 o;
void main() {
  vec2 uv = vec2(v_uv.x, 1.0 - v_uv.y);
  o = vec4(applyFilter(texture(u_tex, v_uv).rgb, uv), 1.0);
}`;

function parseColor(color: string): [number, number, number] {
  const hex = color.replace("#", "");
  const full = hex.length === 3 ? hex.replace(/./g, (c) => c + c) : hex.padEnd(6, "0").slice(0, 6);
  const n = Number.parseInt(full, 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

interface Target {
  fb: WebGLFramebuffer;
  tex: WebGLTexture;
  size: Size;
}

export function createCollageRenderer(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  opts: { preserveDrawingBuffer?: boolean } = {},
): CollageRenderer {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    premultipliedAlpha: true,
    preserveDrawingBuffer: opts.preserveDrawingBuffer ?? false,
  }) as WebGL2RenderingContext | null;
  if (!gl) throw new Error("WebGL2 indisponível");

  const shaders: WebGLShader[] = [];
  const compile = (type: number, src: string) => {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh) ?? "shader");
    shaders.push(sh);
    return sh;
  };
  const link = (vsSrc: string, fsSrc: string) => {
    const p = gl.createProgram()!;
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vsSrc));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fsSrc));
    gl.bindAttribLocation(p, 0, "a_pos");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "link");
    const loc = (name: string) => gl.getUniformLocation(p, name);
    return { p, loc };
  };
  const filterLocs = (prog: { loc: (n: string) => WebGLUniformLocation | null }) =>
    Object.fromEntries(FILTER_KEYS.map((k) => [k, prog.loc(FILTER_UNIFORMS[k])])) as Record<
      keyof FilterAdjust,
      WebGLUniformLocation | null
    >;

  const item = link(ITEM_VS, ITEM_FS);
  const IU = {
    res: item.loc("u_res"),
    center: item.loc("u_center"),
    half: item.loc("u_half"),
    imgHalf: item.loc("u_imgHalf"),
    angle: item.loc("u_angle"),
    uv0: item.loc("u_uv0"),
    uvX: item.loc("u_uvX"),
    uvY: item.loc("u_uvY"),
    tex: item.loc("u_tex"),
    hasTex: item.loc("u_hasTex"),
    fill: item.loc("u_fill"),
    border: item.loc("u_border"),
    borderColor: item.loc("u_borderColor"),
    radius: item.loc("u_radius"),
    shadowPass: item.loc("u_shadowPass"),
    shadowBlur: item.loc("u_shadowBlur"),
    shadowAlpha: item.loc("u_shadowAlpha"),
    hasFilter: item.loc("u_hasFilter"),
    aspect: item.loc("u_fAspect"),
    params: filterLocs(item),
  };
  const quadProgram = (fs: string) => {
    const prog = link(QUAD_VS, fs);
    return {
      ...prog,
      rect: prog.loc("u_rect"),
      res: prog.loc("u_res"),
      flipV: prog.loc("u_flipV"),
      tex: prog.loc("u_tex"),
    };
  };
  const copy = quadProgram(COPY_FS);
  const copyDim = copy.loc("u_dim");
  const blur = quadProgram(BLUR_FS);
  const blurDir = blur.loc("u_dir");
  const filter = quadProgram(FILTER_FS);
  const filterAspect = filter.loc("u_fAspect");
  const filterParams = filterLocs(filter);

  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const maxSize = Math.min(
    gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
    gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number,
    ...((gl.getParameter(gl.MAX_VIEWPORT_DIMS) as Int32Array | null) ?? [16384]),
  );

  const newTexture = (minFilter: number) => {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  };

  const textures = new Map<string, { tex: WebGLTexture; uploaded: TexImageSource | null }>();
  const textureFor = (key: string, source: TexImageSource): WebGLTexture => {
    let entry = textures.get(key);
    if (!entry) {
      entry = { tex: newTexture(gl.LINEAR_MIPMAP_LINEAR), uploaded: null };
      textures.set(key, entry);
    }
    gl.bindTexture(gl.TEXTURE_2D, entry.tex);
    if (entry.uploaded !== source) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      entry.uploaded = source;
    }
    return entry.tex;
  };

  let overlayTex: { tex: WebGLTexture; version: number; source: TexImageSource | null } | null = null;

  const newTarget = (size: Size): Target => {
    const tex = newTexture(gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, size.width, size.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { fb, tex, size: { ...size } };
  };
  const freeTarget = (t: Target | null) => {
    if (!t) return;
    gl.deleteFramebuffer(t.fb);
    gl.deleteTexture(t.tex);
  };
  const sized = (t: Target | null, size: Size): Target => {
    if (t && t.size.width === size.width && t.size.height === size.height) return t;
    freeTarget(t);
    return newTarget(size);
  };

  /** Quadro completo antes do filtro (só existe enquanto há filtro ativo). */
  let frameTarget: Target | null = null;
  /** Dois alvos pequenos para o desfoque do fundo (ida e volta). */
  let blurA: Target | null = null;
  let blurB: Target | null = null;

  const bind = (fb: WebGLFramebuffer | null, size: Size) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.viewport(0, 0, size.width, size.height);
  };

  type Quad = typeof copy;
  const drawQuad = (prog: Quad, tex: WebGLTexture, rect: Rect, res: Size, flipV: boolean) => {
    gl.uniform2f(prog.res, res.width, res.height);
    gl.uniform4f(prog.rect, rect.x, rect.y, rect.w, rect.h);
    gl.uniform1i(prog.flipV, flipV ? 1 : 0);
    gl.uniform1i(prog.tex, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  /** Imagem de fundo em "cover"; com desfoque, passa por alvos reduzidos. */
  const drawBackdrop = (bd: SceneBackdrop, out: Size, fb: WebGLFramebuffer | null) => {
    const tex = textureFor(bd.key, bd.source);
    const dim = Math.min(1, Math.max(0, bd.dim));
    gl.disable(gl.BLEND);
    if (bd.blur <= 0.001) {
      gl.useProgram(copy.p);
      gl.uniform1f(copyDim, dim);
      drawQuad(copy, tex, fitRect(bd.size, out, "cover"), out, false);
      return;
    }
    const f = 1 + Math.min(1, bd.blur) * 15;
    const small = { width: Math.max(8, Math.round(out.width / f)), height: Math.max(8, Math.round(out.height / f)) };
    blurA = sized(blurA, small);
    blurB = sized(blurB, small);
    const a = blurA;
    const b = blurB;
    bind(a.fb, small);
    gl.useProgram(copy.p);
    gl.uniform1f(copyDim, 0);
    drawQuad(copy, tex, fitRect(bd.size, small, "cover"), small, false);
    gl.useProgram(blur.p);
    const full = { x: 0, y: 0, w: small.width, h: small.height };
    for (let i = 0; i < 2; i++) {
      bind(b.fb, small);
      gl.uniform2f(blurDir, 1 / small.width, 0);
      drawQuad(blur, a.tex, full, small, true);
      bind(a.fb, small);
      gl.uniform2f(blurDir, 0, 1 / small.height);
      drawQuad(blur, b.tex, full, small, true);
    }
    bind(fb, out);
    gl.useProgram(copy.p);
    gl.uniform1f(copyDim, dim);
    drawQuad(copy, a.tex, { x: 0, y: 0, w: out.width, h: out.height }, out, true);
  };

  const drawItems = (scene: CollageScene) => {
    const { width, height } = scene.size;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(item.p);
    gl.uniform2f(IU.res, width, height);
    gl.uniform1i(IU.tex, 0);
    gl.activeTexture(gl.TEXTURE0);
    const fill = parseColor(scene.placeholder ?? "#808080");
    gl.uniform3f(IU.fill, fill[0], fill[1], fill[2]);
    const short = Math.min(width, height);

    for (const it of scene.items) {
      const outerW = it.hw + it.border;
      const outerH = it.hh + it.border;
      gl.uniform1f(IU.angle, it.angle);
      gl.uniform2f(IU.imgHalf, Math.max(0.5, it.hw), Math.max(0.5, it.hh));
      gl.uniform1f(IU.border, Math.max(0, it.border));
      gl.uniform1f(IU.radius, Math.max(0, it.radius));

      if (it.shadow > 0.001) {
        const blurPx = short * 0.012 * (0.5 + it.shadow);
        gl.uniform1i(IU.shadowPass, 1);
        gl.uniform1f(IU.shadowBlur, blurPx);
        gl.uniform1f(IU.shadowAlpha, 0.55 * Math.min(1, it.shadow));
        gl.uniform2f(IU.center, it.cx, it.cy + short * 0.008 * (0.5 + it.shadow));
        gl.uniform2f(IU.half, outerW + blurPx * 2, outerH + blurPx * 2);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      const has = !!(it.key && it.source);
      if (has) textureFor(it.key!, it.source!);
      const [br, bg, bb] = parseColor(it.borderColor);
      gl.uniform1i(IU.shadowPass, 0);
      gl.uniform1i(IU.hasTex, has ? 1 : 0);
      gl.uniform3f(IU.borderColor, br, bg, bb);
      // Meio pixel a mais: o antisserrilhado da borda externa fica inteiro dentro do quadrilátero.
      gl.uniform2f(IU.center, it.cx, it.cy);
      gl.uniform2f(IU.half, outerW + (it.angle ? 1 : 0), outerH + (it.angle ? 1 : 0));
      gl.uniform2f(IU.uv0, it.uv.o[0], it.uv.o[1]);
      gl.uniform2f(IU.uvX, it.uv.x[0], it.uv.x[1]);
      gl.uniform2f(IU.uvY, it.uv.y[0], it.uv.y[1]);
      gl.uniform1i(IU.hasFilter, it.filter ? 1 : 0);
      if (it.filter) {
        gl.uniform1f(IU.aspect, it.hw / Math.max(0.5, it.hh));
        for (const k of FILTER_KEYS) gl.uniform1f(IU.params[k], it.filter[k]);
      }
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
  };

  const drawOverlay = (overlay: SceneOverlay, size: Size) => {
    if (!overlayTex) overlayTex = { tex: newTexture(gl.LINEAR), version: -1, source: null };
    gl.bindTexture(gl.TEXTURE_2D, overlayTex.tex);
    if (overlayTex.version !== overlay.version || overlayTex.source !== overlay.source) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, overlay.source);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      overlayTex.version = overlay.version;
      overlayTex.source = overlay.source;
    }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(copy.p);
    gl.uniform1f(copyDim, 0);
    drawQuad(copy, overlayTex.tex, { x: 0, y: 0, w: size.width, h: size.height }, size, false);
  };

  return {
    maxSize,
    render(scene) {
      if (gl.isContextLost()) return;
      const { width, height } = scene.size;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      const filtered = !isNeutralFilter(scene.filter);
      if (filtered) frameTarget = sized(frameTarget, scene.size);
      const fb = filtered && frameTarget ? frameTarget.fb : null;

      // Passe 1: fundo + fotos.
      bind(fb, scene.size);
      const [br, bg, bb] = parseColor(scene.background);
      gl.disable(gl.BLEND);
      gl.clearColor(br, bg, bb, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (scene.backdrop) drawBackdrop(scene.backdrop, scene.size, fb);
      drawItems(scene);

      // Passe 2: filtro sobre tudo.
      if (filtered && frameTarget) {
        bind(null, scene.size);
        gl.disable(gl.BLEND);
        gl.useProgram(filter.p);
        gl.uniform1f(filterAspect, width / height);
        for (const k of FILTER_KEYS) gl.uniform1f(filterParams[k], scene.filter[k]);
        drawQuad(filter, frameTarget.tex, { x: 0, y: 0, w: width, h: height }, scene.size, true);
      }

      if (scene.overlay) drawOverlay(scene.overlay, scene.size);
    },
    retain(keep) {
      for (const [key, entry] of textures) {
        if (!keep.has(key)) {
          gl.deleteTexture(entry.tex);
          textures.delete(key);
        }
      }
    },
    dispose(opts) {
      for (const entry of textures.values()) gl.deleteTexture(entry.tex);
      textures.clear();
      if (overlayTex) gl.deleteTexture(overlayTex.tex);
      overlayTex = null;
      freeTarget(frameTarget);
      freeTarget(blurA);
      freeTarget(blurB);
      frameTarget = blurA = blurB = null;
      gl.deleteBuffer(vbo);
      gl.deleteVertexArray(vao);
      for (const p of [item.p, copy.p, blur.p, filter.p]) gl.deleteProgram(p);
      for (const sh of shaders) gl.deleteShader(sh);
      // Por padrão mantém o contexto: o mesmo canvas pode ganhar outro renderizador (StrictMode).
      if (opts?.releaseContext) gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}

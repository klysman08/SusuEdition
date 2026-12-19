/**
 * Photo Collage (M6): layouts, estilo livre, ajustes por foto, cena e renderizador.
 * Sem React; usado pelo preview e pelo worker de export.
 */
export * from "./crop";
export * from "./edit";
export * from "./export-protocol";
export * from "./free";
export * from "./layout";
export * from "./scene";
export * from "./templates";
export * from "./text";
export {
  createCollageRenderer,
  type CollageRenderer,
  type CollageScene,
  type SceneBackdrop,
  type SceneItem,
  type SceneOverlay,
} from "./renderer";

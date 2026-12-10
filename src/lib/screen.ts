/** Tela larga (painel ao lado do palco nos editores). */
export const isWideScreen = () => typeof matchMedia === "function" && matchMedia("(min-width: 1024px)").matches;

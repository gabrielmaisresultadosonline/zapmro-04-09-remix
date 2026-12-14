export const FLOW_EDITOR_COMPACT_MAX_WIDTH = 1024;

export function isCompactFlowEditorViewport(width: number): boolean {
  return width <= FLOW_EDITOR_COMPACT_MAX_WIDTH;
}

/** O conversor WASM pode consumir memória suficiente para o navegador móvel recarregar a aba. */
export function shouldDeferFlowAudioConversion(compactViewport: boolean, conversionRunning: boolean): boolean {
  return compactViewport || conversionRunning;
}

export function shouldRequestFlowEditorLandscape(hasTouch: boolean, compactViewport: boolean): boolean {
  return hasTouch && compactViewport;
}

type OrientationWithLock = ScreenOrientation & {
  lock?: (orientation: 'landscape') => Promise<void>;
};

let editorRequestedFullscreen = false;

/**
 * A orientação só pode ser travada por um gesto do usuário. Android normalmente
 * exige tela cheia; iPhone pode não oferecer o recurso e mantém o editor responsivo.
 */
export async function requestFlowEditorLandscape(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  const hasTouch = navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches;
  if (!shouldRequestFlowEditorLandscape(hasTouch, isCompactFlowEditorViewport(window.innerWidth))) return false;

  const orientation = window.screen.orientation as OrientationWithLock | undefined;
  if (!orientation?.lock) return false;

  if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      editorRequestedFullscreen = true;
    } catch {
      // Alguns navegadores permitem girar sem tela cheia; tentamos mesmo assim.
    }
  }

  try {
    await orientation.lock('landscape');
    return true;
  } catch {
    return false;
  }
}

export async function releaseFlowEditorLandscape(): Promise<void> {
  if (typeof window !== 'undefined') {
    try { window.screen.orientation?.unlock(); } catch { /* navegador sem suporte */ }
  }
  if (editorRequestedFullscreen && typeof document !== 'undefined' && document.fullscreenElement) {
    try { await document.exitFullscreen(); } catch { /* a tela cheia já foi encerrada */ }
  }
  editorRequestedFullscreen = false;
}

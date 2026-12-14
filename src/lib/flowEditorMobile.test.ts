import { describe, expect, it } from 'vitest';
import {
  isCompactFlowEditorViewport,
  shouldDeferFlowAudioConversion,
  shouldRequestFlowEditorLandscape,
} from './flowEditorMobile';

describe('editor de fluxos em celular e tablet', () => {
  it('reconhece celular e tablet como telas compactas, inclusive tablet em paisagem', () => {
    expect(isCompactFlowEditorViewport(390)).toBe(true);
    expect(isCompactFlowEditorViewport(768)).toBe(true);
    expect(isCompactFlowEditorViewport(1024)).toBe(true);
    expect(isCompactFlowEditorViewport(1280)).toBe(false);
  });

  it('não inicia conversão pesada automaticamente em tela compacta', () => {
    expect(shouldDeferFlowAudioConversion(true, false)).toBe(true);
    expect(shouldDeferFlowAudioConversion(false, false)).toBe(false);
  });

  it('não inicia outra conversão enquanto uma já está em andamento', () => {
    expect(shouldDeferFlowAudioConversion(false, true)).toBe(true);
  });

  it('só solicita horizontal em aparelho com toque e tela compacta', () => {
    expect(shouldRequestFlowEditorLandscape(true, true)).toBe(true);
    expect(shouldRequestFlowEditorLandscape(false, true)).toBe(false);
    expect(shouldRequestFlowEditorLandscape(true, false)).toBe(false);
  });
});

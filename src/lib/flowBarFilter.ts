export type FlowBarFilterItem = { name: string };

/** Minúsculas, sem acentos e sem espaços nas pontas, para comparar títulos com o que foi digitado. */
export function normalizeFlowText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

/**
 * Filtra os botões de fluxo pelo texto digitado na conversa.
 *
 * Sem texto, ou quando nenhuma palavra aparece em nenhum título, mostra todos os
 * fluxos — igual à barra antes de qualquer digitação.
 */
export function filterFlowsByQuery<T extends FlowBarFilterItem>(
  flows: readonly T[],
  query: string,
): T[] {
  const needle = normalizeFlowText(query);
  if (!needle) return [...flows];

  const matches = flows.filter(flow => normalizeFlowText(flow.name).includes(needle));
  return matches.length > 0 ? matches : [...flows];
}

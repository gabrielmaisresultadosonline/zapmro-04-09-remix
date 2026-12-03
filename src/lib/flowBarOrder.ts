export type FlowOrderItem = { id: string };

/** Mantém fluxos sem posição salva no fim, preservando sua ordem original. */
export function orderFlowsByPreference<T extends FlowOrderItem>(
  flows: readonly T[],
  order: readonly string[],
): T[] {
  const positions = new Map(order.map((id, index) => [id, index]));

  return flows
    .map((flow, originalIndex) => ({ flow, originalIndex }))
    .sort((a, b) => {
      const aPosition = positions.get(a.flow.id);
      const bPosition = positions.get(b.flow.id);
      if (aPosition === undefined && bPosition === undefined) return a.originalIndex - b.originalIndex;
      if (aPosition === undefined) return 1;
      if (bPosition === undefined) return -1;
      return aPosition - bPosition;
    })
    .map(({ flow }) => flow);
}

export function moveFlowToPosition(
  ids: readonly string[],
  fromIndex: number,
  toIndex: number,
): string[] {
  const next = [...ids];
  if (
    !Number.isInteger(fromIndex) ||
    !Number.isInteger(toIndex) ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= next.length ||
    toIndex >= next.length ||
    fromIndex === toIndex
  ) {
    return next;
  }

  const [moved] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, moved);
  return next;
}

export function moveFlowById(
  ids: readonly string[],
  activeId: string,
  overId: string,
): string[] {
  return moveFlowToPosition(ids, ids.indexOf(activeId), ids.indexOf(overId));
}

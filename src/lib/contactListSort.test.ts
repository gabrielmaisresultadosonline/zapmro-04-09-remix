import { describe, expect, it } from 'vitest';
import { sortAndFilterContactList } from './contactListSort';

const now = Date.parse('2026-12-07T12:00:00Z');
const rows = [
  { id: 'a', name: 'Bruno', created_at: '2026-12-07T10:00:00Z' },
  { id: 'b', name: 'Ana', created_at: '2026-12-03T10:00:00Z' },
  { id: 'c', name: 'Carla', created_at: '2026-10-01T10:00:00Z' },
];

describe('lista de contatos', () => {
  it('mostra primeiro os últimos contatos salvos', () => {
    expect(sortAndFilterContactList(rows, 'recent_saved', 'all', now).map((r) => r.id)).toEqual(['a', 'b', 'c']);
  });
  it('filtra os salvos nos últimos 7 dias', () => {
    expect(sortAndFilterContactList(rows, 'recent_saved', '7d', now).map((r) => r.id)).toEqual(['a', 'b']);
  });
  it('ordena por nome', () => {
    expect(sortAndFilterContactList(rows, 'name', 'all', now).map((r) => r.id)).toEqual(['b', 'a', 'c']);
  });
});

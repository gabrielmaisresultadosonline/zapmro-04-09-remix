import { describe, expect, it } from 'vitest';

import { filterFlowsByQuery, normalizeFlowText } from './flowBarFilter';

const flows = [
  { id: '1', name: 'WhatsApp Boas-vindas' },
  { id: '2', name: 'Recuperação de Carrinho' },
  { id: '3', name: 'E-mail de Orçamento' },
];

describe('filterFlowsByQuery', () => {
  it('mostra todos os fluxos quando nada foi digitado', () => {
    expect(filterFlowsByQuery(flows, '')).toEqual(flows);
    expect(filterFlowsByQuery(flows, '   ')).toEqual(flows);
  });

  it('mostra só os fluxos com a palavra no título', () => {
    expect(filterFlowsByQuery(flows, 'Whatsapp').map(f => f.id)).toEqual(['1']);
  });

  it('ignora maiúsculas, minúsculas e acentos', () => {
    expect(filterFlowsByQuery(flows, 'WHATSAPP').map(f => f.id)).toEqual(['1']);
    expect(filterFlowsByQuery(flows, 'recuperacao').map(f => f.id)).toEqual(['2']);
    expect(filterFlowsByQuery(flows, 'E-mail').map(f => f.id)).toEqual(['3']);
  });

  it('mostra todos de novo quando a palavra não está em nenhum título', () => {
    expect(filterFlowsByQuery(flows, 'oi tudo bem')).toEqual(flows);
    expect(filterFlowsByQuery(flows, 'zzz')).toEqual(flows);
  });

  it('mantém a ordem recebida quando mais de um fluxo combina', () => {
    const many = [
      { id: 'a', name: 'WhatsApp Pós-venda' },
      { id: 'b', name: 'Carrinho' },
      { id: 'c', name: 'WhatsApp Cobrança' },
    ];
    expect(filterFlowsByQuery(many, 'whatsapp').map(f => f.id)).toEqual(['a', 'c']);
  });
});

describe('normalizeFlowText', () => {
  it('remove acentos e espaços das pontas', () => {
    expect(normalizeFlowText('  E-mail de Orçamento ')).toBe('e-mail de orcamento');
  });
});

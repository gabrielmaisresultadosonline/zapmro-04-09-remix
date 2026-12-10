import { describe, expect, it } from 'vitest';
import { canExportGoogleContact, googleExportName } from '../../supabase/functions/_shared/google-contact-policy';

describe('exportação opcional de contatos ao Google', () => {
  it('desligado não exporta nomes automáticos do WhatsApp nem google_dirty sem renomeação', () => {
    expect(canExportGoogleContact({ name: 'Perfil WhatsApp', wa_id: '5511999999999', metadata: { google_dirty: true } }, false)).toBe(false);
  });
  it('desligado exporta contato com nome alterado manualmente', () => {
    expect(canExportGoogleContact({ name: 'Gabriel', wa_id: '5511999999999', metadata: { user_renamed: true } }, false)).toBe(true);
  });
  it('desligado não exporta contato salvo somente pelo número', () => {
    expect(canExportGoogleContact({ name: '5511999999999', wa_id: '5511999999999' }, false)).toBe(false);
  });
  it('ligado exporta recebidos sem nome usando o número', () => {
    const contact = { name: ' ', wa_id: '5511999999999' };
    expect(canExportGoogleContact(contact, true)).toBe(true);
    expect(googleExportName(contact)).toBe('5511999999999');
  });
  it('ligado mantém o nome informado no contato', () => {
    expect(googleExportName({ name: 'Gabriel', wa_id: '5511999999999', metadata: { user_renamed: true } })).toBe('Gabriel');
  });
  it('ligado usa o número quando o nome veio automaticamente do perfil WhatsApp', () => {
    expect(googleExportName({ name: 'Perfil WhatsApp', wa_id: '5511999999999' })).toBe('5511999999999');
  });
  it('alterar a opção não modifica nem apaga o contato no CRM', () => {
    const contact = { name: '', wa_id: '5511999999999', metadata: {} };
    const before = structuredClone(contact);
    canExportGoogleContact(contact, true);
    canExportGoogleContact(contact, false);
    expect(contact).toEqual(before);
  });
});
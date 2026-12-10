type Contact = { name?: string | null; wa_id?: string | null; metadata?: Record<string, unknown> | null };

export function canExportGoogleContact(contact: Contact, saveAll: boolean): boolean {
  if (!String(contact.wa_id || '').trim()) return false;
  if (saveAll) return true;
  const name = String(contact.name || '').trim();
  return !!name && name !== String(contact.wa_id || '').trim()
    && String(contact.metadata?.user_renamed) === 'true';
}

export function googleExportName(contact: Contact): string {
  return canExportGoogleContact(contact, false)
    ? String(contact.name || '').trim()
    : String(contact.wa_id || '').trim();
}
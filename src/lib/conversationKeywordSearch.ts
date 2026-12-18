import { supabase } from "@/integrations/supabase/client";

export type ConversationKeywordContact = {
  id: string;
  name?: string | null;
  wa_id?: string | null;
  [key: string]: unknown;
};

export type ConversationKeywordMessageRow = {
  id: string;
  contact_id: string | null;
  content: string | null;
  created_at: string | null;
  direction: string | null;
  crm_contacts?: ConversationKeywordContact | ConversationKeywordContact[] | null;
};

export type ConversationKeywordResult = {
  messageId: string;
  contactId: string;
  contact: ConversationKeywordContact;
  line: string;
  createdAt: string | null;
  direction: string | null;
};

type SearchConversationMessagesArgs = {
  query: string;
  userId: string;
  activeNumberId: string | null;
  primaryNumberId: string | null;
};

/** Impede que %, _ e barra digitados pelo usuário virem curingas da consulta. */
export function escapeConversationSearchPattern(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

/** Devolve a linha completa, não apenas um recorte ao redor da palavra. */
export function firstLineContainingKeyword(content: unknown, query: string): string {
  const needle = query.trim().toLocaleLowerCase("pt-BR");
  if (!needle) return "";

  const lines = String(content ?? "").split(/\r\n|\r|\n/);
  return lines.find((line) => line.toLocaleLowerCase("pt-BR").includes(needle))?.trim() ?? "";
}

/**
 * Uma conversa aparece uma única vez, pela mensagem mais recente que combina.
 * O contato carregado na tela tem prioridade para manter nomes e dados atuais.
 */
export function buildConversationKeywordResults(
  rows: ConversationKeywordMessageRow[],
  query: string,
  contacts: ConversationKeywordContact[],
): ConversationKeywordResult[] {
  const contactsById = new Map(contacts.map((contact) => [contact.id, contact]));
  const resultsByContact = new Map<string, ConversationKeywordResult>();
  const newestFirst = [...rows].sort((a, b) => {
    const aTime = a.created_at ? new Date(a.created_at).getTime() : 0;
    const bTime = b.created_at ? new Date(b.created_at).getTime() : 0;
    return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
  });

  for (const row of newestFirst) {
    if (!row.contact_id || resultsByContact.has(row.contact_id)) continue;
    const joinedContact = Array.isArray(row.crm_contacts) ? row.crm_contacts[0] : row.crm_contacts;
    const contact = contactsById.get(row.contact_id) ?? joinedContact;
    if (!contact) continue;

    const line = firstLineContainingKeyword(row.content, query);
    if (!line) continue;

    resultsByContact.set(row.contact_id, {
      messageId: row.id,
      contactId: row.contact_id,
      contact,
      line,
      createdAt: row.created_at,
      direction: row.direction,
    });
  }

  return Array.from(resultsByContact.values());
}

/** Busca somente mensagens do cadastro e do WhatsApp que está aberto na aba. */
export async function searchConversationMessages({
  query,
  userId,
  activeNumberId,
  primaryNumberId,
}: SearchConversationMessagesArgs): Promise<ConversationKeywordMessageRow[]> {
  const text = query.trim();
  if (!text || !userId) return [];

  const filtered = supabase
    .from("crm_messages")
    .select("id, contact_id, content, created_at, direction, crm_contacts(*)")
    .eq("user_id", userId)
    .or("is_deleted.is.null,is_deleted.eq.false")
    .ilike("content", `%${escapeConversationSearchPattern(text)}%`);

  const scoped = !activeNumberId
    ? filtered
    : activeNumberId === primaryNumberId
      ? filtered.or(`whatsapp_number_id.eq.${activeNumberId},whatsapp_number_id.is.null`)
      : filtered.eq("whatsapp_number_id", activeNumberId);

  const { data, error } = await scoped
    .order("created_at", { ascending: false })
    .limit(2000);

  if (error) throw error;
  return (data ?? []) as unknown as ConversationKeywordMessageRow[];
}

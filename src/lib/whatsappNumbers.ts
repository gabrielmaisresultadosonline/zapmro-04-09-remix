import { supabase } from "@/integrations/supabase/client";
import { setActiveWhatsAppNumberId } from "@/lib/activeNumberContext";

/**
 * Suporte a múltiplos números de WhatsApp dentro do mesmo cadastro.
 *
 * O admin libera a quantidade em `crm_profiles.max_whatsapp_numbers`.
 * Cada número fica em `crm_whatsapp_numbers` com credenciais próprias e
 * uma senha opcional. Ao escolher um número, suas credenciais são
 * aplicadas em `crm_settings` (fonte usada por todo o CRM/edge functions).
 */
export interface WhatsAppNumberRecord {
  id: string;
  user_id: string;
  label: string | null;
  meta_access_token: string | null;
  meta_phone_number_id: string | null;
  meta_waba_id: string | null;
  meta_business_id: string | null;
  meta_app_id: string | null;
  meta_app_secret: string | null;
  meta_display_phone_number: string | null;
  meta_verified_name: string | null;
  access_pin: string | null;
  is_active: boolean;
  created_at?: string;
}

const activeKey = (userId: string) => `crm_active_number_${userId}`;
const reconnectKey = (userId: string) => `crm_reconnect_number_${userId}`;

/** Marca qual caixa desconectada deve receber a próxima conexão da Meta. */
export function setReconnectTarget(userId: string, numberId: string) {
  try { localStorage.setItem(reconnectKey(userId), numberId); } catch { /* noop */ }
}
export function getReconnectTarget(userId: string): string | null {
  try { return localStorage.getItem(reconnectKey(userId)); } catch { return null; }
}
export function clearReconnectTarget(userId: string) {
  try { localStorage.removeItem(reconnectKey(userId)); } catch { /* noop */ }
}
const unlockedKey = (userId: string, numberId: string) =>
  `crm_number_unlocked_${userId}_${numberId}`;

export function getActiveNumberId(userId: string): string | null {
  try {
    return sessionStorage.getItem(activeKey(userId));
  } catch {
    return null;
  }
}

export function setActiveNumberId(userId: string, numberId: string | null) {
  try {
    // Por aba: trocar o número num navegador nunca muda o outro.
    if (numberId) sessionStorage.setItem(activeKey(userId), numberId);
    else sessionStorage.removeItem(activeKey(userId));
  } catch {
    /* storage indisponível — segue sem persistir */
  }
  // Espelha no contexto global usado pelas consultas e pelas Edge Functions.
  setActiveWhatsAppNumberId(numberId);
}

/** Busca um número específico do cadastro (usado ao restaurar a escolha). */
export async function fetchNumberById(
  userId: string,
  numberId: string
): Promise<WhatsAppNumberRecord | null> {
  const numbers = await fetchUserNumbers(userId);
  return numbers.find((n) => n.id === numberId) ?? null;
}

export function isNumberUnlocked(userId: string, numberId: string): boolean {
  try {
    return sessionStorage.getItem(unlockedKey(userId, numberId)) === "1";
  } catch {
    return false;
  }
}

export function markNumberUnlocked(userId: string, numberId: string) {
  try {
    sessionStorage.setItem(unlockedKey(userId, numberId), "1");
  } catch {
    /* noop */
  }
}

export async function fetchMaxWhatsAppNumbers(userId: string): Promise<number> {
  const { data, error } = await supabase
    .from("crm_profiles")
    .select("max_whatsapp_numbers")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return 1;
  const value = Number((data as any)?.max_whatsapp_numbers ?? 1);
  return Number.isFinite(value) && value > 0 ? value : 1;
}

const numbersCacheKey = (userId: string) => `crm_numbers_cache_${userId}`;

function readNumbersCache(userId: string): WhatsAppNumberRecord[] | null {
  try {
    const raw = localStorage.getItem(numbersCacheKey(userId));
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) ? (parsed as WhatsAppNumberRecord[]) : null;
  } catch {
    return null;
  }
}

function writeNumbersCache(userId: string, list: WhatsAppNumberRecord[]) {
  try { localStorage.setItem(numbersCacheKey(userId), JSON.stringify(list)); } catch { /* noop */ }
}

/** Uma tentativa com tempo limite, para o banco lento não travar a tela. */
async function queryNumbersOnce(userId: string, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const { data, error } = await supabase
      .from("crm_whatsapp_numbers" as any)
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: true })
      .abortSignal(controller.signal);
    if (error) throw new Error(error.message || "falha ao listar números");
    return (data || []) as unknown as WhatsAppNumberRecord[];
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Lista os números com novas tentativas. Lança erro quando o servidor não
 * responde — nunca confunde "servidor lento" com "nenhum número".
 */
export async function fetchUserNumbersStrict(userId: string): Promise<WhatsAppNumberRecord[]> {
  const timeouts = [12_000, 20_000, 30_000];
  let lastError: unknown = null;
  for (let i = 0; i < timeouts.length; i++) {
    try {
      const list = await queryNumbersOnce(userId, timeouts[i]);
      writeNumbersCache(userId, list);
      return list;
    } catch (err) {
      lastError = err;
      console.warn(`[whatsappNumbers] tentativa ${i + 1} falhou:`, (err as Error)?.message);
      if (i < timeouts.length - 1) await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Servidor não respondeu");
}

/** Últimos números conhecidos deste cadastro (abre a tela na hora). */
export function getCachedUserNumbers(userId: string): WhatsAppNumberRecord[] | null {
  return readNumbersCache(userId);
}

export async function fetchUserNumbers(userId: string): Promise<WhatsAppNumberRecord[]> {
  try {
    return await fetchUserNumbersStrict(userId);
  } catch (err) {
    console.warn("[whatsappNumbers] falha ao listar números:", (err as Error)?.message);
    return readNumbersCache(userId) ?? [];
  }
}

/**
 * Garante que a conexão atual de `crm_settings` exista na lista de números.
 * Chamado após o Embedded Signup para registrar automaticamente o número
 * recém-conectado sem exigir nenhuma ação extra do usuário.
 */
export async function syncSettingsIntoNumbers(
  userId: string,
  settings: any
): Promise<WhatsAppNumberRecord[]> {
  if (!settings?.meta_phone_number_id || !settings?.meta_access_token) {
    return fetchUserNumbers(userId);
  }

  const existing = await fetchUserNumbers(userId);
  let match = existing.find(
    (n) => n.meta_phone_number_id === settings.meta_phone_number_id
  );
  // "Reconectar": a nova conexão entra na MESMA caixa desconectada, mantendo
  // conversas, contatos e fluxos (todos ligados ao id da caixa).
  const reconnectId = getReconnectTarget(userId);
  if (reconnectId) {
    const target = existing.find((n) => n.id === reconnectId && !isNumberConnected(n));
    if (!match && target) match = target;
    clearReconnectTarget(userId);
  }

  const payload = {
    user_id: userId,
    label:
      match?.label ||
      settings.meta_verified_name ||
      settings.meta_display_phone_number ||
      "WhatsApp",
    meta_access_token: settings.meta_access_token ?? null,
    meta_phone_number_id: settings.meta_phone_number_id ?? null,
    meta_waba_id: settings.meta_waba_id ?? null,
    meta_business_id: settings.meta_business_id ?? null,
    meta_app_id: settings.meta_app_id ?? null,
    meta_app_secret: settings.meta_app_secret ?? null,
    meta_display_phone_number: settings.meta_display_phone_number ?? null,
    meta_verified_name: settings.meta_verified_name ?? null,
    is_active: true,
    updated_at: new Date().toISOString(),
  };

  if (match) {
    await supabase
      .from("crm_whatsapp_numbers" as any)
      .update(payload as any)
      .eq("id", match.id);
  } else {
    await supabase.from("crm_whatsapp_numbers" as any).insert(payload as any);
  }

  return fetchUserNumbers(userId);
}

/** Aplica as credenciais do número escolhido em `crm_settings`. */
export async function activateNumber(
  userId: string,
  record: WhatsAppNumberRecord
): Promise<{ success: boolean; error?: string }> {
  const { error } = await supabase
    .from("crm_settings")
    .update({
      meta_access_token: record.meta_access_token,
      meta_phone_number_id: record.meta_phone_number_id,
      meta_waba_id: record.meta_waba_id,
      meta_business_id: record.meta_business_id,
      meta_app_id: record.meta_app_id,
      meta_app_secret: record.meta_app_secret,
      meta_display_phone_number: record.meta_display_phone_number,
      meta_verified_name: record.meta_verified_name,
      updated_at: new Date().toISOString(),
    } as any)
    .eq("user_id", userId);

  if (error) return { success: false, error: error.message };

  setActiveNumberId(userId, record.id);
  markNumberUnlocked(userId, record.id);
  return { success: true };
}

/** Define/remove a senha de um número (feito pelo próprio usuário). */
export async function setNumberPin(numberId: string, pin: string | null) {
  const { error } = await supabase
    .from("crm_whatsapp_numbers" as any)
    .update({ access_pin: pin && pin.trim() ? pin.trim() : null, updated_at: new Date().toISOString() } as any)
    .eq("id", numberId);
  return { success: !error, error: error?.message };
}

export function describeNumber(record: WhatsAppNumberRecord): string {
  return (
    record.meta_display_phone_number ||
    record.meta_verified_name ||
    record.label ||
    record.meta_phone_number_id ||
    "WhatsApp"
  );
}

/** Número sem credenciais completas = desconectado (dados continuam no cadastro). */
export function isNumberConnected(record: WhatsAppNumberRecord): boolean {
  return Boolean(record.meta_access_token && record.meta_phone_number_id);
}

export interface SavedFlowSummary {
  id: string;
  name: string;
  whatsapp_number_id: string | null;
  archived_from_number_id: string | null;
  archived_from_label: string | null;
}

export interface SavedTemplateSummary {
  id: string;
  name: string;
  category: string | null;
  language: string | null;
  status: string | null;
  components: unknown[];
  is_pix: boolean;
  pix_code: string | null;
  is_carousel: boolean;
  whatsapp_number_id: string | null;
}

/** Lista os fluxos salvos do cadastro (com o número dono de cada um). */
export async function fetchUserFlows(userId: string): Promise<SavedFlowSummary[]> {
  const { data, error } = await supabase
    .from("crm_flows" as any)
    .select("id, name, whatsapp_number_id, archived_from_number_id, archived_from_label")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) {
    console.warn("[whatsappNumbers] falha ao listar fluxos:", error.message);
    return [];
  }
  return (data || []) as unknown as SavedFlowSummary[];
}

export async function fetchUserTemplates(userId: string): Promise<SavedTemplateSummary[]> {
  const { data, error } = await supabase
    .from("crm_templates" as any)
    .select("id, name, category, language, status, components, is_pix, pix_code, is_carousel, whatsapp_number_id")
    .eq("user_id", userId)
    .order("created_at", { ascending: true });
  if (error) {
    console.warn("[whatsappNumbers] falha ao listar templates:", error.message);
    return [];
  }
  return (data || []) as unknown as SavedTemplateSummary[];
}

export async function copyFlowsToNumber(
  userId: string,
  flowIds: string[],
  targetNumberId: string,
): Promise<{ success: boolean; count: number; error?: string }> {
  const { data, error } = await (supabase as any).rpc("crm_copy_flows_to_number", {
    p_user_id: userId,
    p_flow_ids: flowIds,
    p_target_number_id: targetNumberId,
  });
  if (error) return { success: false, count: 0, error: error.message };
  return { success: true, count: Number(data?.copied ?? 0) };
}

/** Quantos contatos estão salvos em um WhatsApp do cadastro. */
export async function countNumberContacts(userId: string, numberId: string): Promise<number> {
  const { count, error } = await supabase
    .from("crm_contacts" as any)
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("whatsapp_number_id", numberId);
  if (error) {
    console.warn("[whatsappNumbers] falha ao contar contatos:", error.message);
    return 0;
  }
  return count ?? 0;
}

/**
 * Copia os contatos salvos de um WhatsApp para outro do mesmo cadastro.
 * A origem fica intacta e quem já existe no destino não é duplicado.
 */
export async function copyContactsToNumber(
  userId: string,
  sourceNumberId: string,
  targetNumberId: string,
): Promise<{ success: boolean; copied: number; skipped: number; error?: string }> {
  if (!sourceNumberId || !targetNumberId || sourceNumberId === targetNumberId) {
    return { success: false, copied: 0, skipped: 0, error: "Escolha um WhatsApp de destino diferente da origem" };
  }
  const { data, error } = await (supabase as any).rpc("crm_copy_contacts_to_number", {
    p_user_id: userId,
    p_source_number_id: sourceNumberId,
    p_target_number_id: targetNumberId,
  });
  if (error) return { success: false, copied: 0, skipped: 0, error: error.message };
  return { success: true, copied: Number(data?.copied ?? 0), skipped: Number(data?.skipped ?? 0) };
}

export async function disconnectNumber(
  userId: string,
  numberId: string,
): Promise<{ success: boolean; error?: string }> {
  const { error } = await (supabase as any).rpc("crm_disconnect_whatsapp_number", {
    p_number_id: numberId,
    p_user_id: userId,
  });
  return { success: !error, error: error?.message };
}

export async function deleteNumberPermanently(
  userId: string,
  numberId: string,
): Promise<{ success: boolean; error?: string }> {
  const { error } = await (supabase as any).rpc("crm_delete_whatsapp_number", {
    p_number_id: numberId,
    p_user_id: userId,
  });
  return { success: !error, error: error?.message };
}

/**
 * Move fluxos para outro número do MESMO cadastro. Os passos do fluxo
 * seguem junto (ligados pelo flow_id). Filtra por user_id por segurança.
 */
export async function transferFlowsToNumber(
  userId: string,
  flowIds: string[],
  targetNumberId: string
): Promise<{ success: boolean; count: number; error?: string }> {
  if (flowIds.length === 0) return { success: false, count: 0, error: "Selecione ao menos um fluxo" };
  const { data, error } = await supabase
    .from("crm_flows" as any)
    .update({
      whatsapp_number_id: targetNumberId,
      archived_from_number_id: null,
      archived_from_label: null,
      updated_at: new Date().toISOString() } as any)
    .eq("user_id", userId)
    .in("id", flowIds)
    .select("id");
  if (error) return { success: false, count: 0, error: error.message };
  return { success: true, count: (data as unknown[] | null)?.length ?? 0 };
}

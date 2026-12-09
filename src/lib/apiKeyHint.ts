/** Detecta mensagens de erro ligadas à chave/token da API (OpenAI) e leva o usuário à tela de configuração. */
export const OPEN_API_KEY_SETTINGS_EVENT = 'crm:open-api-key-settings';
const FLAG = 'crm_open_api_key_settings';

const PATTERNS = [
  /api[\s_-]?key/i, /chave (da )?(api|openai)/i, /openai/i, /token da api/i,
  /insufficient_quota/i, /invalid_api_key/i, /incorrect api key/i,
];

export function isApiKeyMessage(...parts: unknown[]): boolean {
  const text = parts.filter((p) => typeof p === 'string').join(' ');
  return !!text && PATTERNS.some((re) => re.test(text));
}

export function openApiKeySettings() {
  if (window.location.pathname.startsWith('/crm') && !window.location.pathname.startsWith('/crm/login')) {
    window.dispatchEvent(new Event(OPEN_API_KEY_SETTINGS_EVENT));
  } else {
    try { sessionStorage.setItem(FLAG, '1'); } catch {}
    window.location.href = '/crm';
  }
}

export function consumeApiKeySettingsFlag(): boolean {
  try {
    if (sessionStorage.getItem(FLAG)) { sessionStorage.removeItem(FLAG); return true; }
  } catch {}
  return false;
}

export const MAX_AI_RESPONSE_SECONDS = 86400;

export function getAiResponseTiming(settings: Record<string, unknown> | null | undefined) {
  const custom = Number(settings?.ai_response_delay_seconds);
  if (settings?.ai_response_delay_mode === 'custom' && Number.isInteger(custom) && custom >= 1 && custom <= MAX_AI_RESPONSE_SECONDS) {
    return { initialSeconds: custom, renewalSeconds: custom };
  }
  return { initialSeconds: 15, renewalSeconds: 20 };
}
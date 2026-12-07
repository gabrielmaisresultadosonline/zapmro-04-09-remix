/** Turns a failed supabase.functions.invoke into an Error carrying the server's own message. */
export async function functionError(error: any): Promise<Error> {
  const context = error?.context;
  if (context && typeof context.clone === 'function') {
    try {
      const text = await context.clone().text();
      try {
        const body = JSON.parse(text);
        const message = body?.error || body?.message;
        if (message) return new Error(String(message));
      } catch { if (text?.trim()) return new Error(text.trim().slice(0, 900)); }
    } catch { /* body unavailable */ }
  }
  return error instanceof Error ? error : new Error(String(error?.message || error || 'Falha na operação.'));
}

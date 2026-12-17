import { afterEach, describe, expect, it, vi } from "vitest";
import { adminLogin } from "./adminCentralApi";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("entrada dedicada do Admin Central", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("preserva a senha exatamente e normaliza somente o e-mail", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://api.exemplo.test");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "chave-publica-de-teste");
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true }));
    vi.stubGlobal("fetch", fetchMock);

    await adminLogin(" Dono@Site.com ", " senha com espaços 2026 ");

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.adminEmail).toBe("dono@site.com");
    expect(body.adminPassword).toBe(" senha com espaços 2026 ");
  });

  it("tenta a entrada mais uma vez quando o servidor recém-reiniciado não responde", async () => {
    vi.useFakeTimers();
    vi.stubEnv("VITE_SUPABASE_URL", "https://api.exemplo.test");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "chave-publica-de-teste");
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(jsonResponse({ success: true }));
    vi.stubGlobal("fetch", fetchMock);

    const login = adminLogin("dono@site.com", "senha-exata-2026");
    await vi.runAllTimersAsync();

    await expect(login).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("não repete quando o servidor recusa as credenciais", async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://api.exemplo.test");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "chave-publica-de-teste");
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: false, error: "Credenciais inválidas" }, 401));
    vi.stubGlobal("fetch", fetchMock);

    await expect(adminLogin("dono@site.com", "senha-errada-2026")).rejects.toThrow("Credenciais inválidas");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

import { describe, expect, it } from "bun:test";
import {
  onboardingBannerVisible,
  readConnectionHelpClosed,
  welcomeGreeting,
  writeConnectionHelpClosed,
} from "../../../src/lib/onboarding";

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

describe("cadastro inicial", () => {
  it("mantém a explicação de conexão fechada depois de uma nova visita", () => {
    const storage = memoryStorage();
    writeConnectionHelpClosed(storage, "usuario-1", true);
    expect(readConnectionHelpClosed(storage, "usuario-1")).toBe(true);
    expect(readConnectionHelpClosed(storage, "usuario-2")).toBe(false);
    writeConnectionHelpClosed(storage, "usuario-1", false);
    expect(readConnectionHelpClosed(storage, "usuario-1")).toBe(false);
  });

  it("mostra a tarja somente ativada e com texto", () => {
    expect(onboardingBannerVisible({ banner_enabled: false, banner_text: "Atualização" })).toBe(false);
    expect(onboardingBannerVisible({ banner_enabled: true, banner_text: "  " })).toBe(false);
    expect(onboardingBannerVisible({ banner_enabled: true, banner_text: "Atualização" })).toBe(true);
  });

  it("personaliza as boas-vindas com o primeiro nome", () => {
    expect(welcomeGreeting("Maria Silva")).toBe("Seja bem-vindo(a), Maria!");
    expect(welcomeGreeting("  ")).toBe("Seja bem-vindo(a)!");
  });
});

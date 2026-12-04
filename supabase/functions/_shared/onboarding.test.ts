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

import { isOnboardingVideoSlot, onboardingVideoSource, onboardingVideoKey } from "./onboarding-videos";
describe("vídeos independentes do cadastro inicial", () => {
  const settings = { welcome_video_url: "welcome.mp4", connection_video_url: "coexistence.mp4", cloud_api_video_url: "cloud.mp4" };
  it("preserva o vídeo original de boas-vindas", () => { expect(onboardingVideoSource(settings, "welcome")).toBe("welcome.mp4"); });
  it("abre o vídeo existente de conexão para Coexistência", () => { expect(onboardingVideoSource(settings, "connection")).toBe("coexistence.mp4"); });
  it("abre somente o vídeo próprio da Cloud API", () => { expect(onboardingVideoSource(settings, "cloud_api")).toBe("cloud.mp4"); expect(onboardingVideoSource({ connection_video_url: "coexistence.mp4" }, "cloud_api")).toBe(null); });
  it("aceita os três uploads e mantém filas distintas", () => { expect(["welcome", "connection", "cloud_api"].map(isOnboardingVideoSlot)).toEqual([true, true, true]); expect(isOnboardingVideoSlot("other")).toBe(false); expect(onboardingVideoKey("cloud_api")).toBe("onboarding_cloud_api"); });
});

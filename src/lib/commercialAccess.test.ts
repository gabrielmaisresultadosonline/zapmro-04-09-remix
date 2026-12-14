import { describe, expect, it } from "vitest";
import { requiresPaidPlan, resolveCommercialAccess } from "./commercialAccess";

const NOW = new Date("2026-12-14T12:00:00.000Z").getTime();
const future = (days: number) => new Date(NOW + days * 86400000).toISOString();
const past = (days: number) => new Date(NOW - days * 86400000).toISOString();

describe("acesso comercial do CRM", () => {
  it("com o teste desativado, permite cadastro e conexão sem WhatsApp conectado", () => {
    expect(resolveCommercialAccess({ role: "user" }, false, false, NOW)).toEqual({ allowed: true, mode: "unpaid" });
  });

  it("com o teste desativado, exige plano para usar um WhatsApp conectado", () => {
    expect(resolveCommercialAccess({ role: "user" }, false, true, NOW)).toEqual({ allowed: false, mode: "blocked", reason: "plan_required" });
  });

  it("desativar o teste também bloqueia um teste ainda dentro dos 2 dias", () => {
    const access = resolveCommercialAccess({ role: "user", trial_ends_at: future(1) }, false, true, NOW);
    expect(access).toEqual({ allowed: false, mode: "blocked", reason: "plan_required" });
  });

  it("com o teste ativado, permite usar durante os 2 dias", () => {
    expect(resolveCommercialAccess({ role: "user", trial_ends_at: future(2) }, true, true, NOW)).toEqual({ allowed: true, mode: "trial", daysLeft: 2 });
  });

  it("com o teste ativado, bloqueia quando os 2 dias terminam", () => {
    expect(resolveCommercialAccess({ role: "user", trial_ends_at: past(1) }, true, true, NOW)).toEqual({ allowed: false, mode: "blocked", reason: "trial" });
  });

  it("plano pago válido continua liberado com o teste desativado", () => {
    expect(resolveCommercialAccess({ role: "user", is_paid: true, access_until: future(20) }, false, true, NOW)).toEqual({ allowed: true, mode: "paid", daysLeft: 20 });
  });

  it("plano vencido mostra renovação em vez de oferecer um novo teste", () => {
    expect(resolveCommercialAccess({ role: "user", is_paid: true, access_until: past(1) }, true, true, NOW)).toEqual({ allowed: false, mode: "blocked", reason: "paid" });
  });

  it("administrador continua liberado independente da opção", () => {
    expect(resolveCommercialAccess({ role: "super_admin" }, false, true, NOW)).toEqual({ allowed: true, mode: "admin" });
  });

  it("teste grátis não libera os recursos exclusivos de plano pago", () => {
    const access = resolveCommercialAccess({ role: "user", trial_ends_at: future(2) }, true, true, NOW);
    expect(requiresPaidPlan(access)).toBe(true);
  });

  it("plano pago libera os recursos exclusivos", () => {
    const access = resolveCommercialAccess({ role: "user", is_paid: true, access_until: future(30) }, false, true, NOW);
    expect(requiresPaidPlan(access)).toBe(false);
  });
});

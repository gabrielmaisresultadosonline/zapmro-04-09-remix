import { afterEach, describe, expect, it, vi } from "vitest";
import { createHmac } from "node:crypto";
import {
  hasTwoFactorSession,
  hashTwoFactorToken,
  requiresTwoFactor,
  userTwoFactor,
  type UserTwoFactorDeps,
} from "../../supabase/functions/_shared/user-two-factor";
import { base32Decode } from "../../supabase/functions/_shared/admin-central-totp";
import {
  crmTwoFactorFetch,
  isCrmTwoFactorPromptOpen,
  isCrmTwoFactorUnlocked,
  requestCrmTwoFactor,
  setCrmTwoFactorToken,
  settleCrmTwoFactorPrompt,
} from "./crmTwoFactorSession";

const SECRET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const NOW = 1_800_000_000_000;

/** Código de referência calculado com o HMAC do Node (independente do módulo testado). */
function codeAt(ms: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(ms / 30000)));
  const mac = createHmac("sha1", Buffer.from(base32Decode(SECRET))).update(counter).digest();
  const offset = mac[mac.length - 1] & 15;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

function fakeDeps(initial: { secret: string | null; confirmed: boolean }) {
  const state = { ...initial, lastCounter: 0, attempts: 0, sessions: [] as string[] };
  const deps: UserTwoFactorDeps = {
    now: () => NOW,
    store: {
      async enroll(candidate) {
        if (!state.secret) state.secret = candidate;
        return state.confirmed ? { confirmed: true, secret: null } : { confirmed: false, secret: state.secret };
      },
      async begin() {
        if (!state.secret) return { state: "missing" };
        if (++state.attempts > 5) return { state: "locked" };
        return { state: "ok", secret: state.secret };
      },
      async accept(counter) {
        if (counter <= state.lastCounter) return false;
        state.lastCounter = counter;
        state.confirmed = true;
        state.attempts = 0;
        return true;
      },
    },
    async openSession(hash) {
      state.sessions.push(hash);
      return NOW + 1000;
    },
  };
  return { state, deps };
}

describe("autenticador do cadastro — regra do servidor", () => {
  it("enviar, templates, fluxo manual e resposta manual da I.A. exigem ativação; leituras não", () => {
    for (const action of ["sendMessage", "sendTemplate", "createTemplate", "deleteTemplate", "startFlow", "processAiAgent"]) {
      expect(requiresTwoFactor(action)).toBe(true);
    }
    for (const action of ["getTemplates", "getCloudSettings", "processScheduled", undefined, 7]) {
      expect(requiresTwoFactor(action)).toBe(false);
    }
  });

  it("cadastro sem autenticador recebe o QR Code; depois de confirmado o segredo não sai mais", async () => {
    const { state, deps } = fakeDeps({ secret: null, confirmed: false });
    const first = await userTwoFactor({ action: "start", email: "cliente@exemplo.com" }, deps);
    expect(first.body.step).toBe("enroll");
    expect(first.body.secret).toBe(state.secret);
    expect(String(first.body.otpauthUrl)).toContain("cliente%40exemplo.com");

    state.secret = SECRET;
    const done = await userTwoFactor({ action: "verify", email: "", code: codeAt(NOW) }, deps);
    expect(done.body.step).toBe("done");

    const again = await userTwoFactor({ action: "start", email: "cliente@exemplo.com" }, deps);
    expect(again.body).toEqual({ success: true, step: "code" });
  });

  it("código certo libera e grava só o hash; errado, repetido ou malformado não libera", async () => {
    const { state, deps } = fakeDeps({ secret: SECRET, confirmed: true });
    const ok = await userTwoFactor({ action: "verify", email: "", code: codeAt(NOW) }, deps);
    expect(ok.status).toBe(200);
    const token = String(ok.body.token);
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(state.sessions).toEqual([await hashTwoFactorToken(token)]);
    expect(state.sessions[0]).not.toBe(token);

    expect((await userTwoFactor({ action: "verify", email: "", code: codeAt(NOW) }, deps)).status).toBe(401); // repetido
    expect((await userTwoFactor({ action: "verify", email: "", code: "000000" }, deps)).status).toBe(401);
    expect((await userTwoFactor({ action: "verify", email: "", code: "12345" }, deps)).status).toBe(401);
    expect((await userTwoFactor({ action: "verify", email: "", code: codeAt(NOW - 10 * 60_000) }, deps)).status).toBe(401); // vencido
    expect(state.sessions).toHaveLength(1);
  });

  it("sem autenticador configurado ou com bloqueio, nenhum código libera", async () => {
    const missing = fakeDeps({ secret: null, confirmed: false });
    expect((await userTwoFactor({ action: "verify", email: "", code: "123456" }, missing.deps)).status).toBe(409);

    const locked = fakeDeps({ secret: SECRET, confirmed: true });
    for (let i = 0; i < 5; i++) await userTwoFactor({ action: "verify", email: "", code: "000000" }, locked.deps);
    const result = await userTwoFactor({ action: "verify", email: "", code: codeAt(NOW) }, locked.deps);
    expect(result.status).toBe(429);
    expect(locked.state.sessions).toHaveLength(0);
  });

  it("banco fora do ar fecha a porta em vez de liberar", async () => {
    const failing = async () => { throw new Error("fora do ar"); };
    expect(await hasTwoFactorSession(failing, "u1", "a".repeat(64))).toBe(false);
    expect(await hasTwoFactorSession(async () => true, "u1", "curto")).toBe(false);
    expect(await hasTwoFactorSession(async () => true, null, "a".repeat(64))).toBe(false);
    expect(await hasTwoFactorSession(async () => true, "u1", "a".repeat(64))).toBe(true);
    const { deps } = fakeDeps({ secret: SECRET, confirmed: true });
    deps.openSession = failing as never;
    expect((await userTwoFactor({ action: "verify", email: "", code: codeAt(NOW) }, deps)).status).toBe(503);
  });
});

describe("autenticador do cadastro — página do CRM", () => {
  const TOKEN = "b".repeat(64);
  afterEach(() => {
    settleCrmTwoFactorPrompt(false);
    setCrmTwoFactorToken(null);
    vi.unstubAllGlobals();
  });

  it("a liberação vai só nos pedidos de dados e funções, e só depois de ativar", async () => {
    const calls: Array<[string, string | null]> = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      calls.push([url, new Headers(init?.headers).get("x-crm-2fa")]);
      return new Response("{}", { status: 200 });
    }));
    await crmTwoFactorFetch("https://api.exemplo.com/rest/v1/crm_broadcasts", { headers: { apikey: "k" } });
    setCrmTwoFactorToken(TOKEN);
    await crmTwoFactorFetch("https://api.exemplo.com/rest/v1/crm_broadcasts", { headers: { apikey: "k" } });
    await crmTwoFactorFetch("https://api.exemplo.com/functions/v1/meta-whatsapp-crm");
    await crmTwoFactorFetch("https://api.exemplo.com/auth/v1/token");
    await crmTwoFactorFetch("https://api.exemplo.com/storage/v1/object/x");
    expect(calls.map(([, header]) => header)).toEqual([null, TOKEN, TOKEN, null, null]);
  });

  it("quando o servidor recusa por falta de ativação, a liberação é descartada e o código é pedido", async () => {
    setCrmTwoFactorToken(TOKEN);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "TWO_FACTOR_REQUIRED" }), { status: 403 })));
    const response = await crmTwoFactorFetch("https://api.exemplo.com/functions/v1/meta-whatsapp-crm");
    expect(await response.json()).toEqual({ code: "TWO_FACTOR_REQUIRED" }); // quem chamou ainda lê a resposta
    expect(isCrmTwoFactorUnlocked()).toBe(false);
    expect(isCrmTwoFactorPromptOpen()).toBe(true);
  });

  it("um envio espera o código: segue se ativar, desiste se a janela for fechada", async () => {
    const waiting = requestCrmTwoFactor();
    expect(isCrmTwoFactorPromptOpen()).toBe(true);
    settleCrmTwoFactorPrompt(false);
    expect(await waiting).toBe(false);

    const second = requestCrmTwoFactor();
    setCrmTwoFactorToken(TOKEN);
    settleCrmTwoFactorPrompt(true);
    expect(await second).toBe(true);
    expect(await requestCrmTwoFactor()).toBe(true); // já ativado: não pergunta de novo
    expect(isCrmTwoFactorPromptOpen()).toBe(false);
  });
});

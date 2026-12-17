import { describe, expect, it } from "vitest";
import { checkAdminSession, issueAdminSession, sha256Hex } from "../../supabase/functions/_shared/admin-central-auth";
import { adminCentralLogin, type LoginDeps, type TotpStore } from "../../supabase/functions/_shared/admin-central-2fa";
import { base32Decode, base32Encode, hotp, verifyTotp } from "../../supabase/functions/_shared/admin-central-totp";

const SERVER_KEY = "chave-interna-do-servidor-0123456789";
const PASSWORD = "Senha-Forte-2026";
// Segredo dos vetores oficiais da RFC 6238 ("12345678901234567890").
const RFC_SECRET = base32Encode(new TextEncoder().encode("12345678901234567890"));

async function codeAt(secret: string, nowMs: number) {
  return hotp(base32Decode(secret), Math.floor(nowMs / 30000));
}

/** Banco simulado com as mesmas regras das rotinas do 159. */
function memoryStore() {
  let row: null | { secret: string; confirmed: boolean; last: number; attempts: number; lockedUntil: number | null } = null;
  let clock = 0;
  const store: TotpStore = {
    async enroll(candidate) {
      if (!row) row = { secret: candidate, confirmed: false, last: 0, attempts: 0, lockedUntil: null };
      return row.confirmed ? { confirmed: true, secret: null } : { confirmed: false, secret: row.secret };
    },
    async begin() {
      if (!row) return { state: "missing" };
      if (row.lockedUntil !== null && row.lockedUntil > clock) return { state: "locked" };
      const wasLocked = row.lockedUntil !== null;
      row.attempts = wasLocked ? 1 : row.attempts + 1;
      row.lockedUntil = !wasLocked && row.attempts >= 5 ? clock + 15 * 60000 : null;
      return { state: "ok", secret: row.secret };
    },
    async accept(counter) {
      if (!row || row.last >= counter) return false;
      row.last = counter; row.confirmed = true; row.attempts = 0; row.lockedUntil = null;
      return true;
    },
  };
  return { store, setClock: (ms: number) => { clock = ms; }, row: () => row };
}

async function setup(now = 1_800_000_000_000) {
  const secret = { email: "dono@site.com", passwordSha256: await sha256Hex(PASSWORD) };
  const db = memoryStore();
  let clock = now;
  db.setClock(clock);
  const deps: LoginDeps = {
    checkPassword: async (email, password) => email === secret.email && password === PASSWORD,
    issueSession: () => issueAdminSession(secret, SERVER_KEY, clock),
    store: db.store,
    now: () => clock,
  };
  return { secret, db, deps, at: (ms: number) => { clock = ms; db.setClock(ms); }, now: () => clock };
}

describe("código do Google Authenticator", () => {
  it("gera os códigos dos vetores oficiais (RFC 6238)", async () => {
    expect(await codeAt(RFC_SECRET, 59_000)).toBe("287082");
    expect(await codeAt(RFC_SECRET, 1111111109_000)).toBe("081804");
    expect(await codeAt(RFC_SECRET, 1234567890_000)).toBe("005924");
  });

  it("aceita o código atual e o vizinho, recusa código velho ou errado", async () => {
    const now = 1234567890_000;
    expect(await verifyTotp(RFC_SECRET, "005924", now)).toBe(Math.floor(now / 30000));
    expect(await verifyTotp(RFC_SECRET, "005924", now + 30_000)).toBe(Math.floor(now / 30000));
    expect(await verifyTotp(RFC_SECRET, "005924", now + 90_000)).toBeNull();
    expect(await verifyTotp(RFC_SECRET, "000000", now)).toBeNull();
    expect(await verifyTotp(RFC_SECRET, "5924", now)).toBeNull();
  });
});

describe("entrada do Admin Central em duas etapas", () => {
  it("a senha certa sozinha nunca devolve sessão", async () => {
    const { deps } = await setup();
    const first = await adminCentralLogin({ email: "dono@site.com", password: PASSWORD }, deps);
    expect(first.body.step).toBe("enroll");
    expect(first.body.session).toBeUndefined();
  });

  it("senha errada não revela nem cria a configuração do autenticador", async () => {
    const { deps, db } = await setup();
    const result = await adminCentralLogin({ email: "dono@site.com", password: "errada", code: "123456" }, deps);
    expect(result.status).toBe(401);
    expect(db.row()).toBeNull();
  });

  it("primeira entrada configura; depois o segredo nunca mais é mostrado", async () => {
    const { deps, now, at } = await setup();
    const enroll = await adminCentralLogin({ email: "dono@site.com", password: PASSWORD }, deps);
    const secret = String(enroll.body.secret);
    expect(String(enroll.body.otpauthUrl)).toContain(`secret=${secret}`);

    const done = await adminCentralLogin({ email: "dono@site.com", password: PASSWORD, code: await codeAt(secret, now()) }, deps);
    expect(done.body.step).toBe("done");
    expect(typeof done.body.session).toBe("string");

    at(now() + 120_000);
    const again = await adminCentralLogin({ email: "dono@site.com", password: PASSWORD }, deps);
    expect(again.body).toEqual({ success: true, step: "code" });
  });

  it("com a senha mas sem o código certo, ninguém passa", async () => {
    const { deps, now } = await setup();
    const enroll = await adminCentralLogin({ email: "dono@site.com", password: PASSWORD }, deps);
    const right = await codeAt(String(enroll.body.secret), now());
    const wrong = right === "111111" ? "222222" : "111111";
    const result = await adminCentralLogin({ email: "dono@site.com", password: PASSWORD, code: wrong }, deps);
    expect(result.status).toBe(401);
    expect(result.body.session).toBeUndefined();
  });

  it("o mesmo código não vale duas vezes", async () => {
    const { deps, now } = await setup();
    const enroll = await adminCentralLogin({ email: "dono@site.com", password: PASSWORD }, deps);
    const code = await codeAt(String(enroll.body.secret), now());
    expect((await adminCentralLogin({ email: "dono@site.com", password: PASSWORD, code }, deps)).body.step).toBe("done");
    const replay = await adminCentralLogin({ email: "dono@site.com", password: PASSWORD, code }, deps);
    expect(replay.status).toBe(401);
    expect(replay.body.session).toBeUndefined();
  });

  it("cinco tentativas seguidas bloqueiam por 15 minutos, até para o código certo", async () => {
    const { deps, now, at } = await setup();
    const enroll = await adminCentralLogin({ email: "dono@site.com", password: PASSWORD }, deps);
    const secret = String(enroll.body.secret);
    const right = await codeAt(secret, now());
    const wrong = right === "111111" ? "222222" : "111111";
    for (let i = 0; i < 5; i++) {
      expect((await adminCentralLogin({ email: "dono@site.com", password: PASSWORD, code: wrong }, deps)).status).toBe(401);
    }
    expect((await adminCentralLogin({ email: "dono@site.com", password: PASSWORD, code: right }, deps)).status).toBe(429);
    at(now() + 16 * 60000);
    const later = await adminCentralLogin({ email: "dono@site.com", password: PASSWORD, code: await codeAt(secret, now()) }, deps);
    expect(later.body.step).toBe("done");
  });

  it("se o banco do autenticador falhar, a porta fica fechada", async () => {
    const { deps } = await setup();
    const broken: LoginDeps = { ...deps, store: { enroll: async () => { throw new Error("x"); }, begin: async () => { throw new Error("x"); }, accept: async () => { throw new Error("x"); } } };
    expect((await adminCentralLogin({ email: "dono@site.com", password: PASSWORD }, broken)).status).toBe(503);
    expect((await adminCentralLogin({ email: "dono@site.com", password: PASSWORD, code: "123456" }, broken)).status).toBe(503);
  });
});

describe("sessão do Admin Central", () => {
  it("as funções do painel recusam a senha pura e aceitam só a sessão", async () => {
    const secret = { email: "dono@site.com", passwordSha256: await sha256Hex(PASSWORD) };
    const now = 1_800_000_000_000;
    const session = await issueAdminSession(secret, SERVER_KEY, now);
    expect(await checkAdminSession({ email: "dono@site.com", token: PASSWORD }, secret, SERVER_KEY, now)).toBe(false);
    expect(await checkAdminSession({ email: " Dono@Site.com ", token: session!.token }, secret, SERVER_KEY, now)).toBe(true);
    expect(await checkAdminSession({ email: "outro@site.com", token: session!.token }, secret, SERVER_KEY, now)).toBe(false);
    expect(await checkAdminSession({ token: session!.token, requireEmail: false }, secret, SERVER_KEY, now)).toBe(true);
  });

  it("a sessão vence em 12 horas, cai ao trocar a senha e não pode ser adulterada", async () => {
    const secret = { email: "dono@site.com", passwordSha256: await sha256Hex(PASSWORD) };
    const now = 1_800_000_000_000;
    const { token } = (await issueAdminSession(secret, SERVER_KEY, now))!;
    const given = { email: "dono@site.com", token };
    expect(await checkAdminSession(given, secret, SERVER_KEY, now + 12 * 3600_000 + 1)).toBe(false);
    expect(await checkAdminSession(given, { ...secret, passwordSha256: await sha256Hex("Outra-Senha-2027") }, SERVER_KEY, now)).toBe(false);
    expect(await checkAdminSession(given, secret, "outra-chave-interna-0123456789", now)).toBe(false);
    const [prefix, , nonce, mac] = token.split(".");
    const forged = `${prefix}.${now + 11 * 3600_000}.${nonce}.${mac}`;
    expect(await checkAdminSession({ email: "dono@site.com", token: forged }, secret, SERVER_KEY, now)).toBe(false);
  });

  it("sem senha definida ou sem chave interna, nenhuma sessão existe", async () => {
    const secret = { email: "dono@site.com", passwordSha256: await sha256Hex(PASSWORD) };
    expect(await issueAdminSession(secret, "", 1)).toBeNull();
    expect(await issueAdminSession({ email: "dono@site.com", passwordSha256: "" }, SERVER_KEY, 1)).toBeNull();
    expect(await checkAdminSession({ email: "dono@site.com", token: "acs1.1.x.y" }, null, SERVER_KEY, 1)).toBe(false);
  });
});

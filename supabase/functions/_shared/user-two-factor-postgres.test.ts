import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
import { createHash } from 'node:crypto';

const database = process.env.USER_TOTP_TEST_DB;
if (!database) throw new Error('USER_TOTP_TEST_DB must identify a disposable database');

function run(query: string) {
  return Bun.spawnSync(['psql', database!, '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', query]);
}
function sql(query: string) {
  const result = run(query);
  if (result.exitCode) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}

sql(`DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role BYPASSRLS; END IF;
END $$; GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE IF NOT EXISTS crm_scheduled_messages (id serial PRIMARY KEY, user_id uuid, status text DEFAULT 'pending', message_data jsonb DEFAULT '{}');
CREATE TABLE IF NOT EXISTS crm_broadcasts (id serial PRIMARY KEY, user_id uuid, status text DEFAULT 'pending', name text, paused_at timestamptz, updated_at timestamptz, reply_flow_cancelled_at timestamptz);
CREATE TABLE IF NOT EXISTS crm_broadcast_items (id serial PRIMARY KEY, user_id uuid, status text DEFAULT 'queued', wa_id text, processed_at timestamptz);
CREATE TABLE IF NOT EXISTS crm_webhooks (id serial PRIMARY KEY, user_id uuid, name text, is_active boolean DEFAULT true);
CREATE TABLE IF NOT EXISTS crm_templates (id text PRIMARY KEY, user_id uuid, name text);
GRANT ALL ON crm_scheduled_messages, crm_broadcasts, crm_broadcast_items, crm_webhooks, crm_templates TO authenticated, service_role;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;`);
// Aplicado duas vezes: o atualizador reaplica o arquivo quando ele muda.
for (let i = 0; i < 2; i++) {
  const result = Bun.spawnSync(['psql', database, '-X', '-v', 'ON_ERROR_STOP=1', '-f', resolve(import.meta.dir, '../../../deploy/postgres-stack/sql/160-autenticador-dos-cadastros.sql')]);
  if (result.exitCode) throw new Error(result.stderr.toString());
}

const SECRET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const OTHER = '234567ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const U1 = '11111111-1111-1111-1111-111111111111';
const U2 = '22222222-2222-2222-2222-222222222222';
const TOKEN = 'a'.repeat(64);
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
const svc = (query: string) => sql(`SET ROLE service_role; ${query}`).split('\n').pop()!;
/** Pedido do navegador: papel authenticated, com o cadastro e (opcionalmente) a liberação. */
const browser = (user: string, token: string | null, query: string) =>
  run(`SET request.jwt.claims = '{"sub":"${user}"}'; SET request.headers = '${JSON.stringify(token ? { 'x-crm-2fa': token } : {})}'; SET ROLE authenticated; ${query}`);

describe('160 – autenticador dos cadastros', () => {
  it('o navegador não lê os segredos nem chama as rotinas', () => {
    for (const role of ['anon', 'authenticated']) {
      expect(run(`SET ROLE ${role}; SELECT secret FROM crm_user_totp`).exitCode).not.toBe(0);
      expect(run(`SET ROLE ${role}; SELECT * FROM crm_user_totp_sessions`).exitCode).not.toBe(0);
      expect(run(`SET ROLE ${role}; SELECT crm_user_totp_enroll('${U1}', '${SECRET}')`).exitCode).not.toBe(0);
      expect(run(`SET ROLE ${role}; SELECT crm_user_totp_accept('${U1}', 10)`).exitCode).not.toBe(0);
      expect(run(`SET ROLE ${role}; SELECT crm_user_totp_open_session('${U1}', '${hash(TOKEN)}')`).exitCode).not.toBe(0);
      expect(run(`SET ROLE ${role}; SELECT crm_user_totp_session_ok('${U1}', '${TOKEN}')`).exitCode).not.toBe(0);
      expect(run(`SET ROLE ${role}; SELECT crm_user_totp_reset('${U1}')`).exitCode).not.toBe(0);
    }
  });

  it('cada cadastro tem o próprio autenticador; o primeiro segredo fica até ser confirmado', () => {
    expect(svc(`SELECT crm_user_totp_begin('${U1}')->>'state'`)).toBe('missing');
    expect(svc(`SELECT crm_user_totp_enroll('${U1}', '${SECRET}')->>'secret'`)).toBe(SECRET);
    expect(svc(`SELECT crm_user_totp_enroll('${U1}', '${OTHER}')->>'secret'`)).toBe(SECRET);
    expect(svc(`SELECT crm_user_totp_enroll('${U2}', '${OTHER}')->>'secret'`)).toBe(OTHER);
  });

  it('sem código aceito não existe liberação', () => {
    expect(run(`SET ROLE service_role; SELECT crm_user_totp_open_session('${U1}', '${hash(TOKEN)}')`).exitCode).not.toBe(0);
  });

  it('código aceito vale uma vez, esconde o segredo e permite abrir a liberação', () => {
    expect(svc(`SELECT crm_user_totp_accept('${U1}', 100)`)).toBe('t');
    expect(svc(`SELECT crm_user_totp_accept('${U1}', 100)`)).toBe('f');
    expect(svc(`SELECT crm_user_totp_enroll('${U1}', '${OTHER}')::text`)).toBe('{"confirmed": true}');
    svc(`SELECT crm_user_totp_open_session('${U1}', '${hash(TOKEN)}')`);
    expect(svc(`SELECT crm_user_totp_session_ok('${U1}', '${TOKEN}')`)).toBe('t');
    expect(svc(`SELECT crm_user_totp_session_ok('${U2}', '${TOKEN}')`)).toBe('f'); // liberação de outro cadastro
    expect(svc(`SELECT crm_user_totp_session_ok('${U1}', '${'c'.repeat(64)}')`)).toBe('f');
    expect(svc(`SELECT crm_user_totp_session_ok('${U1}', NULL)`)).toBe('f');
    expect(sql(`SELECT count(*) FROM crm_user_totp_sessions WHERE token_hash = '${TOKEN}'`)).toBe('0'); // só o hash é guardado
  });

  it('sem liberação o navegador não agenda, não dispara, não cria integração nem template', () => {
    for (const token of [null, 'c'.repeat(64), 'lixo']) {
      expect(browser(U1, token, `INSERT INTO crm_scheduled_messages (user_id) VALUES ('${U1}')`).exitCode).not.toBe(0);
      expect(browser(U1, token, `INSERT INTO crm_broadcasts (user_id, name) VALUES ('${U1}', 'x')`).exitCode).not.toBe(0);
      expect(browser(U1, token, `INSERT INTO crm_broadcast_items (user_id, wa_id) VALUES ('${U1}', '5511')`).exitCode).not.toBe(0);
      expect(browser(U1, token, `INSERT INTO crm_webhooks (user_id, name) VALUES ('${U1}', 'x')`).exitCode).not.toBe(0);
      expect(browser(U1, token, `INSERT INTO crm_templates (id, user_id, name) VALUES ('t1', '${U1}', 'x')`).exitCode).not.toBe(0);
    }
    const refused = browser(U1, null, `INSERT INTO crm_broadcasts (user_id, name) VALUES ('${U1}', 'x')`);
    expect(refused.stderr.toString()).toContain('TWO_FACTOR_REQUIRED');
    // A liberação de um cadastro não serve para outro.
    expect(browser(U2, TOKEN, `INSERT INTO crm_broadcasts (user_id, name) VALUES ('${U2}', 'x')`).exitCode).not.toBe(0);
    expect(sql(`SELECT (SELECT count(*) FROM crm_broadcasts) + (SELECT count(*) FROM crm_scheduled_messages) + (SELECT count(*) FROM crm_webhooks)`)).toBe('0');
  });

  it('com a liberação do próprio cadastro o navegador grava normalmente', () => {
    expect(browser(U1, TOKEN, `INSERT INTO crm_scheduled_messages (user_id) VALUES ('${U1}')`).exitCode).toBe(0);
    expect(browser(U1, TOKEN, `INSERT INTO crm_broadcasts (user_id, name, status) VALUES ('${U1}', 'lista', 'running')`).exitCode).toBe(0);
    expect(browser(U1, TOKEN, `INSERT INTO crm_broadcast_items (user_id, wa_id) VALUES ('${U1}', '5511')`).exitCode).toBe(0);
    expect(browser(U1, TOKEN, `INSERT INTO crm_webhooks (user_id, name) VALUES ('${U1}', 'x')`).exitCode).toBe(0);
  });

  it('parar, pausar e cancelar nunca exigem código; retomar ou trocar o conteúdo exigem', () => {
    expect(browser(U1, null, `UPDATE crm_broadcasts SET status = 'paused', paused_at = now(), updated_at = now()`).exitCode).toBe(0);
    expect(browser(U1, null, `UPDATE crm_broadcasts SET reply_flow_cancelled_at = now()`).exitCode).toBe(0);
    expect(browser(U1, null, `UPDATE crm_broadcast_items SET status = 'skipped', processed_at = now()`).exitCode).toBe(0);
    expect(browser(U1, null, `UPDATE crm_scheduled_messages SET status = 'canceled'`).exitCode).toBe(0);
    expect(browser(U1, null, `UPDATE crm_webhooks SET is_active = false`).exitCode).toBe(0);
    expect(browser(U1, null, `DELETE FROM crm_scheduled_messages`).exitCode).toBe(0);

    expect(browser(U1, null, `UPDATE crm_broadcasts SET status = 'running', paused_at = NULL`).exitCode).not.toBe(0);
    expect(browser(U1, null, `UPDATE crm_broadcasts SET name = 'outra'`).exitCode).not.toBe(0); // conteúdo, mesmo pausada
    expect(browser(U1, null, `UPDATE crm_broadcasts SET status = 'cancelled', name = 'outra'`).exitCode).not.toBe(0);
    expect(browser(U1, null, `UPDATE crm_broadcast_items SET status = 'queued'`).exitCode).not.toBe(0);
    expect(browser(U1, null, `UPDATE crm_webhooks SET is_active = true`).exitCode).not.toBe(0);
    expect(browser(U1, null, `UPDATE crm_webhooks SET is_active = false, name = 'y'`).exitCode).not.toBe(0);
    expect(browser(U1, TOKEN, `UPDATE crm_broadcasts SET status = 'running', paused_at = NULL`).exitCode).toBe(0);
  });

  it('o servidor (fluxos, agendador, disparos na nuvem) não precisa de código', () => {
    expect(run(`SET ROLE service_role; INSERT INTO crm_scheduled_messages (user_id) VALUES ('${U1}'); UPDATE crm_broadcast_items SET status = 'sent'`).exitCode).toBe(0);
    expect(run(`INSERT INTO crm_templates (id, user_id, name) VALUES ('t2', '${U1}', 'x')`).exitCode).toBe(0);
  });

  it('a 5ª tentativa seguida bloqueia por 15 minutos', () => {
    for (let i = 0; i < 5; i++) expect(svc(`SELECT crm_user_totp_begin('${U2}')->>'state'`)).toBe('ok');
    expect(svc(`SELECT crm_user_totp_begin('${U2}')->>'state'`)).toBe('locked');
    expect(svc(`SELECT crm_user_totp_begin('${U1}')->>'state'`)).toBe('ok'); // outro cadastro não é afetado
  });

  it('liberação vencida deixa de valer', () => {
    sql(`UPDATE crm_user_totp_sessions SET expires_at = now() - interval '1 second'`);
    expect(svc(`SELECT crm_user_totp_session_ok('${U1}', '${TOKEN}')`)).toBe('f');
    expect(browser(U1, TOKEN, `INSERT INTO crm_scheduled_messages (user_id) VALUES ('${U1}')`).exitCode).not.toBe(0);
  });

  it('redefinir pelo Admin Central apaga o autenticador e as liberações; o cliente configura outro', () => {
    svc(`SELECT crm_user_totp_open_session('${U1}', '${hash('d'.repeat(64))}')`);
    expect(svc(`SELECT crm_user_totp_reset('${U1}')`)).toBe('t');
    expect(svc(`SELECT crm_user_totp_session_ok('${U1}', '${'d'.repeat(64)}')`)).toBe('f');
    expect(svc(`SELECT crm_user_totp_begin('${U1}')->>'state'`)).toBe('missing');
    expect(svc(`SELECT crm_user_totp_enroll('${U1}', '${OTHER}')->>'secret'`)).toBe(OTHER);
    expect(svc(`SELECT crm_user_totp_reset('${U1}')`)).toBe('t');
    expect(svc(`SELECT crm_user_totp_reset('${U1}')`)).toBe('f');
  });
});

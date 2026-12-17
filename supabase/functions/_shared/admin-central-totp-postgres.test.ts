import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';

const database = process.env.ADMIN_TOTP_TEST_DB;
if (!database) throw new Error('ADMIN_TOTP_TEST_DB must identify a disposable database');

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
END $$; GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;`);
// Aplicado duas vezes: o atualizador reaplica o arquivo quando ele muda.
for (let i = 0; i < 2; i++) {
  const result = Bun.spawnSync(['psql', database, '-X', '-v', 'ON_ERROR_STOP=1', '-f', resolve(import.meta.dir, '../../../deploy/postgres-stack/sql/159-autenticador-admin-central.sql')]);
  if (result.exitCode) throw new Error(result.stderr.toString());
}

const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const B = '234567ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const svc = (query: string) => sql(`SET ROLE service_role; ${query}`).split('\n').pop()!;

describe('159 – autenticador do Admin Central', () => {
  it('o navegador (anon/authenticated) não lê a tabela nem chama as rotinas', () => {
    for (const role of ['anon', 'authenticated']) {
      expect(run(`SET ROLE ${role}; SELECT secret FROM crm_admin_central_totp`).exitCode).not.toBe(0);
      expect(run(`SET ROLE ${role}; SELECT crm_admin_central_totp_enroll('${A}')`).exitCode).not.toBe(0);
      expect(run(`SET ROLE ${role}; SELECT crm_admin_central_totp_begin()`).exitCode).not.toBe(0);
      expect(run(`SET ROLE ${role}; SELECT crm_admin_central_totp_accept(10)`).exitCode).not.toBe(0);
    }
  });

  it('sem configuração, tentar um código responde "missing"', () => {
    expect(svc(`SELECT crm_admin_central_totp_begin()->>'state'`)).toBe('missing');
  });

  it('o primeiro segredo fica; um segundo pedido não o substitui', () => {
    expect(svc(`SELECT crm_admin_central_totp_enroll('${A}')->>'secret'`)).toBe(A);
    expect(svc(`SELECT crm_admin_central_totp_enroll('${B}')->>'secret'`)).toBe(A);
    expect(run(`SET ROLE service_role; SELECT crm_admin_central_totp_enroll('curto')`).exitCode).not.toBe(0); // segredo fora do formato é recusado
    expect(sql(`SELECT count(*) || '|' || max(secret) FROM crm_admin_central_totp`)).toBe(`1|${A}`);
  });

  it('um código aceito confirma, não vale de novo e esconde o segredo para sempre', () => {
    expect(svc(`SELECT crm_admin_central_totp_accept(100)`)).toBe('t');
    expect(svc(`SELECT crm_admin_central_totp_accept(100)`)).toBe('f');
    expect(svc(`SELECT crm_admin_central_totp_accept(99)`)).toBe('f');
    expect(svc(`SELECT crm_admin_central_totp_enroll('${B}')::text`)).toBe('{"confirmed": true}');
  });

  it('a 5ª tentativa seguida bloqueia por 15 minutos; depois volta a contar do zero', () => {
    for (let i = 0; i < 5; i++) expect(svc(`SELECT crm_admin_central_totp_begin()->>'state'`)).toBe('ok');
    expect(svc(`SELECT crm_admin_central_totp_begin()->>'state'`)).toBe('locked');
    expect(sql(`SELECT (locked_until > now() + interval '14 minutes')::text FROM crm_admin_central_totp`)).toBe('true');
    sql(`UPDATE crm_admin_central_totp SET locked_until = now() - interval '1 second'`);
    expect(svc(`SELECT crm_admin_central_totp_begin()->>'state'`)).toBe('ok');
    expect(sql(`SELECT failed_attempts || '|' || (locked_until IS NULL) FROM crm_admin_central_totp`)).toBe('1|true');
  });

  it('um código certo zera as tentativas', () => {
    expect(svc(`SELECT crm_admin_central_totp_accept(101)`)).toBe('t');
    expect(sql(`SELECT failed_attempts FROM crm_admin_central_totp`)).toBe('0');
  });

  it('apagar a linha (comando da VPS) permite configurar um autenticador novo', () => {
    sql(`DELETE FROM crm_admin_central_totp`);
    expect(svc(`SELECT crm_admin_central_totp_enroll('${B}')->>'secret'`)).toBe(B);
  });
});

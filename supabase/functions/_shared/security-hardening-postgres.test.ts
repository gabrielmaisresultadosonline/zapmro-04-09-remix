import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';

const database = process.env.SECURITY_HARDENING_TEST_DB;
if (!database) throw new Error('SECURITY_HARDENING_TEST_DB must identify a disposable database');

function run(query: string) {
  return Bun.spawnSync(['psql', database!, '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', query]);
}
function sql(query: string) {
  const result = run(query);
  if (result.exitCode) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}
/** Executa como a API faria: papel do banco + identidade do usuário. */
function as(role: 'anon' | 'authenticated' | 'service_role', userId: string | null, query: string) {
  const claims = userId ? `{"sub":"${userId}","role":"${role}"}` : `{"role":"${role}"}`;
  return run(`BEGIN; SET LOCAL ROLE ${role}; SELECT set_config('request.jwt.claims', '${claims}', true); ${query}; COMMIT;`);
}
function lastLine(result: ReturnType<typeof run>) {
  if (result.exitCode) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim().split('\n').filter((line) => line !== 'COMMIT').pop();
}

// Aplicado duas vezes: o arquivo precisa ser idempotente (o atualizador reaplica quando muda).
for (const file of ['tests/security-hardening-fixture.sql', 'sql/158-fechar-portas-banco.sql', 'sql/158-fechar-portas-banco.sql']) {
  const result = Bun.spawnSync(['psql', database, '-X', '-v', 'ON_ERROR_STOP=1', '-f', resolve(import.meta.dir, '../../../deploy/postgres-stack', file)]);
  if (result.exitCode) throw new Error(result.stderr.toString());
}

const customer = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
const superAdmin = '00000000-0000-4000-8000-000000000003';
const newcomer = '00000000-0000-4000-8000-000000000004';

sql(`
  INSERT INTO crm_profiles(user_id, full_name, role, trial_ends_at) VALUES
    ('${customer}', 'cliente@example.com', 'user', NULL),
    ('${other}', 'outro@example.com', 'user', NULL),
    ('${superAdmin}', 'dono@example.com', 'super_admin', NULL);
  INSERT INTO user_roles VALUES ('${superAdmin}', 'admin');
`);
const profile = (id: string) => sql(`SELECT role || '|' || is_paid || '|' || coalesce(plan,'') || '|' || (access_until IS NOT NULL) || '|' || access_locked || '|' || max_whatsapp_numbers || '|' || coalesce(full_name,'') FROM crm_profiles WHERE user_id='${id}'`);

describe('158 – portas do banco fechadas', () => {
  it('um cliente não consegue se dar plano pago, cargo de administrador nem mais números', () => {
    const result = as('authenticated', customer, `UPDATE crm_profiles SET is_paid = true, role = 'super_admin', plan = 'anual', access_until = now() + interval '10 years', max_whatsapp_numbers = 99, full_name = 'Nome Novo' WHERE user_id = '${customer}'`);
    expect(result.exitCode).toBe(0);
    expect(profile(customer)).toBe('user|false||false|false|1|Nome Novo');
  });

  it('um cliente travado não consegue se destravar', () => {
    sql(`UPDATE crm_profiles SET access_locked = true, access_lock_reason = 'pagamento' WHERE user_id = '${other}'`);
    as('authenticated', other, `UPDATE crm_profiles SET access_locked = false WHERE user_id = '${other}'`);
    expect(sql(`SELECT access_locked FROM crm_profiles WHERE user_id='${other}'`)).toBe('t');
  });

  it('um cadastro novo criado pelo navegador nasce sem privilégios', () => {
    const result = as('authenticated', newcomer, `INSERT INTO crm_profiles(user_id, full_name, role, is_paid, plan, access_until, trial_ends_at, max_whatsapp_numbers) VALUES ('${newcomer}', 'novo', 'super_admin', true, 'anual', now() + interval '5 years', now() + interval '5 years', 50)`);
    expect(result.exitCode).toBe(0);
    expect(profile(newcomer)).toBe('user|false||false|false|1|novo');
    expect(sql(`SELECT trial_ends_at IS NULL FROM crm_profiles WHERE user_id='${newcomer}'`)).toBe('t');
  });

  it('o administrador do CRM e o servidor continuam liberando planos', () => {
    as('authenticated', superAdmin, `UPDATE crm_profiles SET is_paid = true, plan = 'mensal' WHERE user_id = '${customer}'`);
    expect(profile(customer)).toBe('user|true|mensal|false|false|1|Nome Novo');
    const granted = as('service_role', null, `SELECT grant_crm_access('outro@example.com', 'anual', 365)`);
    expect(lastLine(granted)).toBe('t');
    expect(sql(`SELECT is_paid || '|' || plan FROM crm_profiles WHERE user_id='${other}'`)).toBe('true|anual');
  });

  it('ninguém de fora executa as rotinas internas', () => {
    for (const call of [
      `SELECT grant_crm_access('cliente@example.com', 'anual', 365)`,
      `SELECT increment_broadcast_sent('${customer}')`,
      `SELECT increment_broadcast_failed('${customer}')`,
      `SELECT increment_crm_metric('sales')`,
    ]) {
      for (const role of ['anon', 'authenticated'] as const) {
        const result = as(role, role === 'anon' ? null : customer, call);
        expect(result.exitCode).not.toBe(0);
        expect(result.stderr.toString()).toContain('permission denied');
      }
    }
  });

  it('só é possível consultar o próprio cargo, nunca o de outra pessoa', () => {
    expect(lastLine(as('authenticated', customer, `SELECT crm_is_super_admin('${superAdmin}')`))).toBe('f');
    expect(lastLine(as('anon', null, `SELECT crm_is_super_admin('${superAdmin}')`))).toBe('f');
    expect(lastLine(as('authenticated', customer, `SELECT has_role('${superAdmin}', 'admin')`))).toBe('f');
    expect(lastLine(as('authenticated', superAdmin, `SELECT crm_is_super_admin('${superAdmin}')`))).toBe('t');
    expect(lastLine(as('authenticated', superAdmin, `SELECT has_role('${superAdmin}', 'admin')`))).toBe('t');
    expect(lastLine(as('service_role', null, `SELECT crm_is_super_admin('${superAdmin}')`))).toBe('t');
    expect(sql(`SELECT crm_is_super_admin('${superAdmin}')`)).toBe('t');
  });

  it('links curtos e pedidos antigos não aceitam gravação anônima', () => {
    expect(as('anon', null, `INSERT INTO short_links(code, target_url) VALUES ('a1', 'https://exemplo.com')`).exitCode).not.toBe(0);
    expect(as('anon', null, `INSERT INTO prompts_mro_orders(status) VALUES ('paid')`).exitCode).not.toBe(0);
    expect(as('authenticated', customer, `INSERT INTO prompts_mro_orders(status) VALUES ('paid')`).exitCode).not.toBe(0);
    expect(as('authenticated', customer, `INSERT INTO short_links(code, target_url, user_id) VALUES ('a2', 'https://exemplo.com/x', '${other}')`).exitCode).not.toBe(0);
    expect(as('authenticated', customer, `INSERT INTO short_links(code, target_url, user_id) VALUES ('a3', 'javascript:alert(1)', '${customer}')`).exitCode).not.toBe(0);
    expect(as('authenticated', customer, `INSERT INTO short_links(code, target_url, user_id) VALUES ('a4', 'https://exemplo.com/x', '${customer}')`).exitCode).toBe(0);
    expect(lastLine(as('anon', null, `SELECT target_url FROM short_links WHERE code = 'a4'`))).toBe('https://exemplo.com/x');
  });

  it('senhas e segredos que estavam no código foram trocados', () => {
    expect(sql(`SELECT admin_password <> 'senha-conhecida' AND length(admin_password) = 64 FROM license_settings`)).toBe('t');
    expect(sql(`SELECT admin_password <> 'senha-conhecida' AND session_secret <> 'segredo-conhecido' FROM whatsapp_page_settings`)).toBe('t');
  });
});

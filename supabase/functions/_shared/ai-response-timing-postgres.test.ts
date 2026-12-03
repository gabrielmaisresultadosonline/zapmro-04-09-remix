import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';
const database = process.env.AI_TIMING_TEST_DB;
if (!database) throw new Error('AI_TIMING_TEST_DB must identify a disposable database');
function sql(query: string) {
  const result = Bun.spawnSync(['psql', database as string, '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', query]);
  if (result.exitCode) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}
for (const file of ['tests/ai-response-timing-fixture.sql', 'sql/146-tempo-resposta-agente.sql']) {
  const result = Bun.spawnSync(['psql', database, '-X', '-v', 'ON_ERROR_STOP=1', '-f', resolve(import.meta.dir, '../../../deploy/postgres-stack', file)]);
  if (result.exitCode) throw new Error(result.stderr.toString());
}
const contact = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
sql(`INSERT INTO crm_contacts VALUES('${contact}'),('${other}');`);
function inbound(id: string, owner = contact) {
  sql(`INSERT INTO crm_messages(contact_id,meta_message_id,direction) VALUES('${owner}','${id}','inbound');`);
}
function enqueue(id: string, initial = 15, renewal = 20, owner = contact) {
  return sql(`SELECT crm_enqueue_ai_response('${owner}','${id}',${initial},${renewal});`);
}
function interval(owner = contact) {
  return Number(sql(`SELECT round(extract(epoch FROM due_at-updated_at)) FROM crm_ai_response_queue WHERE contact_id='${owner}'`));
}
describe('persistent AI debounce in PostgreSQL', () => {
  it('starts at 15 seconds and does not claim a future response', () => {
    inbound('m1'); enqueue('m1');
    expect(interval()).toBe(15);
    expect(sql('SELECT count(*) FROM crm_claim_ai_responses(5)')).toBe('0');
  });
  it('renews to 20 seconds after every additional message', () => {
    inbound('m2'); enqueue('m2'); expect(interval()).toBe(20);
    inbound('m3'); enqueue('m3'); expect(interval()).toBe(20);
  });
  it('duplicate and stale webhooks do not extend the deadline', () => {
    const before = sql(`SELECT due_at FROM crm_ai_response_queue WHERE contact_id='${contact}'`);
    expect(enqueue('m3')).toContain('already_queued');
    expect(enqueue('m1')).toContain('newer_message');
    expect(sql(`SELECT due_at FROM crm_ai_response_queue WHERE contact_id='${contact}'`)).toBe(before);
  });
  it('keeps another conversation at its configured two-minute interval', () => {
    inbound('other1', other); enqueue('other1',120,120,other); expect(interval(other)).toBe(120);
    inbound('other2', other); enqueue('other2',120,120,other); expect(interval(other)).toBe(120);
    expect(interval()).toBe(20);
  });
  it('only one concurrent worker claims a ready response', async () => {
    sql(`UPDATE crm_ai_response_queue SET due_at=clock_timestamp()-interval '1 second' WHERE contact_id='${contact}'`);
    const jobs = [0,1].map(() => Bun.spawn(['psql', database as string, '-X', '-At', '-c', 'SELECT count(*) FROM crm_claim_ai_responses(5)'], {stdout:'pipe',stderr:'pipe'}));
    const counts = await Promise.all(jobs.map(async job => { expect(await job.exited).toBe(0); return Number(await new Response(job.stdout).text()); }));
    expect(counts.reduce((a,b) => a+b,0)).toBe(1);
  });
  it('new input supersedes generation without the old completion deleting it', () => {
    const oldToken = sql(`SELECT claim_token FROM crm_ai_response_queue WHERE contact_id='${contact}'`);
    inbound('m4'); enqueue('m4'); expect(interval()).toBe(20);
    sql(`DELETE FROM crm_ai_response_queue WHERE contact_id='${contact}' AND claim_token='${oldToken}'`);
    expect(sql(`SELECT source_message_id||'/'||status FROM crm_ai_response_queue WHERE contact_id='${contact}'`)).toBe('m4/pending');
  });
  it('does not automatically retry abandoned or ambiguous sends', () => {
    sql(`UPDATE crm_ai_response_queue SET status='processing',updated_at=clock_timestamp()-interval '11 minutes' WHERE contact_id='${contact}'`);
    expect(sql('SELECT count(*) FROM crm_claim_ai_responses(5)')).toBe('0');
    expect(sql(`SELECT status FROM crm_ai_response_queue WHERE contact_id='${contact}'`)).toBe('failed');
  });
  it('keeps the queue inaccessible to browser roles', () => {
    expect(sql("SELECT has_table_privilege('authenticated','crm_ai_response_queue','SELECT')")).toBe('f');
    expect(sql("SELECT has_function_privilege('authenticated','crm_enqueue_ai_response(uuid,text,integer,integer)','EXECUTE')")).toBe('f');
    expect(sql("SELECT has_function_privilege('service_role','crm_claim_ai_responses(integer)','EXECUTE')")).toBe('t');
  });
});
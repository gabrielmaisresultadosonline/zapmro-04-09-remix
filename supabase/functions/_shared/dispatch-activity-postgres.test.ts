import { describe, expect, it } from 'bun:test';
import { resolve } from 'node:path';

const database = process.env.DISPATCH_ACTIVITY_TEST_DB;
if (!database) throw new Error('DISPATCH_ACTIVITY_TEST_DB must identify a disposable database');
function sql(query: string) {
  const result = Bun.spawnSync(['psql', database, '-X', '-At', '-v', 'ON_ERROR_STOP=1', '-c', query]);
  if (result.exitCode) throw new Error(result.stderr.toString());
  return result.stdout.toString().trim();
}
for (const file of ['tests/dispatch-activity-fixture.sql', 'sql/157-monitor-disparos-admin.sql']) {
  const result = Bun.spawnSync(['psql', database, '-X', '-v', 'ON_ERROR_STOP=1', '-f', resolve(import.meta.dir, '../../../deploy/postgres-stack', file)]);
  if (result.exitCode) throw new Error(result.stderr.toString());
}

const user = '00000000-0000-4000-8000-000000000101';
const number = '00000000-0000-4000-8000-000000000201';
const active = '00000000-0000-4000-8000-000000000301';
const paused = '00000000-0000-4000-8000-000000000302';
const completed = '00000000-0000-4000-8000-000000000303';
const flow = '00000000-0000-4000-8000-000000000401';
const contact = (suffix: string) => `00000000-0000-4000-8000-0000000005${suffix}`;

sql(`
  INSERT INTO crm_profiles VALUES('${user}','Cliente Monitor');
  INSERT INTO crm_whatsapp_numbers VALUES('${number}','${user}','Principal','5511888888888','Empresa Monitor','token-sigiloso');
  INSERT INTO crm_settings VALUES('${user}','5511777777777','Legado','outro-token-sigiloso');
  INSERT INTO crm_broadcasts(id,user_id,whatsapp_number_id,name,status,type,total_contacts,next_run_at,updated_at,message_text) VALUES
    ('${active}','${user}','${number}','Campanha ativa','running','template',4,now()+interval '2 minutes',now(),'texto privado'),
    ('${paused}','${user}','${number}','Campanha pausada','paused','message',1,now(),now(),'texto privado'),
    ('${completed}','${user}','${number}','Campanha concluída','completed','message',1,now(),now(),'texto privado');
  INSERT INTO crm_broadcast_items(broadcast_id,status,locked_at,wa_id) VALUES
    ('${active}','queued',NULL,'5511999999999'),
    ('${active}','processing',now()-interval '11 minutes','5511999999998'),
    ('${active}','sent',now(),'5511999999997'),
    ('${active}','failed',now(),'5511999999996'),
    ('${paused}','queued',NULL,'5511999999995'),
    ('${completed}','sent',now(),'5511999999994');
  INSERT INTO crm_scheduled_messages(user_id,whatsapp_number_id,message_data,status,scheduled_for) VALUES
    ('${user}','${number}','{"action":"sendTemplate","content":"texto privado"}','pending',now()+interval '1 hour'),
    ('${user}','${number}','{"action":"sendTemplate"}','processing',now()),
    ('${user}','${number}','{"action":"sendMessage"}','sent',now());
  INSERT INTO crm_flows VALUES('${flow}','${user}','Fluxo de recuperação');
  INSERT INTO crm_contacts(id,user_id,whatsapp_number_id,current_flow_id,flow_state,flow_timeout_node_id,flow_timeout_minutes,last_flow_interaction,last_message_received_at,next_execution_time,updated_at,wa_id) VALUES
    ('${contact('01')}','${user}','${number}','${flow}','running',NULL,NULL,now(),now(),now()+interval '5 minutes',now(),'5511999999993'),
    ('${contact('02')}','${user}','${number}','${flow}','waiting_response','timeout-node',20,now(),now(),NULL,now(),'5511999999992'),
    ('${contact('03')}','${user}','${number}','${flow}','waiting_response',NULL,NULL,now(),now(),NULL,now(),'5511999999991');
  INSERT INTO crm_ai_response_queue(contact_id,status,due_at) VALUES
    ('${contact('01')}','pending',now()+interval '15 seconds'),
    ('${contact('02')}','failed',now());
`);

const activity = JSON.parse(sql('SELECT crm_admin_dispatch_activity()::text'));

describe('AdminCentral dispatch activity', () => {
  it('lists active and paused broadcasts with real queue totals and excludes completed ones', () => {
    expect(activity.broadcasts.map((row: any) => row.name)).toEqual(['Campanha ativa', 'Campanha pausada']);
    expect(activity.broadcasts[0]).toMatchObject({
      full_name: 'Cliente Monitor', display_phone_number: '5511888888888',
      queued_count: 1, processing_count: 1, stale_processing_count: 1,
      sent_count: 1, failed_count: 1, total_count: 4,
    });
  });

  it('groups only pending or processing scheduled and AI work', () => {
    expect(activity.scheduled_messages).toHaveLength(1);
    expect(activity.scheduled_messages[0]).toMatchObject({ action: 'sendTemplate', pending_count: 1, processing_count: 1 });
    expect(activity.ai_replies).toHaveLength(1);
    expect(activity.ai_replies[0]).toMatchObject({ pending_count: 1, processing_count: 0 });
  });

  it('includes flow delays and configured timeouts but not indefinite waits', () => {
    expect(activity.flow_waits).toHaveLength(2);
    expect(activity.flow_waits.map((row: any) => row.wait_type).sort()).toEqual(['delay', 'timeout']);
    expect(activity.flow_waits.every((row: any) => row.contact_count === 1 && row.flow_name === 'Fluxo de recuperação')).toBe(true);
  });

  it('never returns message content, recipients or credentials', () => {
    const serialized = JSON.stringify(activity);
    expect(serialized).not.toContain('texto privado');
    expect(serialized).not.toContain('token-sigiloso');
    expect(serialized).not.toContain('5511999999999');
  });

  it('keeps the aggregate inaccessible to browser roles', () => {
    expect(sql("SELECT has_function_privilege('authenticated','crm_admin_dispatch_activity()','EXECUTE')")).toBe('f');
    expect(sql("SELECT has_function_privilege('service_role','crm_admin_dispatch_activity()','EXECUTE')")).toBe('t');
  });
});

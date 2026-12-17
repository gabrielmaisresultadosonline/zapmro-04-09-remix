#!/usr/bin/env bash
# ============================================================================
#  investigar-acesso.sh — levantamento SOMENTE LEITURA de um acesso indevido
#
#  Mostra, para um período, quem chamou o Admin Central (endereços IP) e
#  quantos disparos/mensagens saíram por cada número cadastrado.
#  Não altera nada e não mostra tokens nem senhas.
#
#  Uso (na VPS):
#    sudo bash deploy/investigar-acesso.sh                       # hoje, 06:00 às 08:40
#    sudo bash deploy/investigar-acesso.sh "2026-12-17 06:00" "2026-12-17 08:40"
#  Horários no fuso de Brasília.
# ============================================================================
set -uo pipefail

cd "$(dirname "$0")/.."
TZ_BR="America/Sao_Paulo"
HOJE="$(TZ=$TZ_BR date +%F)"
INICIO="${1:-$HOJE 06:00}"
FIM="${2:-$HOJE 08:40}"
DB_CONTAINER="${DB_CONTAINER:-zapmro-db}"

case "$INICIO$FIM" in *[!0-9:\ -]*) echo "Use o formato: \"AAAA-MM-DD HH:MM\"" >&2; exit 1;; esac
INI_EPOCH="$(TZ=$TZ_BR date -d "$INICIO" +%s 2>/dev/null)" || { echo "Início inválido: $INICIO" >&2; exit 1; }
FIM_EPOCH="$(TZ=$TZ_BR date -d "$FIM" +%s 2>/dev/null)" || { echo "Fim inválido: $FIM" >&2; exit 1; }
[ "$FIM_EPOCH" -gt "$INI_EPOCH" ] || { echo "O fim precisa ser depois do início." >&2; exit 1; }

RELATORIO="/root/relatorio-acesso-$(TZ=$TZ_BR date +%Y%m%d-%H%M%S).txt"
exec > >(tee "$RELATORIO") 2>&1

titulo() { printf '\n============================================================\n %s\n============================================================\n' "$1"; }
run_sql() {
  docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -P pager=off \
    -v ini="$INICIO" -v fim="$FIM" -v tz="$TZ_BR" 2>&1 <<SQL || echo "  (consulta indisponível nesta instalação)"
$1
SQL
}

echo "Período analisado (horário de Brasília): $INICIO  até  $FIM"
echo "Relatório salvo em: $RELATORIO"

if ! docker ps --format '{{.Names}}' | grep -qx "$DB_CONTAINER"; then
  echo "Container $DB_CONTAINER não está rodando — as partes do banco serão puladas."
else

titulo "1) Disparos criados ou executados no período, por número"
run_sql "
WITH j AS (SELECT (:'ini')::timestamp AT TIME ZONE :'tz' AS a, (:'fim')::timestamp AT TIME ZONE :'tz' AS b)
SELECT COALESCE(n.meta_display_phone_number, n.label, '(número removido)') AS numero,
       COALESCE(u.email, b.user_id::text) AS cadastro,
       LEFT(b.name, 32) AS disparo, b.type AS tipo, b.status,
       b.total_contacts AS contatos, b.sent_count AS enviados, b.failed_count AS falhas,
       (b.created_at AT TIME ZONE :'tz')::timestamp(0) AS criado_em
FROM public.crm_broadcasts b
CROSS JOIN j
LEFT JOIN public.crm_whatsapp_numbers n ON n.id = b.whatsapp_number_id
LEFT JOIN auth.users u ON u.id = b.user_id
WHERE (b.created_at BETWEEN j.a AND j.b)
   OR EXISTS (SELECT 1 FROM public.crm_broadcast_items i
              WHERE i.broadcast_id = b.id AND i.processed_at BETWEEN j.a AND j.b)
ORDER BY b.created_at;"

titulo "2) Mensagens de disparo processadas no período, por número"
run_sql "
WITH j AS (SELECT (:'ini')::timestamp AT TIME ZONE :'tz' AS a, (:'fim')::timestamp AT TIME ZONE :'tz' AS b)
SELECT COALESCE(n.meta_display_phone_number, n.label, '(número removido)') AS numero,
       COALESCE(u.email, i.user_id::text) AS cadastro,
       count(*) FILTER (WHERE i.status = 'sent')   AS enviadas,
       count(*) FILTER (WHERE i.status = 'failed') AS falharam,
       count(*) FILTER (WHERE i.status = 'skipped') AS puladas,
       count(DISTINCT i.broadcast_id) AS disparos
FROM public.crm_broadcast_items i
CROSS JOIN j
LEFT JOIN public.crm_whatsapp_numbers n ON n.id = i.whatsapp_number_id
LEFT JOIN auth.users u ON u.id = i.user_id
WHERE i.processed_at BETWEEN j.a AND j.b
GROUP BY 1, 2 ORDER BY enviadas DESC;"

titulo "3) TODAS as mensagens enviadas no período, por número (disparo, manual, fluxo, I.A.)"
run_sql "
WITH j AS (SELECT (:'ini')::timestamp AT TIME ZONE :'tz' AS a, (:'fim')::timestamp AT TIME ZONE :'tz' AS b)
SELECT COALESCE(n.meta_display_phone_number, n.label, '(sem número)') AS numero,
       COALESCE(u.email, m.user_id::text) AS cadastro,
       count(*) AS enviadas,
       count(DISTINCT m.contact_id) AS pessoas,
       count(*) FILTER (WHERE m.status = 'failed') AS falharam,
       (min(m.created_at) AT TIME ZONE :'tz')::timestamp(0) AS primeira,
       (max(m.created_at) AT TIME ZONE :'tz')::timestamp(0) AS ultima
FROM public.crm_messages m
CROSS JOIN j
LEFT JOIN public.crm_whatsapp_numbers n ON n.id = m.whatsapp_number_id
LEFT JOIN auth.users u ON u.id = m.user_id
WHERE m.direction = 'outbound' AND m.created_at BETWEEN j.a AND j.b
GROUP BY 1, 2 ORDER BY enviadas DESC;"

titulo "4) Textos mais repetidos no período (mostra o que foi enviado em massa)"
run_sql "
WITH j AS (SELECT (:'ini')::timestamp AT TIME ZONE :'tz' AS a, (:'fim')::timestamp AT TIME ZONE :'tz' AS b)
SELECT count(*) AS vezes, count(DISTINCT m.contact_id) AS pessoas, m.message_type AS tipo,
       LEFT(regexp_replace(COALESCE(m.content, ''), E'[\\n\\r]+', ' ', 'g'), 110) AS texto
FROM public.crm_messages m CROSS JOIN j
WHERE m.direction = 'outbound' AND m.created_at BETWEEN j.a AND j.b
GROUP BY m.message_type, 4 HAVING count(*) >= 3
ORDER BY vezes DESC LIMIT 15;"

titulo "5) O que AINDA está na fila para enviar (pare antes que saia)"
run_sql "
SELECT COALESCE(n.meta_display_phone_number, n.label, '(número removido)') AS numero,
       LEFT(b.name, 32) AS disparo, b.status, b.total_contacts AS contatos, b.sent_count AS enviados,
       (b.next_run_at AT TIME ZONE :'tz')::timestamp(0) AS proxima_execucao,
       (b.created_at AT TIME ZONE :'tz')::timestamp(0) AS criado_em
FROM public.crm_broadcasts b
LEFT JOIN public.crm_whatsapp_numbers n ON n.id = b.whatsapp_number_id
WHERE b.status IN ('pending', 'running', 'paused')
ORDER BY b.created_at DESC LIMIT 40;"
run_sql "
SELECT count(*) AS mensagens_agendadas_pendentes,
       count(*) FILTER (WHERE created_at BETWEEN ((:'ini')::timestamp AT TIME ZONE :'tz')
                                             AND ((:'fim')::timestamp AT TIME ZONE :'tz')) AS criadas_no_periodo
FROM public.crm_scheduled_messages WHERE status = 'pending';"

titulo "6) Alterações feitas no período (números, cadastros e senhas)"
run_sql "
WITH j AS (SELECT (:'ini')::timestamp AT TIME ZONE :'tz' AS a, (:'fim')::timestamp AT TIME ZONE :'tz' AS b)
SELECT 'número criado' AS o_que, COALESCE(n.meta_display_phone_number, n.label, n.id::text) AS detalhe,
       (n.created_at AT TIME ZONE :'tz')::timestamp(0) AS quando
FROM public.crm_whatsapp_numbers n CROSS JOIN j WHERE n.created_at BETWEEN j.a AND j.b
UNION ALL
SELECT 'número alterado', COALESCE(n.meta_display_phone_number, n.label, n.id::text),
       (n.updated_at AT TIME ZONE :'tz')::timestamp(0)
FROM public.crm_whatsapp_numbers n CROSS JOIN j
WHERE n.updated_at BETWEEN j.a AND j.b AND n.created_at < j.a
UNION ALL
SELECT 'cadastro criado', u.email, (u.created_at AT TIME ZONE :'tz')::timestamp(0)
FROM auth.users u CROSS JOIN j WHERE u.created_at BETWEEN j.a AND j.b
UNION ALL
SELECT 'cadastro/senha alterado', u.email, (u.updated_at AT TIME ZONE :'tz')::timestamp(0)
FROM auth.users u CROSS JOIN j
WHERE u.updated_at BETWEEN j.a AND j.b AND u.created_at < j.a
ORDER BY quando LIMIT 80;"

titulo "7) Entradas em contas de clientes no período (com endereço IP, quando registrado)"
run_sql "
WITH j AS (SELECT (:'ini')::timestamp AT TIME ZONE :'tz' AS a, (:'fim')::timestamp AT TIME ZONE :'tz' AS b)
SELECT (e.created_at AT TIME ZONE :'tz')::timestamp(0) AS quando,
       e.payload->>'action' AS acao,
       COALESCE(e.payload->>'actor_username', e.payload->>'actor_id') AS conta,
       e.ip_address AS ip
FROM auth.audit_log_entries e CROSS JOIN j
WHERE e.created_at BETWEEN j.a AND j.b
ORDER BY e.created_at LIMIT 100;"
fi

# ---------------------------------------------------------------- acessos ---
# Linhas de log no período: compara o horário de cada linha com o intervalo.
filtrar_periodo() {
  awk -v ini="$INI_EPOCH" -v fim="$FIM_EPOCH" '
    BEGIN { split("Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec", m, " "); for (i = 1; i <= 12; i++) mes[m[i]] = i }
    {
      if (!match($0, /\[[0-9]+\/[A-Za-z]+\/[0-9]+:[0-9:]+ [+-][0-9]+\]/)) next
      s = substr($0, RSTART + 1, RLENGTH - 2)
      split(s, p, /[\/: ]/)
      y = p[3] + 0; mo = mes[p[2]]; d = p[1] + 0
      # dias desde 1970 (calendário gregoriano), sem depender de mktime
      if (mo <= 2) { y--; mo += 12 }
      dias = 365 * y + int(y / 4) - int(y / 100) + int(y / 400) + int((153 * (mo - 3) + 2) / 5) + d - 719469
      off = (substr(p[7], 2, 2) * 3600 + substr(p[7], 4, 2) * 60) * (substr(p[7], 1, 1) == "-" ? -1 : 1)
      t = dias * 86400 + p[4] * 3600 + p[5] * 60 + p[6] - off
      if (t >= ini && t <= fim) print
    }'
}
ler_logs_nginx() {
  for f in /var/log/nginx/*access*.log /var/log/nginx/*access*.log.1; do [ -f "$f" ] && cat "$f"; done
  for f in /var/log/nginx/*access*.log.*.gz; do [ -f "$f" ] && zcat "$f"; done
}
PERIODO_LOG="$(mktemp)"; trap 'rm -f "$PERIODO_LOG"' EXIT
ler_logs_nginx 2>/dev/null | filtrar_periodo > "$PERIODO_LOG"
if [ ! -s "$PERIODO_LOG" ]; then
  docker logs zapmro-gateway 2>&1 | filtrar_periodo > "$PERIODO_LOG" || true
  IP_INTERNO=1
fi

titulo "8) Quem chamou o Admin Central no período (endereço IP e quantidade)"
if [ -s "$PERIODO_LOG" ]; then
  [ "${IP_INTERNO:-0}" = 1 ] && echo "  ATENÇÃO: o registro externo desse horário não existe mais; os IPs abaixo (172.x) são internos e não identificam ninguém."
  grep -aE 'crm-central-admin|admincentral|export-secrets|exportar-(tabela|storage)-vps|acessor-admin' "$PERIODO_LOG" \
    | awk '{print $1}' | sort | uniq -c | sort -rn | head -20 \
    | awk '{printf "  %7d chamadas  —  IP %s\n", $1, $2}'
  echo
  echo "  Primeira e última chamada de cada IP ao Admin Central:"
  grep -aE 'crm-central-admin|admincentral|export-secrets|exportar-(tabela|storage)-vps|acessor-admin' "$PERIODO_LOG" \
    | awk '{ if (!($1 in a)) { a[$1] = $4; o[++n] = $1 } u[$1] = $4 } END { for (i = 1; i <= n; i++) printf "  %-40s %s  até  %s\n", o[i], a[o[i]], u[o[i]] }' | head -20
  echo
  echo "  Quais partes do painel foram chamadas (export-secrets / exportar-* = cópia de chaves e dados):"
  grep -aoE '(crm-central-admin-login|crm-central-admin|export-secrets|exportar-tabela-vps|exportar-storage-vps|acessor-admin|renda-extra-materiais)' "$PERIODO_LOG" \
    | sort | uniq -c | sort -rn | awk '{printf "  %7d chamadas  —  %s\n", $1, $2}'
  echo
  echo "  Navegador/programa usado (ajuda a identificar o aparelho):"
  grep -aE 'crm-central-admin|admincentral' "$PERIODO_LOG" \
    | awk -F'"' '{print $1 "|" $6}' | awk '{print $1 " " substr($0, index($0, "|") + 1)}' \
    | sort | uniq -c | sort -rn | head -10 | sed 's/^/  /'
  echo
  echo "  Os 15 IPs com mais acessos ao servidor inteiro no período:"
  awk '{print $1}' "$PERIODO_LOG" | sort | uniq -c | sort -rn | head -15 | awk '{printf "  %7d acessos  —  IP %s\n", $1, $2}'
else
  echo "  Nenhum registro de acesso desse período foi encontrado (o arquivo pode já ter sido substituído)."
  echo "  Arquivos existentes:"; ls -la /var/log/nginx/ 2>/dev/null | sed 's/^/    /'
fi

titulo "9) O que o painel registrou no período (ações do Admin Central)"
docker logs zapmro-functions --since "$(date -u -d "@$INI_EPOCH" +%FT%TZ)" --until "$(date -u -d "@$FIM_EPOCH" +%FT%TZ)" 2>&1 \
  | grep -E '\[ADMIN\]|impersonate|export|dump|disconnect_whatsapp|delete_user|set_password' \
  | grep -viE 'token|secret|password=|apikey' | cut -c1-220 | tail -60 | sed 's/^/  /'
echo "  (se vier vazio, o registro desse horário já foi substituído ou nada foi anotado)"

titulo "9b) Mensagens que a Meta confirmou mas que NÃO saíram pelo sistema (envio por fora, com chave copiada)"
docker logs zapmro-functions --since "$(date -u -d "@$INI_EPOCH" +%FT%TZ)" 2>&1 \
  | awk '/mensagem local não encontrada/ { p = 1 } p && /userId:/ { u = $NF } p && /metaMessageId:/ { if (!($NF in v)) { v[$NF] = 1; c[u]++ } p = 0 }
         END { n = 0; for (k in c) { printf "  %7d mensagens  —  cadastro %s\n", c[k], k; n++ } if (!n) print "  nenhuma registrada (ou o registro já foi substituído)" }'
echo "  (conta do início do período até agora; o registro guarda só as últimas horas)"

titulo "10) Entradas no servidor por SSH (acesso direto à VPS)"
last -F -i 2>/dev/null | head -25 | sed 's/^/  /' || true
echo
echo "  Tentativas aceitas no período:"
journalctl -u ssh -u sshd --since "$(TZ=$TZ_BR date -d "@$INI_EPOCH" '+%F %T')" --until "$(TZ=$TZ_BR date -d "@$FIM_EPOCH" '+%F %T')" 2>/dev/null \
  | grep -E 'Accepted' | sed 's/^/  /' | head -30 || true

printf '\nPronto. Relatório completo salvo em: %s\n' "$RELATORIO"
printf 'Para descobrir de onde é um IP:  curl -s https://ipinfo.io/SEU_IP\n'

#!/usr/bin/env bash
# =============================================================================
#  travar-meta.sh — troca o segredo do aplicativo da Meta e confere a trava
#
#  Porquê: as chaves dos números foram copiadas. Com "Exigir segredo do app"
#  ligado na Meta, uma chave copiada não envia nada sem o segredo — e o segredo
#  novo passa a existir só neste servidor.
#
#  Uso (na VPS):
#    sudo bash deploy/travar-meta.sh              # grava o segredo NOVO e confere
#    sudo bash deploy/travar-meta.sh --conferir   # só confere, não altera nada
#
#  Nunca mostra chaves nem o segredo.
# =============================================================================
set -uo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STACK="$ROOT/deploy/postgres-stack"
SECRETS="$STACK/secrets.env"
DB_CONTAINER="${DB_CONTAINER:-zapmro-db}"
GRAPH="https://graph.facebook.com/v21.0"
ok()   { printf '\033[32m  ✓ %s\033[0m\n' "$*"; }
warn() { printf '\033[33m  ! %s\033[0m\n' "$*"; }
die()  { printf '\033[31m  ✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ -f "$SECRETS" ] || die "não achei $SECRETS — rode dentro da pasta do projeto na VPS"
command -v openssl >/dev/null || die "openssl não está instalado"
ler() { grep -E "^$1=" "$SECRETS" | tail -1 | cut -d= -f2- | tr -d '\r"'"'"; }
prova() { printf '%s' "$1" | openssl dgst -sha256 -hmac "$2" -r | cut -d' ' -f1; }

APP_ID="$(ler FACEBOOK_APP_ID)"
[ -n "$APP_ID" ] || die "FACEBOOK_APP_ID está em branco em secrets.env"
SO_CONFERIR=""; [ "${1:-}" = "--conferir" ] && SO_CONFERIR="1"

if [ -z "$SO_CONFERIR" ]; then
  echo "Aplicativo da Meta: $APP_ID"
  echo "Cole o segredo NOVO (Configurações do app → Básico → Chave Secreta do Aplicativo → Redefinir)."
  read -r -s -p "Segredo novo: " SEGREDO; echo
  SEGREDO="$(printf '%s' "$SEGREDO" | tr -d '[:space:]')"
  printf '%s' "$SEGREDO" | grep -qE '^[0-9A-Za-z]{20,64}$' || die "isso não parece o segredo do app (só letras e números, sem espaços). Nada foi alterado."
  [ "$SEGREDO" != "$(ler FACEBOOK_APP_SECRET)" ] || warn "esse é o MESMO segredo que já estava no servidor — o invasor também o tem. Redefina na Meta e rode de novo."

  # A Meta precisa aceitar o segredo antes de ele ir para o servidor.
  code="$(curl -sS --max-time 20 -o /tmp/travar-meta.$$ -w '%{http_code}' -G "$GRAPH/$APP_ID" \
    --data-urlencode "fields=id" --data-urlencode "access_token=$APP_ID|$SEGREDO" \
    --data-urlencode "appsecret_proof=$(prova "$APP_ID|$SEGREDO" "$SEGREDO")" 2>/dev/null || true)"
  rm -f /tmp/travar-meta.$$
  [ "$code" = "200" ] || die "a Meta não aceitou esse segredo (resposta $code). Confira se copiou o segredo do aplicativo $APP_ID. Nada foi alterado."
  ok "a Meta aceitou o segredo novo"

  cp -p "$SECRETS" "$SECRETS.antes-de-travar"; chmod 600 "$SECRETS.antes-de-travar"
  if grep -qE '^FACEBOOK_APP_SECRET=' "$SECRETS"; then
    sed -i "s|^FACEBOOK_APP_SECRET=.*|FACEBOOK_APP_SECRET=$SEGREDO|" "$SECRETS"
  else
    echo "FACEBOOK_APP_SECRET=$SEGREDO" >> "$SECRETS"
  fi
  ok "segredo gravado no servidor"

  ( cd "$STACK" && docker compose up -d --force-recreate functions >/dev/null ) || die "não consegui recarregar o servidor"
  gateway_port="$(grep -E '^GATEWAY_PORT=' "$STACK/.env" 2>/dev/null | tail -1 | cut -d= -f2-)"
  pronto=""
  for _ in $(seq 1 45); do
    c="$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' "http://127.0.0.1:${gateway_port:-8000}/functions/v1/" 2>/dev/null || true)"
    [ "$c" = "200" ] && { pronto="1"; break; }
    sleep 2
  done
  [ -n "$pronto" ] && ok "servidor recarregado com o segredo novo" || warn "o servidor ainda não respondeu; veja: cd $STACK && docker compose logs --tail=60 functions"
else
  SEGREDO="$(ler FACEBOOK_APP_SECRET)"
  [ -n "$SEGREDO" ] || die "FACEBOOK_APP_SECRET está em branco em secrets.env"
fi

echo
echo "Conferindo os números conectados (pode levar alguns minutos)…"
docker ps --format '{{.Names}}' | grep -qx "$DB_CONTAINER" || die "o banco ($DB_CONTAINER) não está rodando; não dá para conferir os números"

LISTA="$(mktemp)"; chmod 600 "$LISTA"; trap 'rm -f "$LISTA"' EXIT
docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -At -F '|' -c "
  SELECT n.meta_phone_number_id,
         replace(coalesce(nullif(n.meta_display_phone_number,''), n.meta_phone_number_id), '|', ' '),
         replace(coalesce(u.email, '?'), '|', ' '),
         n.meta_access_token
  FROM public.crm_whatsapp_numbers n LEFT JOIN auth.users u ON u.id = n.user_id
  WHERE coalesce(n.meta_access_token,'') <> '' AND coalesce(n.meta_phone_number_id,'') <> ''
  ORDER BY u.email, n.meta_display_phone_number;" > "$LISTA" 2>/dev/null || die "não consegui ler os números no banco"

protegidos=0; outro_app=0; mortos=0; total=0; trava=""
fora=""; invalidos=""
while IFS='|' read -r pid numero email token; do
  [ -n "$pid" ] && [ -n "$token" ] || continue
  total=$((total+1))
  corpo="$(curl -sS --max-time 15 -G "$GRAPH/$pid" --data-urlencode "fields=id" \
    --data-urlencode "access_token=$token" --data-urlencode "appsecret_proof=$(prova "$token" "$SEGREDO")" 2>/dev/null || true)"
  if printf '%s' "$corpo" | grep -q '"id"'; then
    protegidos=$((protegidos+1))
    if [ -z "$trava" ]; then
      # A mesma chave SEM a prova: se a Meta recusar, a trava já está ligada.
      sem="$(curl -sS --max-time 15 -G "$GRAPH/$pid" --data-urlencode "fields=id" --data-urlencode "access_token=$token" 2>/dev/null || true)"
      if printf '%s' "$sem" | grep -qi 'appsecret_proof'; then trava="ligada"; elif printf '%s' "$sem" | grep -q '"id"'; then trava="desligada"; fi
    fi
  elif printf '%s' "$corpo" | grep -qi 'appsecret_proof'; then
    outro_app=$((outro_app+1)); fora="$fora\n    $numero  ($email)"
  else
    mortos=$((mortos+1))
    motivo="$(printf '%s' "$corpo" | sed -n 's/.*"message":"\([^"]*\)".*/\1/p' | cut -c1-90)"
    invalidos="$invalidos\n    $numero  ($email) — ${motivo:-sem resposta da Meta}"
  fi
done < "$LISTA"

echo
echo "Resultado: $total números com chave salva"
ok "$protegidos protegidos pela trava (chave deste aplicativo, com o segredo do servidor)"
if [ "$outro_app" -gt 0 ]; then
  warn "$outro_app NÃO ficam protegidos por esta trava (chave de outro aplicativo ou segredo diferente):"
  printf '%b\n' "$fora"
  echo "    Esses continuam funcionando no CRM, mas a chave copiada deles também. O dono precisa gerar uma chave nova na Meta e reconectar."
fi
if [ "$mortos" -gt 0 ]; then
  warn "$mortos com chave que a Meta já não aceita (expirada, removida ou número desconectado):"
  printf '%b\n' "$invalidos"
fi

echo
case "$trava" in
  ligada)    ok "TRAVA LIGADA: a Meta já recusa essas chaves sem o segredo. Quem copiou as chaves não envia mais por elas." ;;
  desligada) warn "TRAVA AINDA DESLIGADA: as chaves copiadas continuam funcionando."
             echo "    Ligue agora na Meta: Configurações do app → Avançado → Segurança → \"Exigir chave secreta do aplicativo\" → Salvar."
             echo "    Depois rode:  sudo bash deploy/travar-meta.sh --conferir" ;;
  *)         warn "não consegui conferir se a trava está ligada (nenhum número respondeu com este segredo)." ;;
esac

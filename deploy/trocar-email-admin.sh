#!/usr/bin/env bash
# =============================================================================
#  trocar-email-admin.sh — troca somente o e-mail de entrada do /admincentral
#
#  Uso (na VPS):   sudo bash deploy/trocar-email-admin.sh
#  ou:             sudo bash deploy/trocar-email-admin.sh novo@email.com
#
#  Porquê: o e-mail fica somente no servidor. Esta rotina preserva o hash da
#  senha atual e recria as funções para que o endereço antigo deixe de entrar.
# =============================================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STACK="$ROOT/deploy/postgres-stack"
SECRETS="$STACK/secrets.env"
ok()  { printf '\033[32m  ✓ %s\033[0m\n' "$*"; }
die() { printf '\033[31m  ✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$#" -le 1 ] || die "uso: sudo bash deploy/trocar-email-admin.sh [novo@email.com]"
[ -d "$STACK" ] || die "não achei $STACK — rode dentro da pasta do projeto na VPS"
touch "$SECRETS"; chmod 600 "$SECRETS"

# Não trocar o e-mail de um painel ainda sem senha: isso poderia dar a falsa
# impressão de que o acesso está protegido. O hash existente nunca é regravado.
grep -qE '^ADMIN_CENTRAL_PASSWORD_SHA256=[0-9a-fA-F]{64}$' "$SECRETS" \
  || die "a senha ainda não foi definida; use sudo bash deploy/trocar-senha-admin.sh"

atual="$(grep -E '^ADMIN_CENTRAL_EMAIL=' "$SECRETS" | tail -1 | cut -d= -f2- || true)"
email="${1:-}"
if [ -z "$email" ]; then
  read -r -p "Novo e-mail de acesso do Admin Central${atual:+ [atual: $atual]}: " email
fi
email="$(printf '%s' "$email" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
printf '%s' "$email" | grep -qE '^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$' \
  || die "e-mail inválido"

if grep -qE '^ADMIN_CENTRAL_EMAIL=' "$SECRETS"; then
  sed -i "s|^ADMIN_CENTRAL_EMAIL=.*|ADMIN_CENTRAL_EMAIL=$email|" "$SECRETS"
else
  printf 'ADMIN_CENTRAL_EMAIL=%s\n' "$email" >> "$SECRETS"
fi
ok "e-mail gravado somente no servidor; a senha atual foi mantida"

( cd "$STACK" && docker compose up -d --force-recreate functions >/dev/null )

# "Started" não prova que a função terminou o boot frio. Uma chamada vazia deve
# responder 401; assim confirmamos a rota sem testar ou expor a senha atual.
api_url="$(grep -E '^PUBLIC_API_URL=' "$STACK/.env" | tail -1 | cut -d= -f2- || true)"
gateway_port="$(grep -E '^GATEWAY_PORT=' "$STACK/.env" | tail -1 | cut -d= -f2- || true)"
api_url="${api_url:-http://127.0.0.1:${gateway_port:-8000}}"
login_url="${api_url%/}/functions/v1/crm-central-admin-login"
printf '  aguardando a entrada do Admin Central responder…\n'
pronto=""
for _ in $(seq 1 45); do
  code="$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' \
    -H 'Content-Type: application/json' -d '{}' "$login_url" 2>/dev/null || true)"
  if [ "$code" = "401" ]; then pronto="1"; break; fi
  sleep 2
done
[ -n "$pronto" ] || die "o e-mail foi gravado, mas a entrada não respondeu. Veja: cd $STACK && docker compose logs --tail=100 functions gateway"

ok "servidor recarregado e entrada respondendo"
echo
echo "  Entre em /admincentral com: $email e a senha atual."
echo "  O endereço antigo não entra mais; nenhuma senha foi alterada."

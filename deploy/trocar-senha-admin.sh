#!/usr/bin/env bash
# =============================================================================
#  trocar-senha-admin.sh — define/troca a senha do /admincentral
#
#  Uso (na VPS):   sudo bash deploy/trocar-senha-admin.sh
#
#  Porquê: a senha não fica mais no código nem no site. Ela existe só neste
#  servidor, guardada como hash em deploy/postgres-stack/secrets.env. Ao trocar,
#  quem estava dentro com a senha antiga é derrubado na hora (toda ação do
#  painel reconfere a senha no servidor).
# =============================================================================
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STACK="$ROOT/deploy/postgres-stack"
SECRETS="$STACK/secrets.env"
ok()  { printf '\033[32m  ✓ %s\033[0m\n' "$*"; }
die() { printf '\033[31m  ✗ %s\033[0m\n' "$*" >&2; exit 1; }

[ -d "$STACK" ] || die "não achei $STACK — rode dentro da pasta do projeto na VPS"
touch "$SECRETS"; chmod 600 "$SECRETS"

atual="$(grep -E '^ADMIN_CENTRAL_EMAIL=' "$SECRETS" | tail -1 | cut -d= -f2- || true)"
read -r -p "E-mail de acesso do Admin Central${atual:+ [$atual]}: " email
email="$(printf '%s' "${email:-$atual}" | tr '[:upper:]' '[:lower:]' | tr -d '[:space:]')"
printf '%s' "$email" | grep -qE '^[^@]+@[^@]+\.[^@]+$' || die "e-mail inválido"

read -r -s -p "Nova senha (mínimo 12 caracteres): " senha; echo
read -r -s -p "Repita a nova senha: " senha2; echo
[ "$senha" = "$senha2" ] || die "as senhas não conferem"
[ "${#senha}" -ge 12 ] || die "senha curta demais: use pelo menos 12 caracteres"
printf '%s' "$senha" | grep -q '[0-9]' || die "inclua pelo menos um número"
printf '%s' "$senha" | grep -q '[A-Za-z]' || die "inclua pelo menos uma letra"

hash="$(printf '%s' "$senha" | sha256sum | cut -d' ' -f1)"
unset senha senha2

grava() { # chave valor
  if grep -qE "^$1=" "$SECRETS"; then sed -i "s|^$1=.*|$1=$2|" "$SECRETS"; else echo "$1=$2" >> "$SECRETS"; fi
}
grava ADMIN_CENTRAL_EMAIL "$email"
grava ADMIN_CENTRAL_PASSWORD_SHA256 "$hash"
# variáveis antigas em texto puro não são mais usadas
sed -i -E '/^(ADMIN_CENTRAL_PASSWORD|ACESSOR_ADMIN_PASSWORD|ACESSOR_ADMIN_EMAIL)=/d' "$SECRETS"
ok "senha gravada (só o hash) em deploy/postgres-stack/secrets.env"

( cd "$STACK" && docker compose up -d --force-recreate functions >/dev/null )
ok "servidor recarregado — a senha antiga parou de funcionar agora"
echo
echo "  Entre em /admincentral com: $email e a senha nova."
echo "  Quem estava dentro com a senha antiga foi desconectado."

#!/usr/bin/env bash
# =============================================================================
#  redefinir-autenticador-admin.sh — apaga o Google Authenticator do /admincentral
#
#  Uso (na VPS):   sudo bash deploy/redefinir-autenticador-admin.sh
#
#  Porquê: o painel só abre com senha + código do celular. Se o celular for
#  perdido ou trocado, o autenticador só pode ser refeito aqui, por quem tem
#  acesso ao servidor. Depois disso, a próxima entrada com a senha mostra um
#  QR Code novo; o autenticador antigo deixa de valer na hora.
#
#  Sessões já abertas continuam valendo por até 12 horas. Para derrubar todas
#  agora, troque também a senha: sudo bash deploy/trocar-senha-admin.sh
# =============================================================================
set -euo pipefail
DB_CONTAINER="${DB_CONTAINER:-zapmro-db}"
ok()  { printf '\033[32m  ✓ %s\033[0m\n' "$*"; }
die() { printf '\033[31m  ✗ %s\033[0m\n' "$*" >&2; exit 1; }

docker ps --format '{{.Names}}' | grep -qx "$DB_CONTAINER" || die "o banco ($DB_CONTAINER) não está rodando"

existe="$(docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -At -c \
  "SELECT to_regclass('public.crm_admin_central_totp') IS NOT NULL")"
[ "$existe" = "t" ] || die "a tabela do autenticador ainda não existe; rode antes: sudo bash deploy/atualizar.sh"

read -r -p "Apagar o autenticador atual do Admin Central? Digite APAGAR para confirmar: " resposta
[ "$resposta" = "APAGAR" ] || die "cancelado; nada foi alterado"

apagadas="$(docker exec -i "$DB_CONTAINER" psql -U postgres -d postgres -At -v ON_ERROR_STOP=1 -c \
  "WITH d AS (DELETE FROM public.crm_admin_central_totp RETURNING 1) SELECT count(*) FROM d")"

if [ "$apagadas" = "0" ]; then
  ok "não havia autenticador configurado"
else
  ok "autenticador apagado; o código antigo não vale mais"
fi
echo
echo "  Entre em /admincentral com e-mail e senha: a tela mostrará um QR Code novo."
echo "  Faça isso logo — até lá, quem souber a senha poderia configurar o próprio celular."

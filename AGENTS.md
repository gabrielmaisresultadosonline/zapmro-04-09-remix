## Decisões de arquitetura

- Google export eligibility is enforced in atomic SQL claims and per-account sender policy; opt-in includes unnamed contacts without deleting CRM records or crossing number scopes.
- Ad cover selection follows the actual selected asset type, prioritizing images with ordered fallbacks before video frames so video referrals never render thumbnails as videos.

- Contact sales and CTWA attribution use service-only owner-scoped tables; Meta conversion credentials are isolated per user and WhatsApp number, and Purchase sends use stable sale UUIDs, atomic claims and no automatic retry after ambiguous responses.

- AI reply timing is stored per WhatsApp number and debounced in a service-only PostgreSQL queue; the host ticker claims due replies atomically, superseded generations cannot send, and ambiguous failures are never automatically retried.

- Scheduled messages are claimed atomically in PostgreSQL and dispatched by the existing server ticker through the central send actions; ambiguous sends fail without automatic retries to prevent duplicates.
- Conversation translation settings and cached results live in dedicated owner-scoped PostgreSQL tables; provider calls use the shared OpenAI key resolver, preserve originals and never alter AI/flow state.
- Translated message display uses one shared content-selection rule for the comparison and ordinary body; only text is replaced so media and interactive controls remain intact.

- The AI agent uses the shared response policy and an internal silence marker after contextual reasoning; classification remains active while silence skips sends and alert renewals without changing flow state.

- A gestão de armazenamento do CRM usa RPCs `service_role` pelo AdminCentral; isso mantém métricas e exclusões fora do navegador e isoladas por número.
- Conversation retention uses a server-side batch RPC and a durable message-delete trigger; media removal runs through the Storage API with global reference checks and retryable failures, preserving contacts and automation records.
- Métricas do sistema operacional são registradas por cron local em snapshots; o navegador apenas solicita manutenções e nunca acessa Docker ou o disco diretamente.
- O inventário completo por cadastro é calculado pelo cron em snapshots somente leitura; a tela nunca varre todas as tabelas em tempo real.
- Incoming media expires after the configured retention (crm_incoming_media_expired_batch floor) even inside active conversations, and top-level incoming files older than 24h that no message cites are removed sooner; only flows, templates, AI documents and pending schedules/broadcasts protect them. Files are named by Meta media id so webhook retries never duplicate. Disk-orphan detection lives only in deploy/lib-orfaos-storage.sh (layout global/tenant/bucket/name/version) and refuses deletion above a safety percentage.
- Remover um número arquiva seus fluxos (desligados, whatsapp_number_id NULL, origem em archived_from_*) em vez de apagá-los; a tela de escolha de número permite transferi-los.
- A leitura de uma conversa só avança por ação explícita do usuário; sincronizações automáticas preservam o cursor `last_read_at` monotônico.
- O histórico de templates enviados guarda o texto final já interpolado e a mídia efetiva; a conversa nunca reconstrói novos envios pelos exemplos aprovados.
- A janela de atendimento (24h desde a última mensagem recebida; 72h desde o evento Click-to-WhatsApp em ctwa_opened_at) é calculada só por getConversationWindow (_shared/conversation-window.ts, espelhada em src/lib/conversationWindow.ts) e aplicada no envio livre central (handleInternalSendMessage e crm-webhook); envios da empresa nunca estendem a janela.
- Desconectar um WhatsApp apenas limpa suas credenciais e preserva a caixa; exclusão definitiva é uma ação separada, enquanto cópias de fluxos/templates sempre mantêm a origem intacta.
- Automações (Agente I.A., Recuperador, gatilho de 24h, prompt, fluxo inicial, horário) ficam em crm_whatsapp_numbers.number_settings e sobrepõem crm_settings (_shared/number-settings.ts ↔ src/lib/numberSettings.ts); jobs rodam uma unidade por número conectado para que números do mesmo cadastro nunca compartilhem configuração.
- Fluxos agendados (esperas, timeouts) avançam por um serviço systemd no host (deploy/zapmro-flow-ticker.sh) que chama processScheduled pelo gateway local, além do pg_cron; o navegador nunca é necessário e a reserva atômica em crm_contacts evita duplicidade.
- A geração de prompt pelos atendimentos roda em crm_ai_prompt_jobs (_shared/prompt-builder.ts): rodadas pequenas com trava, avançadas pelo processScheduled e pela tela; nunca processa tudo numa chamada só.
- O teste grátis é global, desativado por padrão e persistido em sales_commercial_settings; a regra pura compartilhada em _shared/commercial-access.ts permite conectar sem plano, mas exige plano para usar conectado quando desativado, e recursos premium continuam pagos mesmo no teste.
- 'Reiniciar' do AdminCentral grava em crm_client_reload_signals (só service_role); cada CRM aberto anuncia presença no canal crm-online-v1 e recarrega ao receber o sinal.
- A chave da OpenAI é escolhida só por _shared/openai-key.ts (resolveOpenAiKey: cadastro → dono do contato/número → legado → servidor, testada e em cache) para Agente I.A., Recuperador e gerador de prompt; assim nunca caem numa chave antiga cancelada.
- Homepage and onboarding videos use the shared HLS queue and resolveMediaUrl; onboarding-videos.ts maps distinct welcome, legacy connection/coexistence and Cloud API slots so tutorials never share a source.
- Onboarding video sizing stays local to its accordion and fullscreen uses the mounted player container (native video fallback on iOS), preserving playback when changing sizes.
- Tutorial videos stream as adaptive HLS produced by the host service zapmro-tutorial-transcoder (queue in sales_tutorials.transcode_status); the original MP4 is never modified and remains the player fallback.
- Daily host backups (deploy/backup-diario.sh via zapmro-backup.timer) dump only the database (no media copy, by owner decision) into /var/backups/zapmro-diario, keeping ZAPMRO_BACKUP_DIAS days locally (default 1) and, when Backblaze B2 keys exist, the dump offsite for ZAPMRO_BACKUP_REMOTO_DIAS days; old folders are removed only after the new dump succeeds. Restore goes through deploy/restaurar-backup-b2.sh into a separate base, never overwriting the live one.
- Flow media blocks whose file is missing from Storage are skipped at send time (the flow continues) and flagged in the editor via MissingMediaWarning, so one lost file never stops a whole flow.
- One-time user popups are rows in crm_user_notices seeded by migration for the target audience; the popup shows while dismissed_at is NULL, so new signups never get past notices and dismissal follows the user across devices.
- Deduplicated uploads (uploadDedupedMedia) reuse a hash path only when mediaFileOpens reads its first byte, and every new upload is read back before reporting success; Storage metadata (list/HEAD) can outlive lost files.
- The open WhatsApp number is per browser tab (sessionStorage) and its credentials overlay shared crm_settings in the UI, so switching numbers in one browser never changes another.
- Orphan-scan lists under /tmp/zapmro-orfaos-* are deleted when automatic cleanup ends and swept daily after 24h; the 10-minute storage cron rescans the disk at most hourly, so maintenance never fills /tmp or burns CPU.
- Homepage video uses signed MP4 uploads to assets and public telemetry through sales-home-analytics; visitor regions and aggregates are service-role-only, raw IPs are never stored, and progress is monotonic per anonymous browser visitor.
- Template broadcast scheduling only sets crm_broadcasts.next_run_at in the future; the existing cloud worker/claim already waits for it, so no browser is needed and resume keeps a still-future schedule.
- Admin Central and every admin-only function authenticate only through _shared/admin-central-auth.ts against a server-side SHA-256 hash (ADMIN_CENTRAL_PASSWORD_SHA256, set by deploy/trocar-senha-admin.sh); no credential or hash lives in the repo or browser bundle, and a missing hash denies everyone.
- Global forced password changes live in service-role-only crm_password_reset_requirements; the old password is invalidated and the new one is set only through a single-use emailed link whose hash is stored there (crm-password-security, _shared/password-reset-delivery.ts), never by knowing the old password; emails go out in atomically claimed batches and the CRM API blocks authenticated actions while pending.

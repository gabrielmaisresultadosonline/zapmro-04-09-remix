# Roadmap

- [x] Criar leitura protegida das listas de disparo, agendamentos, respostas I.A. e esperas automáticas de fluxo por cadastro e número.
- [x] Exibir no AdminCentral o que está em andamento, na fila ou pausado, com atualização periódica e busca.
- [x] Testar a consulta e a tela sem acessar dados reais: 4 testes de tela, 5 testes PostgreSQL, tipagem e abertura da aba na prévia.
- [ ] Aplicar a migração 157 e conferir as filas reais no AdminCentral: depende da atualização externa na VPS.

- [x] Criar no AdminCentral uma ação confirmada para exigir nova senha em todos os cadastros existentes e encerrar sessões antigas.
- [x] Bloquear o CRM com troca validada no servidor, preservando contas, conexões, conversas e workers internos.
- [x] Trocar a senha somente pelo link enviado ao e-mail do cadastro, invalidando a senha antiga e permitindo pedir novo link na tela de entrada.
- [x] Mostrar no AdminCentral quem tem troca pendente e permitir reenvio geral ou individual somente a esses cadastros, inclusive após envio anterior sem recebimento.
- [ ] Aplicar as migrações 155 e 156 e validar o envio e os reenvios reais na VPS: depende da atualização externa e do servidor de e-mail.

- [x] Desativar o teste grátis por padrão, com interruptor persistente no AdminCentral e regra única no site, cadastro, CRM e servidor.
- [x] Permitir cadastro e conexão sem plano; exigir compra ou liberação do suporte para usar um WhatsApp conectado enquanto o teste estiver desativado.
- [x] Validar as regras com testes, conferir as telas públicas e registrar a migração 154 para a VPS.
- [ ] Aplicar migração 154 e validar o interruptor e uma conta sem plano na VPS: depende da atualização externa e de uma sessão real do usuário.

- [x] Registrar status comercial e compras aprovadas na ficha do contato, com origem histórica dos anúncios e envio idempotente à Conversions API for Business Messaging.
- [x] Criar ajustes protegidos de Dataset/token/WABA, orientação de configuração e teste de conexão sem expor o token.
- [x] Validar nove regras, incluindo isolamento por usuário/número, confirmação simulada, token oculto, desktop/celular, tipagem e compilação.
- [ ] Aplicar migrações 151 e 152 e validar Dataset, token e Purchase reais na VPS: depende da atualização externa e das credenciais Meta do usuário.
- [x] Isolar Dataset, token e envios de Purchase por usuário e por número de WhatsApp, sem reutilizar credenciais entre números.

- [x] Diferenciar as áreas de boas-vindas e números por cor e oferecer vídeo pequeno, médio e tela cheia; conferido com vídeo de teste em desktop/celular (acesso real ao CRM depende da sessão externa).

- [x] Criar a tela inicial responsiva de boas-vindas com nome, vídeo principal em todas as visitas e seleção/conexão de números.
- [x] Adicionar cascata de conexão com vídeo e explicação, podendo fechar e manter fechada.
- [x] Criar no AdminCentral a área Cadastro Inicial para vídeos, texto da explicação e tarja laranja ativável.
- [x] Exibir a tarja discreta no topo para quem está conectando ou já usa o CRM.
- [x] Validar três regras, persistência após recarregar, números, uploads simulados, desktop/celular, tipagem e compilação.
- [ ] Aplicar migração 148 e validar uploads e tarja reais na VPS: depende da atualização externa e dos MP4 do usuário.
- [x] Salvar a alteração no repositório.

- [x] Remover Tutoriais e Precisa verificar seu portfólio da navegação pública de /vendas, mantendo Preços e o restante da página.
- [x] Levar links antigos de /vendas/tutoriais ao login do CRM e retirar o atalho público restante na tela de conexão.
- [x] Substituir o exemplo do Assistente I.A. por atendimento de pedido sem preços, descontos ou botão de assinatura.
- [x] Validar desktop, celular, redirecionamento e compilação; salvar a alteração.

- [x] Adicionar vídeo MP4 da página inicial com reprodução muda em segundo plano, chamado sobreposto e controles sem linha do tempo.
- [x] Criar no AdminCentral a aba Vídeo & Estatísticas com envio por URL de upload assinada e prévia do vídeo atual.
- [x] Registrar acessos únicos e visualizações de 50%/100%, com região aproximada pelo IP e dados visíveis somente no AdminCentral.
- [x] Adicionar migração 147 e função pública de telemetria, validar regras, controles, responsividade e compilação.
- [ ] Validar upload e métricas reais após atualizar a VPS: depende do MP4 e do ambiente externo do usuário.

- [x] Corrigir regressão dos fluxos com botão e imagem: nunca repetir sem mídia, preparar o cabeçalho pelo ID da Meta e respeitar falhas dos botões de link.
- [x] Reproduzir a falha anterior e validar 14 testes de envio, mídia, falhas e organização com compilação sem erros.
- [ ] Confirmar um fluxo real com imagem e botão após atualizar a VPS: depende do Meta e da conta externa do usuário.

- [x] Permitir reordenar os botões de fluxo por alça de arraste e pelo número da posição, preservando as setas e a preferência local.
- [x] Validar os movimentos com quatro testes e conferir posição digitada, arraste e setas na prévia isolada.

- [x] Adicionar tempo de resposta por número no Agente I.A.: padrão 15s, renovação de 20s e duração personalizada em segundos/minutos; fila persistente na migração 146.
- [x] Validar 22 testes (incluindo PostgreSQL e reserva concorrente), verificação do agente e controles em 1280px/390px.
- [ ] Aplicar migração 146 e validar envio real com o CRM fechado: depende da atualização na VPS externa e de acesso autenticado indisponível nesta prévia.

- [x] Corrigir a expiração de mídia que acumulou consultas por até 15 horas: limitar varredura e concorrência, preservando referências e contatos.
- [x] Validar dez testes em PostgreSQL e seleção indexada com 50 mil arquivos; fornecer atualização/diagnóstico seguro em deploy/CORRIGIR-LENTIDAO-MIDIAS.md.
- [ ] Aplicar migração 135 e medir CPU, disco e abertura real do CRM: depende de acesso à VPS externa do usuário.

- [x] Remover repetição do corpo nas mensagens traduzidas, preservando áudio, mídia e botões; comparação visual isolada conferida.
- [x] Conferir a execução independente do tradutor e do Agente I.A.; 12 testes aprovados e compilação sem erros.
- [ ] Validar as duas ativações em conversa real: depende da atualização na VPS externa e de sessão autenticada indisponível nesta prévia.

- [x] Corrigir criação e execução de templates agendados por cadastro e WhatsApp.
- [x] Adicionar tradução persistente de textos/áudios, seleção de mensagens e envio traduzido nas conversas.
- [x] Validar 16 testes, incluindo migração PostgreSQL real, concorrência, isolamento e cache de áudio; compilação sem erros.
- [ ] Aplicar migração 134 pelo atualizar.sh e validar agendamento/tradução com mensagens reais: depende da VPS externa do usuário.

- [x] Ajustar retenção para sete dias sem atividade, preservar contatos e proteger arquivos compartilhados.
- [x] Implementar fila durável e remoção pela Storage API na limpeza manual e automática, com repetição segura e diagnóstico na VPS.
- [x] Validar oito testes PostgreSQL, incluindo mensagem simultânea à limpeza, sintaxe dos scripts e verificação das funções.
- [ ] Aplicar a atualização e medir liberação física real: depende de executar atualizar.sh e verificar-limpeza-conversas.sh na VPS do usuário.

- [x] Agente I.A.: reconhecer confirmações no contexto e permitir silêncio sem repetir avisos; 7 testes da decisão de envio aprovados (novos pedidos, arquivos e transferências preservados). Validação com conversa real depende da atualização na VPS.

- [x] Corrigir normalização, validação duplicada e persistência do token OpenAI.
- [x] Adicionar logs seguros para diagnóstico do Agente IA.
- [x] Atualizar os scripts da VPS para o novo repositório GitHub.
- [x] Preservar banco, volumes e secrets com backup antes da atualização.
- [x] Validar a sintaxe dos scripts de implantação.
- [x] Corrigir o callback Google sem depender de ON CONFLICT e validar a migration 094 no deploy.
- [x] Adicionar diagnóstico específico e seguro para o OAuth Google na VPS.
- [x] Corrigir importação Google sem ON CONFLICT legado, com paginação e erros explícitos.
- [x] Chat: envio de documentos (MIME por extensão no front e na Edge; Meta rejeitava octet-stream).
- [x] Chat: microfone confiável (stream único + AudioContext próprio, fallback MediaRecorder, cleanup total).
- [x] Chat: seletor de emojis funcional (Popover com categorias/recentes, insere no cursor).
- [x] Google Contatos: ligar a importação ao botão da conta, não mascarar erros como 0/0 e registrar exportações no diagnóstico.
- [x] Google Contatos: corrigir o botão genérico para importar e separar pendentes globais/por cadastro no diagnóstico.

- [x] Agente IA: organizador Kanban automático, opção de resposta agrupada e correções completas da sincronização Google.
- [x] Templates Meta: variáveis/imagem/botões editáveis no envio (disparador, agendamento, conversa), presets salvos (migration 096), validação estrutural na Edge Function, registro de cliques em resposta rápida e tutorial Utility no criador.

- [x] Módulo /acessor: landing, login/cadastro com 2 dias de teste, dashboard do cliente, admin (OpenAI + WhatsApp oficial/coexistência), webhook com transcrição de áudio e migration 097.
- [x] Corrigir remoção/desconexão de números WhatsApp sem colisão entre contatos, com autorização própria do AdminCentral e preservando as demais caixas.
- [x] Corrigir gatilhos de primeira mensagem após limpar a conversa e validar sua persistência no banco.
- [x] Tornar o diagnóstico dos gatilhos completo por caixa, histórico, decisão e execução do primeiro nó.
- [x] Catálogo de mídias (crm_media_assets) com contador de referências.
- [x] Lixeira de 7 dias (crm_media_gc_queue) + worker diário media-gc.
- [x] Corrigir ownership/permissões do schema Auth e validar o caminho real de login após atualizações da VPS.
- [x] Tornar o backup pré-atualização resiliente a reinícios transitórios do PostgreSQL, sem permitir atualização sem dump válido.

- [x] Criar e validar teste seguro de ocultação do botão de ligação Meta para +55 11 92083-7268.
- [x] Tornar o envio em massa persistente na nuvem, com pausa, retomada, parada e diagnóstico de travamento.
- [x] Impedir definitivamente que textos de anúncios/CTWA substituam o conteúdo real recebido no histórico.
- [x] Exibir a mídia real do anúncio separada da frase exata recebida e impedir gatilhos por texto inferido.
- [x] Tornar gatilhos automáticos fiéis, determinísticos e protegidos contra mensagens simultâneas.
- [x] Reforçar pausa/retomada do disparador e avisar sobre números já enviados antes de uma nova campanha.
- [x] Tornar Pausar/Retomar sempre visíveis no histórico e confirmar no banco cada mudança de estado.
- [x] Validar no deploy que o domínio publicou o frontend com Pausar/Retomar e tratar campanhas legadas em envio.
- [x] Garantir que o bloco Agente IA iniciado por um gatilho envie a abertura e responda sem depender da ativação global.
- [x] Acelerar a abertura das conversas com cache imediato, carga progressiva, fallback realtime paginado e índices compostos.
- [x] Avisar uma vez por usuário após 4 minutos e limpar diariamente históricos sem atividade por 10 dias, preservando contatos e mídias ainda referenciadas.
- [x] Restaurar todos os gatilhos quando a função do webhook chegar antes da migration 104, mantendo reserva condicional contra disparos concorrentes.
- [x] Recuperar conversas perdidas durante períodos offline, estabilizar a paginação concorrente e garantir Realtime na VPS.
- [x] Alinhar conversas legadas sem caixa entre carga, polling e Realtime, reconciliando a lista após reconexões.
- [x] Explicar mensagens sem conteúdo ou mídia disponibilizada pela Meta, eliminando bolhas que mostram somente o horário.
- [x] Criar diagnóstico seguro por número para conexão Meta, webhook, mensagens, agente, fluxos e tempo real na VPS.
- [x] Ampliar o diagnóstico por número para DDI, nono dígito, caixa provável e assinatura Meta sem correspondência exata.
- [x] Corrigir o diagnóstico por phone_number_id/UUID e impedir que a escuta misture mensagens de outras caixas.
- [x] Isolar contatos legados na caixa principal e mostrar a sincronização em tempo real das conversas.
- [x] Impedir mistura de token, WABA, número e templates entre caixas do mesmo cadastro.
- [x] Fazer o nó Aguardar respeitar segundos, minutos e horas e retomar automaticamente sem duplicar a execução.
- [x] Adicionar ao AdminCentral armazenamento por WhatsApp, limpeza manual segura, retenção de 30 dias e aviso ao usuário.
- [x] Ampliar armazenamento com resíduos antigos, números desconectados/removidos, diagnóstico do VPS e retenção de backups.
- [x] Impedir que a medição pesada de resíduos deixe toda a aba Armazenamento vazia.
- [x] Exibir disco total da VPS, Docker, projeto, logs e inventário completo por cadastro sem apagar dados.
- [x] Expirar mídias recebidas após 15 dias (preserva fluxos/templates/agendadas) e mostrar no painel.
- [x] Estabilizar avisos de mensagens não lidas até o usuário abrir a conversa.
- [x] Exibir no histórico do CRM o template do disparo com a mídia e as variáveis realmente enviadas.
- [x] Adicionar ao menu do CRM um guia responsivo das janelas de 24h, 72h, templates e coexistência.
- [x] Preservar números desconectados e permitir cópia de fluxos e templates entre WhatsApps.
- [x] Explicar no guia Regras do CRM a cobrança por mensagem de out/2026: 1.000 grátis por número/mês, R$ 0,0350 depois e envio pelo celular fora da cobrança da API.

- [x] Reorganizar início do CRM conforme referência e adicionar três vídeos independentes no Cadastro Inicial.

- [x] Corrigir a capa dos anúncios de vídeo na conversa; capa e fallback conferidos isoladamente em computador/celular.
- [x] Adicionar opção Google por conta para salvar todos os contatos, mantendo somente renomeados quando desligada e preservando o CRM.
- [x] Validar dez regras de contatos/capa, verificação Deno e compilação; registrar migração 153 para a VPS.
- [ ] Aplicar migração 153 e conferir envio real dos contatos ao Google e anúncio real na VPS: depende da atualização externa e da sessão/conta Google do usuário.

- [x] Impedir que a conversão automática de áudios antigos derrube o editor de fluxos no celular/tablet, mantendo conversão manual e de novos uploads.
- [x] Abrir o editor em horizontal em aparelhos compatíveis, com alternativa responsiva quando o sistema não permitir girar automaticamente.
- [x] Validar o editor real em celular/tablet, retrato e paisagem, com e sem áudio antigo; quatro testes aprovados, tipagem e compilação limpas.
- [ ] Confirmar a rotação automática e a gravação real do áudio em aparelho físico e conta conectada: depende do aparelho e da sessão externa do usuário.

- [x] Filtrar os botões de fluxo da conversa pela palavra digitada na caixa de mensagem, mostrando todos quando nada combina.
- [x] Remover o botão de olho que ocultava a barra de fluxos, mantendo o rótulo e a engrenagem de configuração.
- [x] Validar seis regras em testes e conferir o filtro no navegador com a mensagem em digitação.
- [ ] Conferir o filtro e a barra sem olho na conversa real do /crm: depende da sessão do usuário no próprio login do CRM.

- [x] Remover o plano de 3 meses dos cards da página inicial, deixando Mensal, 6 Meses e Anual.
- [x] Tirar o plano de 3 meses do aviso "Compre um plano" do CRM e levar o destaque de mais popular para 6 Meses.
- [x] Conferir na página inicial os três planos, os preços e o layout, sem erros de execução.

- [x] Abrir a configuração do token da OpenAI em uma janela sobreposta, sem trocar de aba nem perder templates ou fluxos em edição.
- [x] Validar a chave antes de salvar, manter a janela aberta em caso de erro e fechá-la somente após o salvamento.
- [x] Testar preservação do conteúdo, erros de token, compilação e a interação no navegador em computador e celular.
- [ ] Conferir o salvamento com uma chave real dentro de um template ou fluxo autenticado: depende da conta e da chave OpenAI do usuário.
- [x] Exigir o código do Google Authenticator em toda entrada do Admin Central (e do admin do Acessor), com configuração por QR Code na primeira entrada e comando de recuperação na VPS.
- [ ] Conferir a entrada com autenticador na VPS real: depende de atualizar o servidor e do celular do dono.

## Google Authenticator em cada cadastro
- [x] Autenticador por cadastro com liberação só na memória da página; trava no servidor para enviar, templates, fluxo manual, disparos, agendamentos e integrações.
- [x] Áreas Templates, Disparo e Agendamentos pedem o código; botão "Redefinir autenticador" no Admin Central.
- [ ] Conferir na VPS com um cadastro e um celular reais: depende de atualizar o servidor.

- [x] Topo do CRM com nome do usuário, dias até o vencimento e indicador verde/vermelho do autenticador; Configurações e chave da OpenAI só aparecem depois do código.
- [x] Pagamento do plano em janela dentro do CRM (aviso de acesso travado, tarjas e vencimento do topo), com conferência em tempo real que já libera o plano.
- [ ] Conferir um pagamento real e o topo do CRM na VPS: depende de atualizar o servidor e de uma conta de cliente.
- [ ] Impedir no servidor que as chaves cheguem ao navegador antes do código do autenticador: aguardando decisão do dono (mudança grande).

- [x] Manter a pesquisa de Conversas por nome/número e adicionar caixa opcional para procurar a palavra digitada no conteúdo das mensagens.
- [x] Mostrar uma conversa por contato, com a linha completa da ocorrência mais recente, e abrir diretamente a conversa ao clicar; escopo por cadastro e WhatsApp aberto.
- [x] Validar regras em testes e conferir a lista com dados fictícios no navegador em celular e computador.
- [ ] Conferir a pesquisa com mensagens reais dentro de um cadastro conectado: depende da sessão do usuário no CRM.

- [x] Copiar os contatos de um WhatsApp (conectado ou desconectado) para outro conectado, junto com fluxos e templates, sem duplicar nem remover nada da origem.
- [ ] Conferir a cópia de contatos e o reenvio de templates na VPS com dois números reais: depende de atualizar o servidor.

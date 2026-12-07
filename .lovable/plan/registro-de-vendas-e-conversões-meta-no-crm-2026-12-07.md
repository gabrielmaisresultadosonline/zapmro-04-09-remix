# Registro de vendas e conversões Meta no CRM

## O que será incluído

- Na janela aberta ao clicar no nome do cliente, uma seção **Status da venda** com: Novo lead, Em negociação, Aguardando pagamento, Compra aprovada e Compra não realizada.
- Ao escolher **Compra aprovada**, uma confirmação com valor obrigatório, data da compra e observação interna. A venda será registrada em BRL e exibida na ficha com valor, data, origem e situação real do envio à Meta.
- Histórico das mudanças de status e reprocessamento seguro quando houver falha de comunicação. Uma venda confirmada terá um identificador único para impedir Purchase duplicado.
- Em **Configurações**, uma área **Pixel e conversões Meta** para Dataset ID, token protegido, WABA ID, versão da Graph API, ativação e teste de conexão. O navegador nunca receberá o token salvo.

## Origem dos anúncios

- Preservar cada referral Click-to-WhatsApp em histórico próprio, ligado ao contato e à conversa, sem substituir a primeira origem em fechamentos, reaberturas ou transferências.
- Recuperar também os referrals que já estão nas mensagens antigas, permitindo marcar vendas de conversas anteriores sem cadastrar IDs manualmente.
- A venda usa a origem inicial com `ctwa_clid`; se não houver origem ou identificador válido, registra a venda e informa que não é elegível, sem inventar atribuição.

## Servidor e Meta

- Adicionar migração própria para configurações, origens, vendas, histórico e estados de envio, com acesso isolado por proprietário e permissões de alteração somente para o dono do cadastro autenticado.
- Centralizar as ações no servidor do CRM, validando autenticação, propriedade do contato, valores e datas.
- Enviar `Purchase` para `POST /{DATASET_ID}/events`, com `action_source: business_messaging`, `messaging_channel: whatsapp`, WABA ID, `ctwa_clid`, valor e BRL, usando `event_id` estável e `partner_agent` do ZAPMRO.
- Não marcar como enviado sem resposta positiva da Meta. Falhas ficam visíveis e podem ser reprocessadas; respostas ambíguas não disparam tentativa automática.
- Respeitar o prazo de sete dias do evento exigido pela integração: compras mais antigas ficam salvas, mas são marcadas como não elegíveis em vez de gerar evento rejeitado.

## Verificação

- Testes das regras de valor, data, atribuição, elegibilidade, conteúdo do evento e prevenção de duplicidade.
- Conferir a ficha do contato e os ajustes em computador e celular com uma simulação das respostas do servidor.
- Informar separadamente o que foi validado localmente e o que ainda exige Dataset/token reais na VPS.

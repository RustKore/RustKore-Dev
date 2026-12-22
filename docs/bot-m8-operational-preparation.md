# BOT-M8.2 — Preparação operacional (sem ativação)

## Situação verificada localmente

- A branch `codex/bot-m1-foundation` já contém a `origin/main` vigente pelo merge `87d558c`; não há commits da `main` pendentes de integração.
- Os três valores declarados em `wrangler.jsonc` permanecem `BOT_ENABLED=false`, `BOT_AI_ENABLED=false` e `BOT_GATEWAY_ENABLED=false`. Não altere esses valores como parte desta preparação.
- O endpoint HTTP existente é `POST /api/bot/interactions`; o handler autentica Ed25519, valida payload, aplicação, guild/canal e limites, depois consulta o caminho determinístico. Ele não depende do Gateway.
- O manifesto local contém somente `/ask` e `Ask RustKore`/`Perguntar ao RustKore`; a ferramenta local de planejamento detecta conflito e preserva comandos não relacionados. Nenhum comando está sendo registrado nesta etapa.
- O endpoint público, o estado remoto dos comandos, os nomes remotos de secrets, o estado do D1 remoto e a existência de um servidor de teste não foram consultados. Permanecem desconhecidos.
- A guild permitida permanece definida no código (`1578496950393639105`). `BOT_ALLOWED_CHANNEL_IDS` é uma allowlist explícita de IDs exatos, validada e vazia por padrão; a configuração atual não autoriza nenhum canal ao BOT. Nem `general`, nem `project-status`, nem fóruns/tópicos são herdados das variáveis de publicação existentes. Para um piloto futuro, configure somente o ID autorizado do canal de teste; threads e fóruns exigem IDs explicitamente autorizados. DM, canais privados e guilds externas são rejeitados.
- A verificação da Migration 0043 foi reproduzida em D1 local descartável. Não há D1 remoto consultado nem alterado.

## Configuração exigida para uma futura fase HTTP determinística

| Nome                             | Tipo                     | Uso                                               | Estado local conhecido                                                          |
| -------------------------------- | ------------------------ | ------------------------------------------------- | ------------------------------------------------------------------------------- |
| `BOT_ENABLED`                    | Wrangler var             | Liga o assistente                                 | `false`; somente mudar numa versão ativada e autorizada                         |
| `BOT_AI_ENABLED`                 | Wrangler var             | Liga o seletor híbrido                            | Manter `false` na primeira fase                                                 |
| `BOT_GATEWAY_ENABLED`            | Wrangler var             | Liga o caminho Gateway                            | Manter `false`                                                                  |
| `BOT_ALLOWED_CHANNEL_IDS`        | Wrangler var             | IDs exatos autorizados ao transporte HTTP         | Vazio; todos os destinos negados até configuração explícita                     |
| `BOT_DAILY_REQUEST_LIMIT`        | Wrangler var             | Teto global de admissões                          | `250` no Wrangler; máximo validado pelo código: `500`                           |
| `BOT_DAILY_ACTOR_LIMIT`          | Wrangler var             | Teto diário por usuário                           | `40` no Wrangler; máximo validado pelo código: `100`                            |
| `DISCORD_APPLICATION_ID`         | Wrangler var             | Confere a aplicação Discord                       | Já declarado no Wrangler                                                        |
| `DISCORD_APPLICATION_PUBLIC_KEY` | Wrangler var não secreta | Verificação Ed25519                               | Não declarado no Wrangler; precisa ser fornecido antes de aceitar interações    |
| `BOT_LEDGER_HMAC_SECRET`         | Workers secret           | Chaves pseudonimizadas do ledger; mínimo 32 bytes | Obrigatório e distinto do segredo M4/Gateway; não lido nem alterado nesta etapa |
| `rustkore_db`                    | Binding D1 existente     | Ledger e consultas públicas atuais                | Vincula o D1 de produção em deploy; não usar em piloto local                    |

Os IDs acima são informação de configuração, não autenticação. A allowlist do handler continua sendo a autoridade. A presença de `AI` no Worker não autoriza inferência enquanto `BOT_AI_ENABLED=false`.

### Limite de destino desta versão

O código atual aceita somente a guild oficial listada acima; não existe uma variável de guild de teste nem confirmação local de uma aplicação Discord sandbox. Portanto, não é possível declarar pronta uma ativação em servidor de teste sem introduzir mudança de configuração/código ou receber uma guild/canal de teste expressamente autorizados. Não altere a allowlist silenciosamente. Enquanto essa condição não for resolvida, qualquer uso no servidor oficial requer autorização explícita e canal público aprovado.

Discord mantém um único Interactions Endpoint URL por aplicação. Configurá-lo encaminha todos os comandos registrados dessa aplicação para esse endpoint. O manifesto versionado neste repositório declara `/ask` e `Ask RustKore`; o inventário remoto da aplicação não foi consultado e, portanto, qualquer `/architecture` registrado remotamente permanece desconhecido. O handler HTTP mantém compatibilidade com esse nome legado respondendo apenas com um link efêmero ao catálogo público de arquitetura; não altera registros nem executa operações. Assim, apontar o endpoint para `https://rustkore.dev/api/bot/interactions` não deixa o comando legado sem resposta. A configuração do Portal e o inventário remoto continuam etapas externas não executadas; não sobrescreva comandos existentes nem use bulk overwrite.

### Atualização controlada dos 53 posts existentes

O outbox de decisões não é apropriado para esse rollout: cada entrega recalcula a publicação editorial. Para evitar reprocessar decisões, foi preparado `scripts/discord-architecture-components.mjs`, que altera somente `components` da mensagem inicial já associada. Ele exige exportação somente leitura das associações atuais, valida 53 D-IDs únicos, URLs, fórum, guild, autor do bot e correlação no embed; preserva o link de navegação, conteúdo, embeds, tópico e estado arquivado; faz requisições sequenciais e verifica cada resposta. O script não abre tópicos nem grava em D1/outbox. Um timeout ambíguo interrompe a execução; repetir o mesmo comando relê o estado e pula os botões já aplicados. 429 segue `Retry-After` pelo `DiscordClient`; um limite superior não atendido interrompe com segurança.

Preparação futura, ainda não executada:

1. Fazer esta consulta read-only ao D1 remoto e gerar fora do repositório um JSON `{ "version": 1, "guildId": "1578496950393639105", "forumId": "1578604680479641600", "decisions": [{ "decisionId": "Dxx", "recordId": "<architecture_decisions.id>", "threadId": "<thread id>", "starterMessageId": "<starter message id>", "discordTopicUrl": "https://discord.com/channels/<guild id>/<thread id>" }] }`:

   ```sql
   SELECT COALESCE(a.canonical_id, CASE WHEN d.id GLOB 'D[0-9][0-9]' THEN d.id END) AS decisionId,
          d.id AS recordId, l.thread_id AS threadId, l.starter_message_id AS starterMessageId,
          d.discord_topic_url AS discordTopicUrl
   FROM architecture_decisions d
   LEFT JOIN decision_identity_associations a ON a.decision_id = d.id
   JOIN discord_entity_links l ON l.entity_type = 'decision' AND l.entity_id = d.id
   WHERE d.visibility = 'public' AND d.status <> 'draft'
     AND l.destination_key = 'discussions' AND l.target_kind = 'forum_thread'
     AND l.guild_id = '1578496950393639105' AND l.channel_id = '1578604680479641600'
   ORDER BY decisionId;
   ```

   Require 53 distinct D-IDs, records, threads and starter messages. Confirm every URL equals the corresponding guild/thread URL. Do not export titles, bodies or private records.
2. Com `DISCORD_BOT_TOKEN` em variável de ambiente segura e `DISCORD_DECISIONS_FORUM_CHANNEL_ID` igual ao fórum confirmado, executar `npm run discord:architecture-components -- --manifest <arquivo-fora-do-repo>` primeiro. Este modo somente lê Discord e apresenta o estado por D-ID; qualquer associação, autoria, correlação ou componente inesperado bloqueia a execução.
3. Depois da autorização operacional para atualizar o Discord, executar o mesmo comando com `--apply --confirm`. A escrita PATCH contém exclusivamente `{ components }`. A confirmação exige a leitura de retorno com conteúdo e embeds iguais aos anteriores. O script para na primeira falha; retomar é repetir a mesma operação e exportação, sem republicar ou recriar tópicos.
4. Executar novamente o modo de planejamento; o resultado esperado é 53 `already_current`. Threads arquivadas e desbloqueadas são temporariamente desarquivadas para o PATCH, e o script restaura `archived=true` em `finally`; não muda lock, nome ou tags. Um tópico locked, identidade divergente ou falha ao confirmar/restaurar o estado bloqueia a execução. Em interrupção abrupta, reler cada estado no Discord antes de retomar; nunca reabrir manualmente.

O manifesto e a escrita devem permanecer fora de produção até uma autorização específica; não rode o modo `--apply` nesta PR.

## Procedimento preparado — não executar sem autorização de ativação

1. Escolher e autorizar por escrito a guild de teste e canais públicos específicos. Confirmar que a allowlist do Worker atende esse destino; se não atender, abrir uma mudança pequena, testá-la e revisá-la antes de ativar.
2. Fazer inventário somente leitura dos comandos no escopo da guild e salvar o resultado fora do repositório, sem tokens. Validar o manifesto: `node -e 'JSON.parse(require("node:fs").readFileSync("integrations/discord/bot-m3-commands.json"))'`.
3. Planejar sem escrita: `node scripts/discord-bot-command-plan.mjs plan existing-commands.json`. Rever conflitos e confirmar que operações preservam comandos não relacionados. A aplicação futura deve criar/atualizar individualmente os dois comandos conhecidos; nunca usar bulk overwrite.
4. Confirmar remotamente, numa janela autorizada, que a aplicação está configurada para HTTP interactions, que `DISCORD_APPLICATION_PUBLIC_KEY` corresponde à chave do portal, que `BOT_LEDGER_HMAC_SECRET` existe como secret e que o D1 já aplicou migrations 0041–0043. O endpoint alvo seria `https://rustkore.dev/api/bot/interactions`; não configurar nesta etapa.
5. Aplicar a versão com `BOT_ENABLED=true`, `BOT_AI_ENABLED=false`, `BOT_GATEWAY_ENABLED=false` e limites iniciais menores que os defaults se a plataforma de deploy permitir configuração por ambiente. Confirmar os valores efetivos antes do rollout. Não copiar o segredo HMAC para vars, logs, git ou arquivos de exemplo.
6. Em sandbox, verificar PING assinado, `/ask` determinístico, mensagem contextual, respostas públicas/efêmeras, allowlist, replay, duplicação, D1, logs e circuit breaker. Verificar também que AI e Gateway continuam desligados.
7. Ampliar somente após observar os critérios abaixo; o Gateway permanece independente e desligado nesta fase.

Discord recebe interações por HTTP sem cliente Gateway residente, mas o portal precisa ter um Interactions Endpoint URL configurado. O Discord requer resposta inicial em três segundos; o Worker tem deadline local de 2,7s para o handler determinístico. A validade de 15 minutos do token não estende esse deadline. A documentação Discord descreve HTTP interactions e respostas diferidas em [Receiving and Responding to Interactions](https://discord.com/developers/docs/interactions/receiving-and-responding). O manifesto é guild-scoped; o Discord documenta registro/atualização de comandos individuais em [Application Commands](https://discord.com/developers/docs/interactions/application-commands).

## Permissões mínimas

- Para `/ask` e comandos contextuais via HTTP: sem Gateway intents; sem `Message Content`, `Guild Members` ou `Presence`; sem acesso à API administrativa; sem permissão de administrador. Restringir a invocação/visibilidade aos canais autorizados usando as permissões de application commands do Discord. A permissão `Use Application Commands` governa uso pelo participante; a entrega pública também depende das permissões efetivas do canal. Não conceder permissões de moderação, gerenciamento, leitura de histórico ou escrita em canais que não serão usados.
- O comando contextual usa somente a mensagem resolvida que o Discord inclui na interação; não lê o histórico do canal.
- Gateway posterior é uma ativação separada e requer intents adicionais para mensagens/reactions conforme a implementação; a intenção `Message Content` é privilegiada e deve permanecer desabilitada até haver necessidade validada e autorização no portal. O Discord documenta intenções privilegiadas e dados de conteúdo em [Gateway Intents](https://discord.com/developers/docs/events/gateway#gateway-intents).

## Monitoramento e parada

Durante uma ativação autorizada, acompanhar taxas de 2xx/4xx/5xx, assinatura inválida, payload inválido, rejeições de allowlist, replay/duplicação, deadline/timeout, erros de D1 e latência. A instrumentação existente registra métricas sem corpo integral das mensagens, tokens, URLs de webhook ou conteúdo pessoal. Conferir erros e amostras de logs pelo procedimento Cloudflare vigente, sem ativar invocation logs completos.

Parar imediatamente se houver divulgação de informação protegida, resposta fora da allowlist, menção automática, duplicação de efeitos, falha de assinatura, ledger inconsistente, aumento anormal de erros/latência ou impacto nos endpoints operacionais. A desativação emergencial é colocar `BOT_ENABLED=false`; manter AI e Gateway false. Remover o Interactions Endpoint URL e desabilitar somente os dois comandos do bot são ações remotas separadas, que exigem autorização específica.

## Rollback

1. Desabilitar `BOT_ENABLED` na configuração ativada; PING autenticado ainda deve responder, enquanto comandos conversacionais ficam inertes.
2. Se a versão Worker for a causa, restaurar a versão anterior sem alterar D1.
3. Remover a URL de interactions do portal e desativar/remover, individualmente, apenas os IDs de comandos do bot depois de capturar inventário. Preservar comandos não relacionados.
4. Revogar/rotacionar `BOT_LEDGER_HMAC_SECRET` somente mediante plano de rotação coordenado: a rotação invalida a pseudonimização dos recibos antigos e requer preservar as restrições do ledger. Não apagar recibos ou reservas incertas como rollback.
5. Não reverter migrations do ledger por exclusão de tabelas/índices. 0043 não remove linhas: substitui o índice parcial de concorrência para permitir que execução concluída com uso desconhecido deixe de bloquear concorrência, enquanto preserva sua reserva orçamentária. Reversão exige mudança de schema revisada e dados de histórico preservados.

## Preparação separada para IA (não habilitada)

Um futuro seletor requer GPT-OSS-20B via binding nativo `AI`, `BOT_AI_ENABLED=true` numa configuração explicitamente autorizada, orçamento diário/limites revisados e disponibilidade legítima. A primeira operação determinística deve registrar zero inferências/Neurons. Para IA, critérios propostos: zero fatos inventados; zero referências não verificáveis; qualificadores obrigatórios 100% preservados; nenhum acesso protegido; consultas determinísticas e fora de escopo sem inferência; seleções corretas ≥90% na avaliação controlada; erro estrutural <5%; uma inferência por pergunta; reserva dentro dos limites atuais (8.000 Neurons internos/dia com margem nominal de 2.000); latência p95 dentro do caminho diferido medido; consumo efetivo reconciliado quando confiável. Parar admissão de IA em 3036, uso desconhecido, reserva incerta, capacidade não confirmada ou qualquer falha financeira/segurança. Não flexibilizar limites nem interpretar 429 temporário como franquia esgotada. A amostra real já existente não substitui observação operacional nem autoriza ativação automática.

## Auditoria local das migrations do ledger

- `0041_bot_request_ledger.sql` cria recibos técnicos e índices; não armazena transcrições ou IDs Discord crus.
- `0042_bot_request_actor_day_index.sql` adiciona índice parcial para admissões diárias por ator.
- `0043_bot_ledger_completed_usage_unknown.sql` remove e recria apenas o índice parcial de usuário ativo. Um registro `uncertain` com `error_code='usage_unavailable'` continua contando como orçamento reservado, mas não bloqueia novas inferências como execução ainda ativa. `reserved` e resultados realmente incertos continuam únicos por dia/ator.
- A migration 0043 não tem `DELETE`, `UPDATE` ou `DROP TABLE`; os recibos, estimativas e reservas antigas permanecem.
- Teste local dedicado insere registros representativos da estrutura 0042, reaplica 0043 num banco de teste, compara os registros e inspeciona a definição do índice resultante. Testes existentes do ledger cobrem a liberação da trava ativa para `usage_unavailable` e a retenção da reserva financeira. Isso verifica compatibilidade da migração para frente, não o estado/schema do D1 de produção.

## Cloudflare e evidência local

Wrangler documenta secrets como configuração distinta de vars e o uso local de `.dev.vars`; não misturar secret e var com o mesmo nome. D1 migrations devem ser aplicadas/verificadas explicitamente em ambiente local com `--local`; comandos remotos não foram executados. Referências vigentes: [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/), [D1 Migrations](https://developers.cloudflare.com/d1/reference/migrations/) e [Wrangler D1 commands](https://developers.cloudflare.com/workers/wrangler/commands/d1/).

## Critérios de saída para BOT-M8.3

- Guild/canais de teste autorizados e compatíveis com allowlist; endpoint Discord e comandos configurados por autorização separada.
- Secrets presentes e verificados sem exibição; migrations 0041–0043 verificadas no banco destinado.
- Três switches no modo determinístico exatamente como planejado e confirmados no ambiente de teste.
- Fluxo assinado completo e teste de rollback concluídos sem AI/Gateway.
- Métricas operacionais e alertas/limites confirmados; sem impacto nas integrações do APP.
- Revisão humana das respostas e logs sem dados pessoais; autorização antes de qualquer ampliação.

**Estado:** preparação e documentação local concluídas; ativação real permanece bloqueada por falta de destino de teste confirmado, configuração remota e autorização de operação. Nenhuma alteração remota foi realizada.

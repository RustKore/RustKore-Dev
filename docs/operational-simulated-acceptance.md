# Aceitação operacional com identidade GitHub simulada

Data: 2026-12-06 (America/Sao_Paulo)

Este registro complementa a aceitação histórica em `functional-acceptance-report.md`; não substitui nem altera seus resultados externos.

## Escopo e isolamento

- Branch de trabalho: `codex/operational-simulated-acceptance`, baseada em `origin/main` `8b0313291fe7d959bd58eac207a444003e3e9d39`.
- A cópia Git da contribuição RustKore começou em `origin/main` `4019e9d0a7292fc669bf8a56d9996291ed05e117` e permanece local na worktree indicada no encerramento.
- Worker local e D1 descartável: 24 migrations aplicadas. Nenhum binding de produção foi usado; não houve deploy nem migration de produção.
- Respostas simuladas: autorização/troca OAuth, perfil, associação e equipes GitHub, além das leituras de commit/PR/merge. A fixture foi limitada à identidade, número de PR e SHAs locais produzidos. Leituras incompatíveis de SHA e PR responderam 404 e não criaram submissão.
- Componentes reais: Worker, D1, validação state/PKCE, sessão, capacidades, emissão Contributor, MCP, Codex CLI 0.172.0, transições de tarefa, submissão, revisão independente, integração e consultas públicas.
- OAuth oficial, GitHub oficial, Discord, navegador físico/zoom e produção não foram acessados.

Na jornada conectada ao Codex, o login `acceptance-collaborator` foi associado pelo callback OAuth do Worker ao ID GitHub simulado 1001. D1 confirmou o state consumido e a sessão criada. O perfil retornou somente `collaborate`; emissão de escopo administrativo e leitura administrativa retornaram 403. A credencial Contributor foi emitida pela rota interna autenticada, usada pelo Codex para `tools/list`, contexto e `claim_task`; não houve inserção direta de sessão ou credencial do colaborador no banco. Para eliminar colisão com o cache de autorização usado por outros testes Vitest, a regressão de OAuth foi isolada depois no ID 990001; esse teste pós-correção passou individualmente.

Os tokens de revisor e administrador usados exclusivamente para testar revisão independente e integração eram identidades auxiliares descartáveis preparadas no D1 local. Não eram a identidade colaboradora e não foram credenciais reais.

## Contribuição e estado persistido

O Codex selecionou a tarefa legítima `F01 — Upstream architecture inventory` (`3da4a814-edc3-42db-bf57-c1010d3befc1`) através do MCP e criou o primeiro commit documental `d243e8cf616eecbf37a2d9d1b64543df194caaa4`. Após o turno do Codex, fiz uma verificação independente dos símbolos e referências contra o upstream e corrigi a proveniência; o commit final é `0daf09ee2249ac6ace025ba51b45135a868bd455`. O Codex então reivindicou novamente a tarefa via MCP, confirmou branch/SHA e executou a submissão real do Worker para esse SHA. Portanto, a seleção, primeira contribuição e submissão foram feitas pelo Codex; as correções de referência no commit final foram supervisionadas, não atribuídas ao Codex. O inventário usa o upstream OpenKore `master` observado em `a7cfa512f7cda4d71f404ded71c9e1ccf2978a2d`, registra caminhos e símbolos e não copia código upstream. Por ser documentação, a validação pertinente executada foi `git diff --check` antes dos commits.

O processo real de submissão do Worker persistiu o SHA acima e a referência simulada `https://github.com/RustKore/RustKore/pull/42001`. Uma identidade Maintainer independente aceitou a revisão (`02346817-b91b-4acb-88f1-83ece0ccf3eb`). O Worker integrou a submissão depois de observar um merge real, sem fast-forward, na cópia Git local: `dc8dc08872cf5571d7a6c5b62bdb6b8edce4257e`. D1 confirmou tarefa e submissão `accepted`, autoria GitHub simulada 1001, decisão independente aceita e SHA de integração idêntico ao merge local. Dashboard, contribuições públicas e atividade MCP refletiram o resultado. Nenhum remoto foi consultado ou modificado.

## Linha temporal da reserva

Horários abaixo em America/Sao_Paulo; os registros de lease foram convertidos de UTC.

| Evento | Observação |
|---|---|
| 2026-12-05 23:40:46 | Primeira reserva `33f75573-033c-4bea-ae8f-64a4969d67b4`; lease expira às 23:50:46; intervalo recomendado 120 s. |
| Durante o primeiro turno do Codex | Uma chamada heartbeat observada; resposta aceita, `renewed:false`; zero renovações efetivas. O turno produziu o commit inicial `d243e8c` às 23:43:52 (cerca de 3 min de trabalho ativo). |
| 2026-12-05 23:50:46 | A primeira reserva expirou naturalmente após o turno do Codex, durante a verificação local das referências upstream. Não houve liberação voluntária. A correção documental supervisionada foi commitada às 23:51:03, depois da expiração; nenhuma perda de propriedade durante trabalho Codex ativo foi observada. |
| 2026-12-05 23:54:27 | A tarefa precisou ser reivindicada novamente porque a primeira reserva havia expirado antes da submissão do SHA final. Nova reivindicação normal via MCP, lease `38c7f239-27d1-4ac9-b812-d1b3ca498358`; expira às 2026-12-06 00:04:27; intervalo recomendado 114 s. O Codex confirmou branch/SHA e prosseguiu para submeter. |
| Após a submissão | Submissão `e5edc5bb-777c-4a69-b05d-af6f320dfe0d`; revisão independente `02346817-b91b-4acb-88f1-83ece0ccf3eb`; integração local concluídas. O Worker limpou a reserva como parte da transição de estado. |

Não enviamos heartbeat, renovação ou liberação em nome do agente. Não houve duas renovações efetivas nem mais de dez minutos de trabalho ativo. A única chamada aceita com `renewed:false` não comprova manutenção confiável da reserva. O critério de trabalho prolongado e a capacidade de manutenção contínua permanecem `NOT TESTED`; a expiração durante a pausa não é classificada como perda de propriedade durante trabalho ativo. O registro histórico de falha C-04 continua intacto.

O Codex autonomamente consultou ferramentas/contexto, selecionou e reivindicou F01, criou o commit inicial e, após nova reivindicação, submeteu o commit final via Worker. A verificação das fontes upstream, correções finais de proveniência, fixture da identidade revisora/admin, revisão independente e chamada de integração foram supervisionadas/preparadas na jornada. Não houve publicação GitHub oficial nem merge remoto.

## Resultado da aceitação determinística executada

Uma execução anterior terminou em 50,5 s com 24 migrations, 16/16 contratos Node, 274/275 Vitest e 9/11 Playwright. As causas confirmadas foram a colisão da identidade OAuth 1001 com IDs/cache de outros testes e o seletor de rotação que encontrava duas credenciais. A fixture/seed comum foi movida para ID 990001 e a ação de rotação/revogação agora seleciona pelo nome da credencial criada. O cenário MCP também havia falhado com `isError`, sem preservar a mensagem detalhada no relatório anterior; a asserção agora inclui o erro e o cenário passou nas reexecuções direcionada e completa. Os dados preservados não permitem provar a causa exata daquela falha inicial do MCP.

O rate limit residual vinha do `Map` de janelas interno do Worker, compartilhado pelo processo Vitest, combinado ao uso do mesmo administrador em vários casos. O caso de ciclo MCP agora usa um administrador descartável próprio para criar suas tarefas; os limites permaneceram ativos e os demais testes não foram afrouxados. A saída do relatório automatizado continha sessões/CSRF sintéticos em `fixture`; a serialização agora registra apenas os nomes das sessões preparadas, com regressão que verifica a ausência dos valores.

Após as correções, a aceitação direcionada dos dois casos Playwright afetados passou em 38,0 s; nesse comando, as 24 migrations, 275/275 Vitest e 17/17 Node também passaram. A aceitação completa passou em 51,7 s antes do commit e novamente no commit `9104d01d74d75b82cc88c96de71b127da5594e17` em 48,9 s: 24/24 migrations, 275/275 Vitest, 17/17 Node e 11/11 Playwright. O relatório registrou zero falhas, 91,28% de linhas e 73,59% de branches; o JSON não contém chaves `session`/`csrf`. A aceitação local não substitui os checks do GitHub no HEAD do PR.

Não repetimos os 39 grupos manualmente nem executamos o piloto Codex novamente.

## Matriz de classificação atual

| Critério | Classificação | Evidência / dependência restante |
|---|---|---|
| A-01 OAuth real | `NOT TESTED` | OAuth Worker com fixture externa foi exercitado; GitHub OAuth oficial continua dependente de conta/consentimento reais. Não converter a simulação em aprovação externa. |
| A-01 identidade comum simulada | `PASS COM SIMULAÇÃO EXTERNA` | Callback real do Worker, state/PKCE, colaborador 990001, capacidades somente `collaborate`, sessão e credencial Contributor emitida; operações administrativas recusadas. |
| C-03 GitHub real | `NOT TESTED` | Submissão, revisão e integração reais do Worker foram testadas contra fixture restrita e merge local. Verificação de PR oficial permanece pendente. |
| C-03 fluxo interno com GitHub simulado | `PASS COM SIMULAÇÃO EXTERNA` | SHA produzido pelo agente, PR local simulado, SHA/PR incorretos rejeitados, revisão independente, integração e atribuição confirmadas em D1 e no histórico público. |
| C-04 heartbeat autônomo | `NOT TESTED` | Houve uma chamada MCP aceita com `renewed:false`, mas uma única resposta sem renovação não comprova manutenção confiável da reserva. A falha histórica permanece registrada separadamente. |
| C-04 trabalho prolongado | `NOT TESTED` | Trabalho ativo inferior a 10 minutos e zero renovações efetivas; critério exige mais de 10 minutos e pelo menos duas renovações da mesma reserva. |
| DX-01 Discord real | `NOT TESTED` | Nenhuma leitura ou publicação externa nesta jornada; canais/permissões e eventual autorização de publicação permanecem dependências. |
| X-02 zoom nativo | `NOT TESTED` | Nenhuma verificação de zoom nativo em 100%, 150% ou 200% foi realizada. |
| Produção | `NOT TESTED` | Versão implantada e migrations de produção não foram verificadas nem modificadas nesta etapa. |

Conclusão: a aceitação interna consolidada passou no HEAD testado. O fluxo OAuth simulado → identidade comum → credencial MCP → Codex CLI → contribuição → revisão → integração local persistiu corretamente, com a supervisão documental e a interrupção/retomada da reserva descritas acima. OAuth e PR oficiais, manutenção confiável/prolongada da reserva, Discord real, zoom nativo e produção seguem sem validação; portanto, isso não equivale à aceitação integral da plataforma.

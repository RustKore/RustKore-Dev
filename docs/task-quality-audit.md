# Qualidade de execução e aceitação de tarefas

## Escopo e evidências

Auditoria observada em 2026-12-28. As referências abaixo identificam as versões inspecionadas, sem fixar permanentemente o upstream.

- RustKore/RustKore, `main` `8e1f01ce3a3478e46e1d6861ebd73f2a5011214e` e [PR F01](https://github.com/RustKore/RustKore/pull/4). O MCP registrava a submissão `9ede603ce4659629f63029f81b3dc56ec83e2835` como pendente. A ponta da PR observada era `301d62fd3eb0e5eebbd1a6277a7c6fcb3731c7c4`.
- RustKore/RustKore-Dev, `main` `b9933e9088738e90c45bd80da8d39649ffd4b4c5`. O estado observado pelo MCP inclui contexto, critérios, motivos de bloqueio, dependências e histórico de submissões.
- OpenKore/openkore, `master` `e8aa14c1eecf4341434845d77ebb92a3f8777e3e`, observado em 2026-12-28 UTC. A inspeção foi somente leitura. A referência é móvel e uma nova investigação deve registrar seu próprio SHA.

## Diagnóstico

O cliente usa `AGENTS.md` para escopo, evidência, testes, PR e revisão independente. O catálogo funcional define objetivos e critérios. O D1 da plataforma é a autoridade para estado operacional e evidências. O MCP entrega descrição e critérios na reserva e em `get_task`, além do contexto compartilhado. As instruções anteriores enfatizavam a reserva e a autorização, sem exigir explicitamente a busca de omissões e a avaliação da utilidade do resultado.

Em `src/index.ts`, `claim_task` verifica elegibilidade e lease. `submit_task` verifica identidade GitHub, repositório, autoria, SHA e cabeça da PR. Os gatilhos de submissão mantêm a transição consistente. `review_task` exige capacidade de revisão e colaborador distinto, mas anteriormente permitia comentário ausente. A integração exige aceitação e confirmação do merge da PR no SHA efetivamente revisado. `src/task-state.ts` só libera dependentes após integração e verifica contratos e impedimentos. Rejeição reabre a tarefa. Expiração, liberação e bloqueios preservam seus fluxos existentes.

O caminho automatizado comprova essas propriedades de identidade e estado. Ele não lê o conteúdo da PR para determinar se a investigação ou implementação está completa. A revisão automática favorável da PR F01 foi registrada para `9ede603`. O comentário não comprova uma avaliação do objetivo. O MCP ainda mostrava a submissão pendente e não registrava uma decisão de revisão independente na consulta realizada. A revisão independente relatada na solicitação é evidência fornecida pelo solicitante.

## F01 como regressão

O arquivo submetido em `9ede603` enumera tarefas concretas e a fila de AI, mas omite o papel de `TaskManager::reschedule`, mutexes e remoção em `TaskManager::iterate`. Também descreve atualizações de atores genericamente e apresenta uma cadeia linear de dependências. O fluxo verificado em [functions.pl](https://github.com/OpenKore/openkore/blob/e8aa14c1eecf4341434845d77ebb92a3f8777e3e/src/functions.pl#L1059) executa AI quando conectado e elegível, e depois o gerenciador de tarefas. [TaskManager.pm](https://github.com/OpenKore/openkore/blob/e8aa14c1eecf4341434845d77ebb92a3f8777e3e/src/TaskManager.pm#L115) arbitra mutexes e prioridades. [Receive.pm](https://github.com/OpenKore/openkore/blob/e8aa14c1eecf4341434845d77ebb92a3f8777e3e/src/Network/Receive.pm#L2063) consulta listas por ID e cria atores quando necessário. `actor_died_or_disappeared` remove atores das listas. [PacketParser::parse](https://github.com/OpenKore/openkore/blob/e8aa14c1eecf4341434845d77ebb92a3f8777e3e/src/Network/PacketParser.pm#L237) realiza a consulta por switch e `Receive::parse` delega a ele.

A contagem de 46 arquivos Send no texto original diverge dos 42 arquivos `*.pm` observados diretamente nesse SHA. O comando de contagem de chamadas apresentado na revisão posterior produz 482 e os nomes literais únicos somam 341. As contagens dependem do filtro e excluem nomes dinâmicos. [XSTools::bootModule](https://github.com/OpenKore/openkore/blob/e8aa14c1eecf4341434845d77ebb92a3f8777e3e/src/XSTools.pm#L424) está na linha 424, útil para detectar referências imprecisas. A versão posterior da PR detalha o gerenciador e corrige a contagem Send, mas declara a criação e remoção de atores ainda não verificadas. O mapeamento completo de variantes e hooks dinâmicos permanece uma limitação declarada. Não se exige converter todos os módulos para o desenho RustKore, responsabilidade de F05.

A causa observável é uma lacuna entre a verificação de referências isoladas e a cobertura das relações necessárias ao objetivo. A declaração de confirmação abrangente e a revisão automática favorável podem ter reforçado uma impressão indevida de completude. Os registros disponíveis não demonstram o raciocínio interno do executor ou do revisor automático.

## Definition of Done

A definição se aplica proporcionalmente à natureza e ao risco do trabalho.

1. O resultado atende ao objetivo original e aos critérios explícitos. O executor identifica e executa o trabalho implícito indispensável dentro do escopo autorizado.
2. Existe um artefato concreto, acessível e utilizável pelas tarefas dependentes. O executor verifica sua versão entregue e a correspondência com o objetivo.
3. Afirmações e decisões têm evidências proporcionais. Investigações indicam fontes, versões e distinção entre fatos e propostas. Implementações demonstram comportamento relevante e casos negativos. Documentação é conferida contra o procedimento ou contrato descrito. Uma alteração pequena pode exigir apenas inspeção direta.
4. Limitações, incertezas e bloqueios reais são registrados com impacto e ação necessária. Uma omissão essencial impede a aceitação. Um impedimento externo deve seguir o fluxo de bloqueio existente.
5. A revisão independente examina o artefato e o objetivo original, procura omissões e inconsistências e registra sua fundamentação e evidências. A rejeição indica correções acionáveis.
6. A conclusão operacional requer aceitação independente e integração verificada conforme a governança. Commit, PR, testes ou revisão automática isolados não bastam.

## Fluxo efetivo

O responsável pela definição registra objetivo, escopo, restrições e critérios observáveis. O executor consulta o contexto e os bloqueios, reserva trabalho elegível, mantém o lease e verifica a entrega antes de submeter SHA e PR com evidências e limitações no resumo. O revisor consulta `get_task`, inspeciona o HEAD atual da PR e usa `review_task` com decisão, justificativa e `reviewedCommitSha` na aprovação. Atualizações descendentes preservam a submissão. Uma reescrita exige regularização explícita pelo revisor com `regularizeHistory`. Mudanças após aprovação exigem nova revisão independente. Uma rejeição reabre a tarefa para correção. A aceitação fica vinculada ao SHA revalidado. A integração exige ação autorizada após merge e validação GitHub. Só então os dependentes ficam elegíveis.

As instruções em `src/mcp-tools.ts` são fornecidas na descoberta, inicialização, contexto e descrição das ferramentas. O servidor reutiliza a mesma definição. A justificativa é obrigatória em `review_task` e a aceitação revalida a identidade do artefato. Nenhuma nova tabela ou estado é necessário.

## Limites e riscos

A justificativa pode ser superficial e a revisão independente pode errar. A validação objetiva não certifica a verdade das afirmações, a cobertura semântica ou a qualidade de uma revisão. O revisor deve rejeitar evidência insuficiente mesmo com todos os controles técnicos satisfeitos. A política não autoriza publicação, mudança de escopo ou dispensa de bloqueios. Esta alteração exige revisão e implantação autorizadas para produzir efeito no serviço remoto.

## Validação local

O teste `applies independent quality review to representative task deliveries` em `test/index.spec.ts` percorre a API administrativa local e o MCP real com D1 e GitHub simulados. As decisões qualitativas são fornecidas explicitamente pelo revisor de teste.

| Cenário | Evidência observada |
| --- | --- |
| Investigação completa | Submissão pendente, revisão aceita e tarefa aprovada |
| F01 incompleta | Falta do gerenciador e do ciclo de atores fundamenta rejeição e reabertura |
| Implementação com testes verdes | Falta de tratamento de desconexão fundamenta rejeição |
| Documentação | Procedimento e verificação examinados no cenário simulado |
| Alteração pequena | Comparação direta do rótulo solicitado |
| Dependência externa | Tarefa permanece inelegível até integração do pré-requisito |

O teste também verifica rejeição de justificativa vazia e de aceitação com cabeça da PR alterada. A revisão não é executada por um avaliador semântico automático. Os exemplos simulam a decisão independente e verificam seus efeitos reais no coordenador.

Foram executados `npm test` (746 testes Vitest e 94 testes Node), `npm run lint`, `npm run format:check`, `npx tsc --noEmit`, `git diff --check` e `npx wrangler d1 migrations apply rustkore-db --local --persist-to /tmp/rustkore-quality-d1`. Os testes Node precisaram do executável Git das Command Line Tools no PATH deste ambiente macOS. Nenhuma migração ou implantação remota foi executada.

> **Historical reference only.** M4 comment synchronization has been removed from the active Worker and Gateway, and must not be reactivated. This document records an old implementation contract; it is not a current feature or activation plan. The official site discussion and Discord community discussion are independent. See the [current operating model](discord-operating-model.md).

# Contrato de edição e exclusão de comentários Discord — M4.2

O Worker/D1 continua sendo a fonte canônica. O Gateway é um transporte durável e filtrado. A fila local pode reter conteúdo de revisão até a entrega, mas nunca se torna um segundo histórico de domínio.

## Eventos Discord → Workspace

- `MESSAGE_UPDATE` só altera comentário já associado ao ID exato da mensagem, dentro do servidor, fórum e tópico atualmente autorizados. São aceitos apenas textos completos não vazios, limitados a 4.000 caracteres, e `edited_timestamp` válido. Payload parcial sem texto é inconclusivo e não muda o registro.
- Para comentário humano, a identidade vem do vínculo M2 persistido no comentário e é comparada ao autor Discord do evento quando o payload contém esse campo. Bot, webhook, autor divergente, vínculo revogado, colaborador suspenso/encerrado, decisão privada ou discussão fechada não atualizam o conteúdo canônico.
- `MESSAGE_DELETE` e `MESSAGE_DELETE_BULK` usam apenas IDs de mensagens associadas e o contexto do tópico allowlisted. Não atribuem a exclusão a uma pessoa: Discord não fornece esse dado nesses eventos. O texto canônico atual é substituído por `[deleted]`, o comentário é arquivado e se registra um tombstone sem texto.
- Evento fora de ordem não sobrescreve revisão mais nova. Cada dispatch tem ID derivado de tipo, ID da mensagem e sequência Gateway; nonce HMAC e recibo D1 protegem replay. Reentrega do mesmo dispatch termina como duplicata.
- Edição de publicação do bot não é reimportada. Eventos sem mapeamento canônico são ignorados; nenhum tópico ou mensagem é descoberto por semelhança de texto.

## Workspace → Discord

- O autor pode editar seu comentário com revisão esperada; um revisor autorizado pode excluí-lo. Sessão, capacidade e estado de suspensão são revalidados no ponto de escrita.
- Comentários publicados pelo site só recebem um `message_id` depois que a resposta do POST confirma o ID do bot e o tópico exatos. Edição e exclusão revalidam em D1 essa associação imutável, o vínculo atual do tópico, a visibilidade, a decisão aberta, o autor ativo e sua capacidade. `PATCH` altera somente o ID persistido e valida a resposta do bot; diante de resposta perdida, repete a mesma mutação idempotente no mesmo ID/revisão e nunca cria outra mensagem. `DELETE` também usa apenas esse ID; 404 após tentativa incerta confirma que a mensagem já não existe. A implementação não depende de uma leitura REST adicional do canal antes da mutação.
- Edição de comentário originalmente escrito no Discord atualiza o registro canônico e seu histórico sem texto anterior. A mensagem humana original não pode ser editada pelo bot; a interface informa que ela permaneceu inalterada. Exclusão no Workspace arquiva o comentário canônico e preserva a mensagem humana no Discord.
- A exclusão explícita de comentário publicado pelo bot pode excluir somente aquela mensagem do bot. Publicação de comentário novo permanece controlada pela outbox M4.1; tópico ausente mantém a obrigação em espera.
- Outbox de lifecycle coalesce operações ainda não processadas por comentário e guarda revisão/estado, não corpo. Edições recebidas durante uma entrega podem substituir a intenção pendente. Um lease expirado é retomável após reinício.

## Concorrência e encerramento

- Revisões de Discord ordenam-se por `edited_timestamp`; revisões do Workspace usam contador D1 com `expectedRevision`. Um evento antigo é receipted como conflito sem sobrescrever estado atual.
- Se o site editar depois de uma mensagem Discord existente, o Workspace permanece canônico e mostra que a postagem humana não foi alterada. Uma revisão Discord posterior e comprovadamente mais recente pode voltar a sincronizar o texto. Não há resolução automática baseada em nome, conteúdo parecido ou “última escrita” sem revisão.
- Decisões privadas nunca publicam. Decisões encerradas não aceitam novas edições de comentário via site ou Discord. Exclusão explícita pode arquivar comentário em discussão encerrada, respeitando autorização atual.
- Perda do tópico, mudança do vínculo, mensagem de bot inesperada, falha de autorização e respostas incertas deixam estado visível como bloqueado/pendente/uncerto; não recriam publicações.
- A exclusão automática de mensagem humana no Discord, impersonação, webhooks com identidade de usuário e coleta de histórico parcial estão fora do contrato.

## Dados e retenção propostos

O histórico D1 registra revisão, operação, fonte, autor autenticado (quando aplicável) e horário, sem texto anterior. Tombstones guardam apenas identificadores e resultado. A proposta de retenção está em `docs/privacy/m4-discord-retention-proposal.md`; os prazos ali descritos continuam sujeitos à decisão de privacidade antes da ativação.

## Referência oficial do transporte

Discord documenta `MESSAGE_UPDATE`, `MESSAGE_DELETE` e exclusão em lote no [Gateway Events](https://docs.discord.com/developers/events/gateway-events). O evento de exclusão documenta ID da mensagem, canal e, quando disponível, servidor; não documenta autor da exclusão. A semântica parcial de `MESSAGE_UPDATE` exige que campos ausentes sejam tratados como desconhecidos, nunca como exclusão.

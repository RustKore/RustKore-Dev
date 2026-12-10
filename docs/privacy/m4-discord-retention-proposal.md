# Proposta de privacidade e retenção para M4

Este documento prepara a revisão pré-ativação. Não altera o aviso oficial, não habilita `PRIVACY_TREATMENT_ENABLED` e não aprova prazo legal. Conteúdo e metadados Discord só podem ser tratados nos tópicos públicos de decisões que o Worker autorizar.

| Categoria | Finalidade / dados | Proposta para decisão humana |
| --- | --- | --- |
| Fila local do Gateway | Corpo textual elegível, IDs de mensagem/tópico, timestamp e estado de entrega; não guarda mensagens filtradas | Remover o corpo após confirmação terminal; na expiração (atualmente 168 h), apagar corpo e manter somente tombstone técnico pelo prazo aprovado para recuperação. Limitar o SQLite local por bytes e eventos. |
| Checkpoints / sessão | Sequência Gateway, sessão resumível, cursor seguro REST, high-water e posição de reconciliação | Manter enquanto a instalação operar e apagar ao desinstalar/rotacionar a identidade do bot; checkpoints não são conteúdo canônico. |
| Recibos de evento | ID da mensagem, servidor/fórum/tópico, resultado e timestamp; sem corpo nem ID de autor não vinculado | Reter pelo prazo de defesa contra replay/duplicação aprovado; uma proposta inicial é 180 dias, com expiração particionada/limitada e avaliação de necessidade. |
| Nonces HMAC | UUID e timestamp de uso | TTL operacional de 10 minutos; remover expirados em escrita autenticada. |
| Vínculo comentário/mensagem | ID canônico, decisão, IDs Discord, autor vinculado, origem, revisão e estado | Reter enquanto o comentário canônico e a discussão forem retidos; manter tombstone mínimo se excluir conteúdo para preservar idempotência e trilha de auditoria, sujeito a solicitação aplicável. |
| Comentário canônico | Texto público, autor GitHub, categoria (nota/pergunta/objeção/sugestão), decisão e histórico | Seguir retenção do registro arquitetural e seus direitos de acesso/correção; não criar cópia de domínio no Gateway. |

Antes da ativação, atualizar o aviso de privacidade com a finalidade de sincronização, Discord como interface, categorias de dados, identificadores, retenção aprovada, controles, contato e tratamento de exclusão/desvinculação. Atualizar o inventário de dados e a avaliação de impacto, incluindo Worker/D1, logs, backups e SQLite local. Confirmar com jurídico/privacidade os prazos sugeridos; nenhum prazo desta proposta deve ser tratado como decisão vigente.

Desvincular Discord interrompe novas importações e publicações para aquele colaborador, mas não deve apagar automaticamente comentários canônicos já contribuídos. Suspensão faz a mesma pausa por autorização. Encerrar/privar uma decisão suspende entregas e importações. Exclusão de comentário no M4.2 requer tombstone e reconciliação; uma mensagem ausente em histórico parcial não prova exclusão. Moderadores não são atribuídos como autores do texto original. O bot nunca apaga mensagens humanas nem se passa por usuários.

Antes de ativar em produção, definir expiração para recibos e tombstones, validar backup/restore, assegurar que logs e cópias não retenham texto além da regra, e publicar a atualização de política por processo autorizado. Nesta etapa, M4 continua desativado em produção.

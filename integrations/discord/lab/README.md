# Laboratório Discord local

Ambiente para validar M4.1 com o Worker Wrangler e D1 locais, o Gateway local e os recursos existentes do projeto que o proprietário autorizou. Os testes usam o servidor atual e o fórum privado `forum-poc`; a allowlist do Worker limita a persistência aos tópicos vinculados usados nos testes. Eventos de outros canais acessíveis ao bot são descartados antes do armazenamento e do encaminhamento. Não é necessário criar servidor, bot ou aplicação OAuth.

M3 e tratamento de privacidade ficam desativados no Worker local; M4 é habilitado somente no D1/Worker local. A autenticação de aceitação usa a fixture de sessão existente dos testes e uma fixture D1 associada aos IDs reais verificados. Ela não valida OAuth ponta a ponta e não altera a autorização canônica do Worker. Os callbacks de produção permanecem configurados; callbacks locais já autorizados são usados apenas pelo Worker loopback.

## Preparação única

1. Copie `.dev.vars.example` para `.dev.vars` e `.env.example` para `.env`. Gere um HMAC aleatório de pelo menos 32 bytes e mantenha o mesmo valor nos dois arquivos.
2. Preencha os IDs reais do servidor, fórum e aplicação existentes em `.dev.vars`; coloque o token do bot existente apenas em `.env`. Ao iniciar, o script copia esse token para o `.dev.vars` local do Worker, valida que ambos correspondem e restringe as permissões do arquivo. OAuth client secrets não são necessários para a aceitação por fixture.
3. Inicie com `npm run discord:lab -- start`. Para entregar um comentário pendente do Workspace pelo handler Cron local, execute `npm run discord:lab -- scheduled`. Pare com `npm run discord:lab -- stop` e consulte os processos com `npm run discord:lab -- status`.

O script recusa endpoints Worker fora do loopback, IDs vazios ou iguais aos canais oficiais conhecidos, flags M3/privacidade ativadas e URLs de callback diferentes das URLs locais. Wrangler roda com configuração própria e `--local`; D1 usa apenas armazenamento local. O Gateway não recebe credenciais D1 ou GitHub. Dados e processos ficam em `.discord-lab/`, ignorado pelo Git. O estado operacional do Gateway fica no volume local e pode ser interrompido e reiniciado sem perder a fila.

Docker Compose do Gateway permanece disponível em `integrations/discord/gateway/compose.yaml`; a execução direta do script é a opção padrão para que Worker e Gateway compartilhem os segredos locais sem publicar portas externas.

## Evidência e limites

O start/status não afirma que a API Discord foi testada: isso depende de bot/aplicação/servidor configurados e de uma identidade humana vinculada. O Gateway expõe métricas em `http://127.0.0.1:8080/healthz`; o Worker executa em `http://127.0.0.1:8787`. Logs não devem conter conteúdo, tokens ou segredos. A revisão de retenção está em `docs/privacy/m4-discord-retention-proposal.md` e é uma proposta, não uma política publicada.

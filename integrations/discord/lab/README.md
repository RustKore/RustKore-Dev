# Laboratório Discord local

Ambiente isolado para validar M3/M4 localmente. Usa um Worker Wrangler próprio com D1 local, um bot e uma aplicação de desenvolvimento separados, e um Gateway local. As flags locais deixam M3 e tratamento de privacidade desativados; M4 é habilitado apenas neste Worker local. O arquivo de configuração não contém IDs do servidor ou canais oficiais e não declara rotas nem recursos remotos.

## Preparação única

1. Crie um servidor privado Discord de laboratório e um fórum de teste. Crie uma aplicação/bot de desenvolvimento independente, adicione o bot somente ao servidor de laboratório e habilite apenas a intent privilegiada `MESSAGE_CONTENT` se os testes de conteúdo exigirem. Não use o bot, servidor ou aplicação oficiais.
2. Crie aplicações OAuth de teste separadas no GitHub e no Discord. Cadastre exatamente `http://127.0.0.1:8787/auth/callback` e `http://127.0.0.1:8787/auth/discord/callback` como callbacks. Nenhum token de produção deve ser copiado.
3. Copie `.dev.vars.example` para `.dev.vars` e `.env.example` para `.env`. Gere um HMAC de pelo menos 32 bytes aleatórios e use o mesmo valor nos dois arquivos. Preencha os IDs e segredos da aplicação e do bot de teste. Deixe os valores de produção fora desses arquivos.
4. Inicie com `npm run discord:lab -- start`, pare com `npm run discord:lab -- stop` e consulte os processos com `npm run discord:lab -- status`.
5. Entre no Worker local usando OAuth GitHub de teste e use a opção normal de vincular Discord no perfil. A identidade só é validada quando uma pessoa vincula sua conta real; o laboratório não cria vínculos artificiais.

O script recusa endpoints Worker fora do loopback, IDs vazios ou iguais aos canais oficiais conhecidos, flags M3/privacidade ativadas e URLs de callback diferentes das URLs locais. Wranger roda com configuração própria e `--local`; D1 usa apenas armazenamento local. O Gateway não recebe credenciais D1 ou GitHub. Dados e processos ficam em `.discord-lab/`, ignorado pelo Git. O estado operacional do Gateway fica no volume local e pode ser interrompido e reiniciado sem perder a fila.

Docker Compose do Gateway permanece disponível em `integrations/discord/gateway/compose.yaml`; a execução direta do script é a opção padrão para que Worker e Gateway compartilhem os segredos locais sem publicar portas externas.

## Evidência e limites

O start/status não afirma que a API Discord foi testada: isso depende de bot/aplicação/servidor configurados e de uma identidade humana vinculada. O Gateway expõe métricas em `http://127.0.0.1:8080/healthz`; o Worker executa em `http://127.0.0.1:8787`. Logs não devem conter conteúdo, tokens ou segredos. A revisão de retenção está em `docs/privacy/m4-discord-retention-proposal.md` e é uma proposta, não uma política publicada.

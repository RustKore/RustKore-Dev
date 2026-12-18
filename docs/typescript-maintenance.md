# Manutenção do TypeScript

Decisão de 2026-12-18.

## Política

- Usar uma única versão do TypeScript em todo o projeto.
- Atualizar o TypeScript somente para versões oficialmente suportadas pelo typescript-eslint.
- Permitir atualizações intermediárias compatíveis e correções de segurança.
- Não usar versões experimentais, instalações forçadas (`--legacy-peer-deps`, `--force`) nem supressão de incompatibilidades.
- Manter o Dependabot ativo.

## Estado atual

- TypeScript 5.9.x.
- A atualização para TypeScript 7.0.2 (PR #90) foi encerrada sem merge. Motivos:
  - O typescript-eslint 8.75.0 e a versão mais recente, 8.76.0, declaram `typescript <6.1.0`. Com TypeScript 7, `npm run lint` falha ao carregar o ESLint.
  - O TypeScript 7 não expõe a API do compilador usada por `scripts/bot-source-indexer.mjs` (`ts.createSourceFile`, `ts.ScriptTarget`). O teste `scripts/bot-source-indexer.test.mjs` falha com TypeScript 7.

## Reavaliação

- Acompanhar o suporte oficial ao TypeScript 7 no issue [typescript-eslint/typescript-eslint#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940).
- Quando o typescript-eslint suportar TypeScript 7, reavaliar a migração. Incluir na reavaliação a compatibilidade do indexador de código e a validação completa (`tsc --noEmit`, lint, formatação, testes unitários, testes de Node, aceitação e `wrangler deploy --dry-run`).

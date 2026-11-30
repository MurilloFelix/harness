---
description: Traz a versão nova do Harness para este projeto, sem tocar no que é do projeto.
---

Atualize o Harness deste projeto.

1. Rode `harness update --dry-run` e mostre ao dono, em poucas linhas:
   - **o que mudou no Harness** desde a versão deste projeto (a lista *O que mudou* que o comando imprime), em palavras simples: o que ele ganha e o que muda para ele no dia a dia, não a lista de commits;
   - o que muda nos arquivos: do core atualizados, removidos e mantidos por terem sido alterados aqui; chaves novas no `.harness/harness.yml`.
   - Sem a CLI (`harness` não encontrado), explique que a atualização precisa dela. Ela é instalada uma vez, na pasta `cli/` do repositório do Harness, com `npm link`. Pare aqui.
   - Se ele parar por mudança sem commit, mostre os arquivos e pergunte se o dono quer commitar antes.
2. Com o sim do dono, rode `harness update`.
3. Arquivo do core **mantido** por ter sido alterado aqui: mostre o `git diff` dele. A mudança tem de ir para o Harness (para todos os projetos) ou para o `.harness/project.md` (se for só deste projeto); proponha qual.
4. Revise o `git diff` do que mudou e proponha o commit `chore(harness): atualiza para <commit>`, com o `.harness/manifest.json`. Como mexe em mais do que o quadro, siga a regra de branches do `.harness/workflow/branches.md`. **Modo silencioso:** o commit vai para o git da `.harness/` (`git -C .harness add -A` e `git -C .harness commit`), sem branch nem PR; o git do projeto não muda.
   - **Migração para a `.harness/`:** se o comando moveu arquivos (`mover`), o quadro, os planos, o `harness.yml` e o `AGENTS.md` (que virou `.harness/project.md`) mudaram de lugar: o commit leva tudo (`git add -A` nesses caminhos). Fatia aberta tem o plano em `docs/plans/` na branch dela: depois de trazer a integração para a branch, mova a pasta com `git mv docs/plans/<id>-<slug> .harness/plans/`.
5. Passe ao dono o *O que fazer agora* que o comando imprime: abrir uma sessão nova quando os agentes, os comandos ou o guia mudaram (só são lidos no começo da sessão) e conferir as chaves novas do `.harness/harness.yml`. Termine com o próximo passo (`/next`).

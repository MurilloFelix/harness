---
description: Traz a versão nova do Harness para este projeto, sem tocar no que é do projeto.
---

Atualize o Harness deste projeto.

1. Rode `harness update --dry-run` e mostre ao dono, em poucas linhas, o que muda: arquivos do core atualizados, removidos e mantidos por terem sido alterados aqui; chaves novas no `harness.yml`.
   - Sem a CLI (`harness` não encontrado), explique que a atualização precisa dela. Ela é instalada uma vez, na pasta `cli/` do repositório do Harness, com `npm link`. Pare aqui.
   - Se ele parar por mudança sem commit, mostre os arquivos e pergunte se o dono quer commitar antes.
2. Com o sim do dono, rode `harness update`.
3. Arquivo do core **mantido** por ter sido alterado aqui: mostre o `git diff` dele. A mudança tem de ir para o Harness (para todos os projetos) ou para o `AGENTS.md` (se for só deste projeto); proponha qual.
4. Revise o `git diff` do que mudou e proponha o commit `chore(harness): atualiza para <commit>`, com o `.harness/manifest.json`. Como mexe em mais do que o quadro, siga a regra de branches do `docs/workflow/branches.md`.
5. Termine com o próximo passo (`/next`).

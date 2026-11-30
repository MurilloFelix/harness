---
description: Mostra o quadro, com as colunas calculadas, sem mudar nada.
---

Mostre o quadro deste projeto. **Não altere nada**: nem arquivos, nem branches, nem commits.

1. Rode `harness status`. Se o comando não existir, calcule a coluna de cada card como manda a seção *Colunas* do `.harness/board/README.md`: integração para os cards sem branch; worktree ou branch da fatia para os outros. Pode rodar `git fetch` e usar o `gh` para saber o estado dos PRs.
2. Mostre, nesta ordem:
   1. **Com você**: cada card com o motivo (plano, decisão, emenda, teste, merge, release), o arquivo e, em uma frase, o que o dono faz. Lembre que ele pode responder aqui no chat.
   2. **Com o agente**, **Bloqueado** (com o card que bloqueia) e **Start** (na ordem em que sai).
   3. Uma linha com as trilhas e os planos abertos contra os limites, e a contagem de **Backlog**, **Ideias** e **Feito**.
   4. Os avisos, se houver.
3. Se o dono quiser ver no navegador, ofereça o `harness web`: a mesma página, com o plano, as críticas e as verificações de cada card.
4. Termine com o próximo passo, como o `/next` diria.

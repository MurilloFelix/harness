---
description: Adapta o Harness recém-instalado a este projeto. Preenche o AGENTS.md, o harness.yml e a arquitetura a partir do código e pergunta o que não der para deduzir.
---

O Harness acabou de ser instalado neste projeto. Adapte-o.

1. Leia `docs/workflow.md`, `docs/board/README.md` e os arquivos com marcadores `<...>` do modelo: `AGENTS.md`, `harness.yml`, `docs/architecture.md` e `docs/adr/README.md`.
2. Explore o código e proponha o preenchimento:
   - **No `AGENTS.md`:** *O que é*, *Mapa do repo*, **Verificação** e **Formatação** (os mesmos comandos do CI, se houver), **Ambiente manual**, **Regras** que o código já segue, **Critérios obrigatórios** e **Arquivos comuns entre trilhas**.
   - **No `harness.yml`:** branches, limites e dono. Os padrões servem para quase todo projeto: mude só o que o projeto pede.
   - **No `docs/architecture.md`:** as peças, os fluxos principais e as fronteiras.
3. **Não invente comandos:** rode cada um antes de escrever. O que não der para deduzir vira pergunta, todas juntas numa mensagem só, cada uma com a opção que você recomenda em primeiro.
4. Se o projeto já tinha um `AGENTS.md` ou `CLAUDE.md`, mescle sem perder nada. Se ele tem um roadmap, proponha os épicos e os cards a partir dele; o que já foi feito fica como histórico, sem virar card.
5. Mostre o que vai escrever e, com o sim do dono, escreva e commite como `chore(harness): adota o Harness`.
6. Termine com o próximo passo: em geral, descrever o primeiro trabalho para virar épicos e cards.

---
description: Adapta o Harness recém-instalado a este projeto. Preenche o project.md, o harness.yml e a arquitetura a partir do código e pergunta o que não der para deduzir.
---

O Harness acabou de ser instalado neste projeto. Adapte-o.

1. Leia `.harness/workflow.md`, `.harness/board/README.md` e os arquivos com marcadores `<...>` do modelo: `.harness/project.md`, `.harness/harness.yml`, `.harness/architecture.md` e `.harness/adr/README.md`.
2. Explore o código e proponha o preenchimento:
   - **No `.harness/project.md`:** *O que é*, *Mapa do repo*, **Verificação** e **Formatação** (os mesmos comandos do CI, se houver), **Ambiente da IA** (o que a IA consegue usar e provar sozinha: subir o app, tirar print), **Ambiente manual**, **Regras** que o código já segue, **Critérios obrigatórios** e **Arquivos comuns entre trilhas**.
   - **No `.harness/harness.yml`:** branches, limites e dono. Os padrões servem para quase todo projeto: mude só o que o projeto pede.
   - **No `.harness/architecture.md`:** as peças, os fluxos principais e as fronteiras.
3. **Não invente comandos:** rode cada um antes de escrever. O que não der para deduzir vira pergunta, todas juntas numa mensagem só, cada uma com a opção que você recomenda em primeiro.
4. **Modo silencioso ou workspace** (`harness config` mostra `Modo: silencioso` ou `Modo: workspace`): o repositório é do time. No workspace, são vários: explore cada um do `repos`, e a **Verificação** e a **Formatação** do `.harness/project.md` ganham uma subseção por repositório (`### <repo>`). Siga o `.harness/workflow/silent.md`: acrescente ao `.harness/project.md` a seção **Padrões do time** (branches, commits, PR e a branch base, que vai também no `integration_branch`), a partir do histórico do git e do que o time já tem, e confirme com o dono. O commit da adoção vai para o git da `.harness/`, nunca para o do projeto.
5. Se o projeto já tinha um `AGENTS.md` ou um `CLAUDE.md` com conteúdo próprio, traga para o `.harness/project.md` o que for regra, comando ou ambiente do projeto, sem perder nada. No modo silencioso (`harness config` mostra o modo), não mexa nesses dois: eles são do time. Se ele tem um roadmap, proponha os épicos e os cards a partir dele; o que já foi feito fica como histórico, sem virar card.
6. Mostre o que vai escrever e, com o sim do dono, escreva e commite como `chore(harness): adota o Harness`.
7. Termine com o próximo passo: em geral, descrever o primeiro trabalho para virar épicos e cards.

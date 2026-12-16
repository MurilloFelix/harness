---
description: Diz onde o projeto está e o que fazer agora. Use quando não souber por onde seguir, ao voltar depois de um tempo ou no primeiro contato com o Harness.
---

O dono quer saber **o que fazer agora**. Ele pode estar voltando depois de semanas ou nunca ter usado o Harness: não conte com nada que ele precise lembrar.

1. Rode `harness next`. Ele já faz o diagnóstico abaixo; use a saída dele.
2. Sem a CLI (`harness` não encontrado), faça o diagnóstico na ordem. Os itens 1 a 3 param no primeiro que valer; do 4 em diante, junte tudo o que valer:
   1. **Não é um repositório git:** proponha criar um (`git init`) e depois instalar o Harness.
   2. **O Harness não está instalado** (sem `.harness/workflow.md`): proponha instalar: "instala o Harness aqui" (a skill `/install-harness`).
   3. **Adoção pendente:** o `.harness/project.md`, o `.harness/harness.yml` ou o `.harness/architecture.md` ainda têm marcadores `<...>` do modelo. Proponha o `/adopt`.
   4. **Épico a caminho:** épico com `status: rascunho` (proponha o `/epic <slug>`, para refinar) ou `refinado` (proponha o `/breakdown <slug>`, para virar cards). Épico `quebrado` com dois ou mais cards de fatia e nenhum começado (sem branch, nenhum feito): dê as duas opções, sem escolher pelo dono: liberar os cards um a um ("libera o #N", o fluxo de sempre, com cada plano escrito quando chega a vez dele) ou o `/plan-epic <slug>` (planeja todos agora, ele aprova em lote, e depois o ciclo só implementa).
   5. **Quadro vazio** (`.harness/board/cards/` sem cards): proponha o `/epic`. O dono conta o que quer construir, e você transforma isso num épico e depois em cards.
   6. **Algo com o dono:** calcule as colunas pela seção *Colunas* do `.harness/board/README.md` e liste o que está *Com você*.
   7. **Algo com o agente, ou card em Start com trilha livre:** proponha o `/cycle`.
   8. **Só Ideias e Backlog:** diga quais existem e que basta ele dizer "libera o #N".
3. Responda curto:
   - **Onde está:** uma ou duas frases.
   - **Agora:** o que fazer, em ordem. Para cada item do dono, o que ele faz em palavras simples e que pode responder aqui mesmo ("aprovo o plano do 31"). Para cada item do agente, ofereça fazer.
   - **Também:** avisos que não bloqueiam (core desatualizado, configuração antiga), se houver.
4. Se o próximo passo é seu, pergunte se pode seguir e, com o sim, siga.

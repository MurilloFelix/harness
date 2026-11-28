---
description: Diz onde o projeto está e o que fazer agora. Use quando não souber por onde seguir, ao voltar depois de um tempo ou no primeiro contato com o Harness.
---

O dono quer saber **o que fazer agora**. Ele pode estar voltando depois de semanas ou nunca ter usado o Harness: não conte com nada que ele precise lembrar.

1. Rode `harness next`. Ele já faz o diagnóstico abaixo; use a saída dele.
2. Sem a CLI (`harness` não encontrado), faça o diagnóstico na ordem e pare no primeiro que valer:
   1. **Não é um repositório git:** proponha criar um (`git init`) e depois instalar o Harness.
   2. **O Harness não está instalado** (sem `docs/workflow.md`): proponha instalar. Com o repositório do Harness nesta máquina: `harness install`.
   3. **Adoção pendente:** o `AGENTS.md`, o `harness.yml` ou o `docs/architecture.md` ainda têm marcadores `<...>` do modelo. Proponha o `/adopt`.
   4. **Quadro vazio** (`docs/board/cards/` sem cards): proponha descrever o que ele quer construir. Você ajuda a escrever os épicos e os cards.
   5. **Algo com o dono:** calcule as colunas pela seção *Colunas* do `docs/board/README.md` e liste o que está *Com você*.
   6. **Algo com o agente, ou card em Start com trilha livre:** proponha o `/cycle`.
   7. **Só Ideias e Backlog:** diga quais existem e que basta ele dizer "libera o #N".
3. Responda curto:
   - **Onde está:** uma ou duas frases.
   - **Agora:** o que fazer, em ordem. Para cada item do dono, o que ele faz em palavras simples e que pode responder aqui mesmo ("aprovo o plano do 31"). Para cada item do agente, ofereça fazer.
   - **Também:** avisos que não bloqueiam (core desatualizado, configuração antiga), se houver.
4. Se o próximo passo é seu, pergunte se pode seguir e, com o sim, siga.

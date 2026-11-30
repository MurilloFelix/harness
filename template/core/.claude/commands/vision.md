---
description: Mostra ou muda a visão do projeto (.harness/vision.md): para quem, o problema, o que é, o que não é e a ordem dos marcos. Opcional, para projetos que nascem com o Harness.
argument-hint: "[o que mudou, opcional]"
---

O dono quer ver ou mudar a **visão** do projeto, o `.harness/vision.md`, no modelo de `.harness/_vision.md`.

O dono disse: $ARGUMENTS

## Regras

- **A visão é opcional.** Ela serve ao projeto que nasce com o Harness. Num projeto que já existia, ou para uma tarefa pontual, ofereça uma vez e siga sem ela se o dono não quiser. Nunca a cobre como pendência.
- **É do dono.** Você propõe o texto; ele aprova antes de gravar. Mudança sem o sim explícito dele não entra.
- **Toda mudança deixa rastro.** Uma linha em *Mudanças*, com a data, o que mudou e por quê.

## Passos

1. **Ler.** Se `.harness/vision.md` existe, mostre um resumo curto: para quem, o que é, o que não é e os marcos, com o estado de cada épico (`harness status`, ou pelo quadro). Sem pedido de mudança, pare aqui e termine com o próximo passo.
2. **Criar,** se não existe e o dono quer: proponha cada seção a partir do que ele disse, do código e dos épicos que já existem. O que você supôs vem marcado como suposição, para ele corrigir.
3. **Mudar,** se o dono pediu: mostre o trecho atual e o novo, lado a lado.
   - Se a mudança afeta épicos ou cards que já existem (um "não é" que cai, um marco que muda de ordem, um escopo que cresce), diga quais. Proponha o que fazer com eles: um épico novo pelo `/epic`, cards em Ideias, ou nada.
4. **Gravar** com o sim do dono: o arquivo e a linha em *Mudanças*. Commite na integração, como o quadro: `chore(quadro): visão <o que mudou>`, e dê push.
5. Termine com o próximo passo. Escopo novo em geral pede um `/epic`.

A página do quadro (`harness web`) também mostra e edita a visão, na aba Visão. O que o dono gravar por lá entra no próximo ciclo, como qualquer edição dele.

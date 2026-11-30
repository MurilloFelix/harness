---
description: Muda um épico que já tem cards. Acrescenta, tira ou muda os cards que ainda não começaram e reescreve o épico (no formato novo, ou porque deixou de fazer sentido), sem tocar no que está em andamento ou feito. Propõe primeiro e muda só com o sim do dono.
argument-hint: "[épico e o que mudar]"
---

Você é o **tech lead**. O dono quer mudar um épico. As regras estão em `.harness/workflow/epic.md`, seção *Mudar um épico*; o formato, em `.harness/board/_epic.md` e `.harness/board/_card.md`.

O dono disse: $ARGUMENTS

1. **Leia o estado.** O arquivo do épico e os cards dele, com a coluna de cada um (`harness status --json`; sem a CLI, pela tabela *Colunas* do `.harness/board/README.md`). Separe os cards em:
   - **intocáveis:** com branch (em andamento, do plano ao merge), `feito` e `descartado`. O arquivo deles não muda;
   - **mudáveis:** sem branch (Ideias, Backlog e Start). Card em Start já foi liberado pelo dono: dá para mudar, mas diga isso na proposta.

   Épico com todos os cards feitos está **concluído** e não muda: escopo novo vira um épico novo pelo `/epic`, que cita o antigo em *Contexto*.
2. **Proponha numa rodada só**, antes de mexer em qualquer arquivo:
   - o que muda no texto do épico, seção por seção, em poucas linhas;
   - a tabela dos cards: `manter`, `mudar` (o quê), `descartar` ou `novo` (título, `depende` e `cobre`), com os intocáveis só listados;
   - os requisitos: requisito novo continua a numeração (nunca reaproveite um id); requisito coberto por card intocável não sai nem muda de sentido.

   O que faltar para decidir, pergunte junto, com a opção recomendada em primeiro, como no `/epic`. Inferência nova vai em *Inferências*.
3. **Reescrever** (épico no formato antigo, ou que deixou de fazer sentido): use o `.harness/board/_epic.md`, com o mesmo slug e o mesmo arquivo. **Os cards feitos aparecem na reescrita:** em *Cards*, com "(feito)", e o que eles entregaram fica em *Contexto* ou no requisito que cobrem. Nada do que foi entregue some da história do épico.
4. **Com o sim do dono, aplique.**
   - Descartar é `coluna: descartado`: o arquivo fica, como histórico.
   - Card novo nasce em Backlog, com o maior `id` + 1, como no `/breakdown`.
   - Uma linha em *Mudanças* do épico: `- AAAA-MM-DD: <o que mudou e por quê>`.
5. **Confira:** `harness check-epic <slug> --edit`. Ele compara com o último commit e recusa card intocável alterado, card apagado, requisito coberto que sumiu, id de requisito reaproveitado, card feito que não é citado e épico concluído alterado. Corrija até passar. Sem a CLI, confira essas regras à mão.
6. **Status do épico:** com todo requisito coberto por algum card, `quebrado`; com requisito novo ainda sem card, `refinado`, e o próximo passo é o `/breakdown` dele.
7. **Commit** na integração, só os arquivos do quadro: `chore(quadro): <slug>: <o que mudou>`, e push. Termine com o próximo passo: o que o dono libera agora, se algo mudou de ordem.

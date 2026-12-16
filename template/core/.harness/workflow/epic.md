# Do pedido aos cards

<!-- Arquivo do Harness (genérico). Não edite aqui: mude no Harness e atualize com `harness update`. O que é do projeto fica no project.md. -->

Parte do [fluxo de trabalho](../workflow.md): do que o dono pede até os cards no Backlog. É o que o `/vision`, o `/epic` e o `/breakdown` seguem.

Trabalho de mais de um card começa num **épico**, que é a spec: o dono conta o que quer, e o tech lead transforma isso em objetivo, escopo, requisitos com id, riscos e inferências, antes de qualquer card.

```
pedido ──► /epic: triagem ──► (mais de um marco? propõe a divisão, o dono aprova) ──► rascunho ──► investigação ──► perguntas (até 2 rodadas) ──► dono aprova: refinado ──► /breakdown: cards no Backlog (quebrado)
```

0. **Visão, se fizer sentido** ([`_vision.md`](../_vision.md), comando `/vision`). No projeto que nasce com o Harness, a `.harness/vision.md` diz para quem é, o problema, o que é, o que **não é** e a ordem dos marcos. Ela é opcional: num projeto que já existia, ou numa tarefa pontual, não precisa. Quando existe, o `/epic` confere os pedidos contra ela, e o que bate num *Não é* vira pergunta. O dono vê e muda a visão pelo chat (`/vision`) ou pela aba Visão da página do quadro, e cada mudança deixa uma linha em *Mudanças*.
1. **`/epic`** ([`.claude/commands/epic.md`](../../.claude/commands/epic.md)). Primeiro a **triagem**: um épico é um marco, com um uso próprio e um *pronto quando* que vale sozinho. Se o pedido tem mais de um marco, mesmo que o dono não tenha pedido para dividir, o tech lead propõe a divisão, dizendo qual seguir primeiro, o que vira card em Ideias e o que vira spike, e só divide com o sim do dono. Só o primeiro épico é refinado; os outros ficam em rascunho até a vez deles. No refinamento, o tech lead investiga o código, os ADRs e os cards antes de perguntar, junta todas as dúvidas numa rodada, com a opção recomendada em primeiro, e registra como inferência tudo o que o dono não disse. O que fica sem resposta depois de 2 rodadas vai para *Em aberto*. Com o sim do dono, o épico fica `refinado`.
2. **`/breakdown`** ([`.claude/commands/breakdown.md`](../../.claude/commands/breakdown.md)). O tech lead propõe a tabela de cards: verticais, com `depende` só onde bloqueia de verdade e o `cobre` de cada um. Todo requisito tem de estar coberto. Com o sim do dono, cria os cards em Backlog, e o épico fica `quebrado`.
3. **Liberar.** Daqui em diante é o quadro: o dono diz "libera o #N", e cada card segue o fluxo de uma fatia. Ou, se o dono quiser planejar tudo de uma vez e depois só acompanhar a implementação, o `/plan-epic <slug>` (ver *Planejar o épico de uma vez* no [`slice.md`](slice.md)). O plano do card entrega os requisitos do `cobre`, e o crítico confere.

Trabalho de um card só não precisa de épico: o card nasce direto, com o *O que entrega* e o *Fora*.

## Mudar um épico

Épico envelhece: o escopo muda, um card deixa de fazer sentido, ou o épico é de antes do formato com requisitos. O `/edit-epic` ([`.claude/commands/edit-epic.md`](../../.claude/commands/edit-epic.md)) muda o épico sem perder o que já foi feito:

- **O que já começou não muda.** Card com branch (do plano ao merge), `feito` ou `descartado` fica como está. Muda só o que não começou (Ideias, Backlog e Start; o de Start, avisando o dono, que já o liberou).
- **Tirar um card é descartar** (`coluna: descartado`). O arquivo fica, como histórico, e card novo nasce em Backlog.
- **O que foi entregue fica na história do épico.** Na reescrita (formato antigo, ou um épico que deixou de fazer sentido), os cards feitos aparecem em *Cards* com "(feito)". Requisito coberto por um card que já começou não sai nem muda de sentido, e requisito novo continua a numeração.
- **Épico concluído não muda.** Com todos os cards feitos, escopo novo vira um épico novo, que cita o antigo.
- **Proposta antes, mudança depois.** O tech lead propõe numa rodada só o texto e a tabela dos cards, e muda com o sim do dono. Cada mudança deixa uma linha em *Mudanças*, e o `harness check-epic <slug> --edit` confere as regras contra o último commit.

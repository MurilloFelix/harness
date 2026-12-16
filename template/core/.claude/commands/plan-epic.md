---
description: Planeja de uma vez todos os cards de um épico, para o dono aprovar em lote e depois o ciclo só implementar. Opcional: liberar um card por vez continua sendo o fluxo de sempre.
argument-hint: "<slug do épico>"
---

Planeje todos os cards do épico agora. O dono reservou um tempo para acompanhar: ele quer aprovar os planos em lote e depois deixar o `/cycle` só implementando, verificando e chamando para testar.

O dono disse: $ARGUMENTS

Leia antes o [`.harness/workflow/cycle.md`](../../.harness/workflow/cycle.md) (passos 4.8 e 5, *O autor do plano*, *Chamar um subagente* e *Anotar o consumo*) e, do [`.harness/workflow/slice.md`](../../.harness/workflow/slice.md), *Planejar o épico de uma vez*. Este comando faz o passo 5 do ciclo para todos os cards do épico, com as diferenças abaixo; o resto (commits, push, consumo, limite de rodadas de crítica) é igual.

## Passos

1. **O que entra.** Do épico (`status: quebrado`), os cards de `tipo: fatia` sem branch e fora de Feito e Descartado. Correções e releases ficam no fluxo de sempre. Mostre ao dono, sem mudar nada:

   | Ordem | # | Título | Depende de | Planejado contra |
   |---|---|---|---|---|
   | 1 | 21 | ... | - | o código atual |
   | 2 | 22 | ... | 21 | o plano do #21 |

   A ordem é a das dependências: primeiro os que não dependem de ninguém do épico, depois os que dependem só deles, e assim por diante. Diga quantos planos são, que cada um passa pelo crítico como sempre, e que card cuja dependência ainda não foi mergeada é planejado contra o **plano aprovado** dela, e revalidado antes de implementar. Pare e espere o sim.
2. **Liberar.** Com o sim, `coluna: start` nos cards da tabela, na integração (é o dono liberando, nas palavras dele), commit `chore(quadro): <slug> liberado para planejar o épico` e push.
3. **Planejar, uma camada por vez.** Para cada card da camada: branch e worktree a partir da integração atualizada, e o `plan-author` escreve o plano. Use **um `plan-author` por camada**: ele escreve os planos da camada um depois do outro (SendMessage com o id dele) e reaproveita a leitura do épico e do código. A camada seguinte começa com um `plan-author` novo, que recebe o caminho dos planos das dependências, não a conversa da camada anterior. Dentro da camada, quando o resultado dele passar de **250 mil tokens**, o próximo plano começa com um autor novo; a revisão de um plano continua com o autor que o escreveu. O contexto de um autor só cresce, e cada chamada relê tudo: no primeiro épico planejado assim, um autor só para os quatro planos foi de 161 mil para 353 mil tokens, o dobro de um autor novo. Card com dependência ainda não mergeada: passe também o caminho do `plan.md` de cada dependência, no worktree dela. A próxima camada começa quando os planos de que ela depende passaram pelo crítico (`APROVADO` ou `APROVADO COM RESSALVAS`): o contrato precisa estar firme antes de alguém construir em cima dele.
4. **Criticar.** Cada plano passa pelo `plan-critic` como no passo 4.8 do ciclo, com a lista de todos os cards com branch e, para o card com dependência aberta, o caminho do plano de cada dependência. Críticas de cards da mesma camada rodam em paralelo. As revisões vão para o `plan-author` que escreveu o plano. Anote cada chamada de um autor reaproveitado com `--agent <id>` (*Anotar o consumo*, no `workflow/cycle.md`): o resultado de uma continuação traz o contexto inteiro dele, e o `harness usage` conta só o que cresceu.
5. **Limite de planos abertos.** Durante este comando, os cards deste épico não esperam vaga de plano aberto: o limite existe para não acumular plano sem o dono olhar, e aqui ele olha tudo hoje. Os outros cards do Start continuam esperando vaga.
6. **Travou?** Pergunta que só o dono responde vai para o `pendencias.md` do card, como no ciclo, e você segue com os outros cards da camada. Os cards que dependem do travado esperam.
7. **Entregar para aprovação.** Quando todos passaram pelo crítico (ou travaram), uma tabela só: card, o veredito do crítico, quantas *Decisões para o dono* e *Inferências* ele tem, e a mais importante em uma frase. O dono aprova card por card ou em lote ("aprovo os planos do 21 ao 25"): registre só o que ele disse, com `harness approve <card>` para cada um.

## Depois

Os planos aprovados sem dependência aberta vão para a trilha pelo `/cycle`, como sempre. Os que dependem de um card ainda não mergeado ficam em **Bloqueado** ("plano aprovado; espera #21") e vão para a trilha quando a dependência é mergeada, depois da revalidação (passo 4.6 do ciclo).

---
description: Transforma um pedido do dono num épico refinado (a spec). Investiga o projeto, resolve as dúvidas numa rodada de perguntas e lista o que foi inferido. Depois, o /breakdown quebra em cards.
argument-hint: "[o que você quer construir, ou o slug de um épico em rascunho]"
---

O dono quer construir algo. Transforme o pedido num **épico refinado**, a spec do trabalho, no formato de `docs/board/_epic.md`. As regras do épico e do `status` estão em `docs/board/README.md`, seção *Épico*.

O dono disse: $ARGUMENTS

## Regras

- **Não crie requisito.** Tudo o que não veio do dono nem de uma resposta dele é inferência e vai em *Inferências*, com a base. É assim que ele vê o que você supôs.
- **Investigue antes de perguntar.** Não pergunte o que o código, os ADRs ou os cards já respondem.
- **Uma rodada é uma mensagem só**, com todas as perguntas abertas, cada uma com as opções e a recomendada em primeiro. No Claude Code, use a ferramenta de pergunta. No máximo **2 rodadas**: o que continuar sem resposta vai para *Em aberto*.
- **Nada genérico.** Cada seção traz informação concreta do projeto (caminhos, comandos, nomes), vinda do dono, da investigação ou registrada como inferência.
- **Todo requisito é observável:** dá para dizer, olhando o produto, se ele foi cumprido.

## Passos

1. **Rascunho.** Pedido novo: crie `docs/board/epics/<slug>.md` com `status: rascunho`, preenchendo só o que o dono disse. Épico citado: leia o que já existe.
2. **Investigar.** Leia o que o pedido envolve: o `AGENTS.md`, o `docs/architecture.md`, o índice de ADRs e os ADRs do assunto, os cards e épicos parecidos, e o código das partes afetadas, por busca e por trecho. Anote o que achou: vai para *Contexto*.
3. **Analisar.** Para cada seção do modelo, veja se o pedido e a investigação bastam. Para cada dúvida, decida:

   | Situação | Vira |
   |---|---|
   | Afeta escopo, arquitetura, requisito, custo ou risco | Pergunta |
   | Há uma leitura claramente dominante, de baixo impacto | Inferência |
   | Trechos do pedido se contradizem | Pergunta, sempre |
   | O pedido contradiz um ADR aceito | Pergunta, sempre, citando o ADR |

4. **Perguntar.** Com perguntas, mande a rodada, junto com a lista das inferências (`INF1`, `INF2`...), para o dono corrigir o que quiser. Pare e espere. Com as respostas: registre cada uma em *Decisões do dono*, com a data; uma inferência corrigida vira decisão. Dúvida nova depois da 1ª rodada vai para a 2ª; depois da 2ª, vai para *Em aberto*.
5. **Escrever.** Preencha todas as seções do modelo, sem marcadores `<...>`. Requisitos com id, `R1`, `R2`... Confira com `harness check-epic <slug>`, ou sem a CLI pelo modelo, e corrija.
6. **Aprovar.** Mostre ao dono o objetivo, os requisitos, o pronto quando e as inferências, num resumo curto. Com o sim explícito dele ("aprovo a spec"), mude para `status: refinado`.
7. **Commitar** na integração, como o quadro: `chore(quadro): épico <slug> refinado`, e push.
8. Termine com o próximo passo: o `/breakdown <slug>`, para quebrar em cards.

---
description: Transforma um pedido do dono num épico refinado (a spec), ou, se ele tiver mais de um marco, propõe a divisão em épicos. Investiga o projeto, resolve as dúvidas numa rodada de perguntas e lista o que foi inferido. Depois, o /breakdown quebra em cards.
argument-hint: "[o que você quer construir (uma ideia ou o projeto inteiro), ou o slug de um épico em rascunho]"
---

O dono quer construir algo. Transforme o pedido num **épico refinado**, a spec do trabalho, no formato de `.harness/board/_epic.md`. As regras do épico e do `status` estão em `.harness/board/README.md`, seção *Épico*.

O dono disse: $ARGUMENTS

## Regras

- **Não crie requisito.** Tudo o que não veio do dono nem de uma resposta dele é inferência e vai em *Inferências*, com a base. É assim que ele vê o que você supôs.
- **Investigue antes de perguntar.** Não pergunte o que o código, os ADRs ou os cards já respondem.
- **Uma rodada é uma mensagem só**, com todas as perguntas abertas, cada uma com as opções e a recomendada em primeiro. No Claude Code, use a ferramenta de pergunta. No máximo **2 rodadas**: o que continuar sem resposta vai para *Em aberto*.
- **Nada genérico.** Cada seção traz informação concreta do projeto (caminhos, comandos, nomes), vinda do dono, da investigação ou registrada como inferência.
- **Todo requisito é observável:** dá para dizer, olhando o produto, se ele foi cumprido.
- **Um épico é um marco**, não o projeto inteiro: tem um uso próprio e um *pronto quando* que vale sozinho. Se o pedido tem mais de um marco, você **propõe** a divisão, mesmo que o dono não tenha pedido, e só divide com o sim dele. Se ele quer um épico só, fica um só.

## Passos

1. **Triagem.** Antes de escrever qualquer coisa, leia o pedido inteiro, a `.harness/vision.md` (se existir) e os épicos que já existem, e decida:
   - **Um marco só** (ou épico citado): siga para o passo 2 com ele.
   - **Mais de um marco** (dá para usar uma parte sem a outra, cada uma com o seu *pronto quando*): pare e proponha a divisão numa tabela, sem criar nada:

     | Ordem | Épico | Pronto quando | O que entra |
     |---|---|---|---|
     | 1 | ... | ... | ... |

     Abaixo dela, coloque três coisas: qual seguir primeiro e por quê; o que não é marco e vira card em Ideias (ideia pequena ou ainda vaga); e a dúvida técnica que só se responde rodando, que vira spike. Espere o dono aprovar ou pedir mudança. Com o sim, crie cada épico como `rascunho`, só com o que o dono disse sobre ele, crie os cards de Ideias e refine só o primeiro (ou o que ele escolher). Os outros ficam em rascunho até a vez deles: o `/next` os mostra.
   - **Conflito com a visão:** se a `.harness/vision.md` existe e o pedido bate num *Não é* dela, isso é pergunta, citando o trecho.
   - **Projeto que nasce com o Harness, sem visão** (quadro vazio e nenhum épico): ofereça criar a `.harness/vision.md` junto, pelo `/vision`, porque ela dá um norte para os épicos. É só uma oferta: se o dono não quiser, siga sem ela e não volte a pedir.
2. **Rascunho.** Pedido novo: crie `.harness/board/epics/<slug>.md` com `status: rascunho`, preenchendo só o que o dono disse. Épico citado: leia o que já existe.
3. **Investigar.** Leia o que o pedido envolve: o `.harness/project.md`, o `.harness/architecture.md`, o índice de ADRs e os ADRs do assunto, os cards e épicos parecidos, e o código das partes afetadas, por busca e por trecho. Anote o que achou: vai para *Contexto*.
4. **Analisar.** Para cada seção do modelo, veja se o pedido e a investigação bastam. Para cada dúvida, decida:

   | Situação | Vira |
   |---|---|
   | Afeta escopo, arquitetura, requisito, custo ou risco | Pergunta |
   | Há uma leitura claramente dominante, de baixo impacto | Inferência |
   | Trechos do pedido se contradizem | Pergunta, sempre |
   | O pedido contradiz um ADR aceito | Pergunta, sempre, citando o ADR |

5. **Perguntar.** Com perguntas, mande a rodada, junto com a lista das inferências (`INF1`, `INF2`...), para o dono corrigir o que quiser. Pare e espere. Com as respostas: registre cada uma em *Decisões do dono*, com a data; uma inferência corrigida vira decisão. Dúvida nova depois da 1ª rodada vai para a 2ª; depois da 2ª, vai para *Em aberto*.
6. **Escrever.** Preencha todas as seções do modelo, sem marcadores `<...>`. Requisitos com id, `R1`, `R2`... Confira com `harness check-epic <slug>`, ou sem a CLI pelo modelo, e corrija.
7. **Aprovar.** Mostre ao dono o objetivo, os requisitos, o pronto quando e as inferências, num resumo curto. Com o sim explícito dele ("aprovo a spec"), mude para `status: refinado`.
8. **Commitar** na integração, como o quadro: `chore(quadro): épico <slug> refinado`, e push.
9. Termine com o próximo passo: o `/breakdown <slug>`, para quebrar em cards. Se a triagem deixou outros épicos em rascunho, lembre quais são e qual vem depois.

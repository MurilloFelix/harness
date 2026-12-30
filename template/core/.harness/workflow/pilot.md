# Modo piloto

<!-- Arquivo do Harness (genérico). Não edite aqui: mude no Harness e atualize com `harness update`. O que é do projeto fica no project.md. -->

Parte do [fluxo de trabalho](../workflow.md): o que muda quando o `harness.yml` diz `autonomy: piloto` (ou um card diz `autonomia: piloto`). O tech lead lê isto no `/cycle` quando o `harness config` mostra o piloto.

**A ideia:** o épico anda sem o dono. O portão do dono sai de cada card e vai para o release: a integração (`dev`) é do agente, e a estável (`main`) continua só do dono. Errou, reverte na integração; a estável só recebe o que o dono testou.

**Onde o piloto vale:** com a integração separada da estável, e fora do modo silencioso e do workspace (o repositório do time não é do agente). Onde não vale, o card segue o guiado, e o `harness status` avisa.

## O que muda em cada parada

| Parada | No guiado | No piloto |
|---|---|---|
| Liberar | o dono move cada card para Start | o dono libera o **épico** (`harness move --epic <slug> start`, ou o botão na tela do épico): os cards do Backlog vão para o Start, e o `depende` diz a ordem |
| Plano | crítica + aprovação do dono | crítica até não sobrar bloqueante; com a crítica aprovada e sem decisão **irreversível**, o tech lead roda `harness approve <card> --auto` |
| *Decisões para o dono* | aprovadas junto com o plano | o plano segue a opção recomendada; elas vão para a revisão do release |
| Pergunta que trava (`pendencias.md`) | o card espera | só aquele card espera: o tech lead segue com os outros do épico que não dependem dele |
| Teste | A, I e E pelo verificador; M pelo dono, card a card | A, I e E pelo verificador; o M vai para o **teste do release** |
| Merge | o dono | o tech lead, com `harness merge <card>`, na integração |
| Release | o dono | o dono, depois do teste do release |

## O que ainda para no dono

Só o que um revert na integração não desfaz. O `plan-author` marca a decisão com `(irreversível)` em *Decisões para o dono*, e ela para o plano no dono:

- mexer em dado que o usuário já tem: migração, formato de arquivo salvo, apagar algo;
- ação fora do repositório: publicar, chamar serviço pago, mexer em conta;
- contradizer um ADR aceito.

Também param no dono, como no guiado: as rodadas de crítica ou de verificação chegarem ao limite (`critique_rounds`, `verification_rounds`), e o `harness merge` recusar por algo que não é do agente (uma pergunta aberta em *Para o dono*).

## O merge

Com a verificação `APROVADO` e o PR aberto, o card fica **Com o agente**. O tech lead roda `harness merge <card>`, que confere o modo, a base do PR (a integração), o conflito, o CI, as pendências, o card com `coluna: feito` na branch, a verificação e que nenhum código mudou depois do commit verificado; numa correção sem CI, roda a **Verificação** do projeto antes. Recusou: CI vermelho, conflito e verificação velha são do agente, e se resolvem como qualquer caso do ciclo. O `gh pr merge` direto continua barrado pelo `harness guard`. Depois do merge, `harness prune`.

## Rodar sem o dono: `harness run`

Numa sessão só, o contexto do tech lead cresce card após card, e cada turno relê tudo: no Zen, isso foi um terço do consumo. No piloto, o dono roda `harness run` num terminal, em vez de um `/cycle` longo. Ele escolhe o card mais adiantado com o agente (ou puxa o próximo do Start que cabe nos limites) e abre, para ele, uma sessão nova do Claude Code sem interface (`claude -p`), com o `lead_model` do `harness.yml` (padrão: sonnet). A sessão roda o `/cycle` preso àquele card até ele ser mergeado ou parar no dono, e termina; o próximo card começa com o contexto limpo. O comando para quando nada mais anda sem o dono, quando uma sessão termina sem o card andar, ou em `--max` cards (padrão 10). Precisa do Claude Code de linha de comando instalado (2.1.354 ou mais novo, para o Opus 5.6 e o Sonnet 5.6; o comando avisa se for mais velho) e com a conta entrada; `--permission-mode` (padrão `auto`) é o modo de permissão das sessões, e o `harness guard` vale nelas como em qualquer sessão.

## O teste do release

O `harness release-test` junta, dos cards feitos na integração que a estável ainda não tem, os itens M que ficaram abertos na última verificação (agrupados pelo ambiente da checklist) e as *Decisões para o dono* dos planos aprovados pelo piloto. O quadro mostra a contagem na tela inicial (*Teste do release*).

- **Quando abrir o release:** quando um épico chega ao *pronto quando*, ou quando o *Teste do release* junta `release_batch` cards (do `harness.yml`). No piloto, o tech lead cria o card `release` direto no Start, porque abrir o PR não muda a estável: o merge dele continua sendo do dono.
- **Abrir o PR de release** como em [`branches.md`](branches.md), e gravar o teste no card: `harness release-test <card> --write`, commit na integração (`chore(quadro): ...`). A cada ciclo com o PR aberto, rodar de novo: o comando guarda o que o dono já marcou.
- **O dono** marca `[x]` no que passou e no que aceita, no quadro (o card de release mostra cada item como caixa, com os passos e o botão *Falhou…*) ou no arquivo. No que falhar, a linha `Falhou: <o que aconteceu>` fica embaixo do item (o *Falhou…* do quadro escreve), ou ele diz no chat. Quem vai testar usando no dia a dia aceita o release pelo uso (*Aceitar pelo uso* no quadro): os itens abertos ficam marcados, e a linha `> Aceito pelo uso em <data>` no topo do teste diz que eles não foram testados um a um; o que aparecer depois no uso vira card de correção. O `harness release-test --write` guarda as falhas e essa linha. O tech lead transforma cada falha num card `correcao` (no Start, citando o card e o item de origem) e anota embaixo do item o card criado. Com item aberto, o release fica **Com você: testar o release**; com tudo marcado, **Com você: release** (o merge).
- **Correção puxando correção:** se um mesmo card de origem já gerou duas correções, o tech lead avisa o dono no resumo do ciclo, em vez de abrir a terceira.

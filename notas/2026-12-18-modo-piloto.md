# Modo piloto: o épico anda sem o dono, e o dono testa no release

Discussão de 2026-12-18, depois do PR #45. O dono vê gente desenvolvendo mais rápido, com qualidade boa, e sente que atrasa e limita o fluxo sem necessidade nos projetos pessoais. O fluxo de hoje continua bom para o trabalho (RD), mas cada card para no dono quatro vezes: liberar, aprovar o plano, testar e mergear. Com `tracks: 1` e `owner_queue: 3`, o agente fica parado quando o dono não responde. No quadro do Deckify do dia, eram três cards esperando o dono e um com o agente.

## O que o dono decidiu

1. **Dois níveis de autonomia no mesmo fluxo**, e não dois fluxos: `guiado` (o de hoje, para o trabalho) e `piloto` (para os projetos pessoais). Em cada projeto, pelo `harness.yml`, e um card pode trocar.
2. **O piloto é testado primeiro só no Zen-tab-manager.** O Deckify entra depois, quando o piloto estiver provado: como ele tem muito teste de hardware, lá os testes manuais vão se acumular para o dono testar de uma vez. O objetivo é **o projeto evoluir um épico o máximo possível sem o dono**.
3. **A `main` é do dono, a `dev` é do agente.** No piloto, o agente mergeia os PRs das fatias na `dev`; o dono mergeia a `dev` na `main`, no release. O Zen-tab-manager ainda não tem `dev`: ela vai ser criada.

A ideia central: o portão do dono sai de cada card e vai para cada release. A `dev` é o colchão (errou, reverte ali); a `main` é o portão.

## Como cada parada fica

| Parada | Guiado (hoje) | Piloto |
|---|---|---|
| Liberar | o dono move cada card para Start | o dono libera o **épico**: todos os cards dele vão para Start, e o `depende` diz a ordem |
| Plano | crítica + aprovação do dono | crítica só até não haver bloqueante; o plano se aprova sozinho (`harness approve --auto`) |
| *Decisões para o dono* | aprovadas junto com o plano | o agente segue a opção recomendada e a decisão vai para a **revisão do release** |
| Pergunta que trava (`pendencias.md`, *Para o dono*) | o card espera | só aquele card espera; o agente segue com os outros cards do épico que não dependem dele |
| Teste | A, I e E pelo verificador; M pelo dono, card a card | A, I e E pelo verificador, card a card; o M vai para o **teste do release**, em lote |
| Merge | o dono, card a card | o agente (`harness merge`), na `dev`, com as condições abaixo |
| Release (`dev` → `main`) | o dono | o dono, depois do teste do release |

### O que ainda para no dono, no piloto

Só o que não volta atrás com um revert na `dev`:

- mexer em dado que o usuário já tem (migração, formato de arquivo salvo, apagar algo);
- ação fora do repositório: publicar, chamar serviço pago, mexer em conta;
- contradizer um ADR aceito;
- as rodadas de crítica ou de verificação chegarem ao limite (`critique_rounds`, `verification_rounds`), que continuam sendo trava contra loop, e não teto (ver a nota de 2026-12-08).

O autor do plano marca a decisão como **irreversível** quando ela cai nessa lista. O crítico confere a marca: decisão irreversível sem a marca é bloqueante. Só ela vira pergunta em *Para o dono*.

### As condições do merge do agente

O `harness merge <card>` confere tudo, e só então roda o `gh pr merge --squash`:

- o projeto (ou o card) está no piloto;
- a base do PR é a branch de integração; nunca a estável;
- a última `verification-rN.md` está `APROVADO`;
- os checks do PR estão verdes (sem CI no projeto, vale a regressão do `harness regression`, que o verificador já roda);
- nenhum item aberto em *Para o dono* no `pendencias.md`;
- o PR não tem conflito com a integração.

O `harness guard` continua recusando o `gh pr merge` direto. A exceção é o `harness merge`, e ela só existe no piloto. Rebase e push forçado continuam proibidos em qualquer modo.

### O teste do release

O card `release` já existe: o dono o põe em Start, o tech lead abre o PR da integração para a estável e lista os cards feitos. No piloto, ele também junta:

- **a checklist M** de todos os cards mergeados desde o último release, tirada da última verificação de cada um, agrupada por ambiente (no Deckify, tudo que precisa do mesmo hardware fica junto, para o dono montar o ambiente uma vez só);
- **as decisões que o agente tomou** (as *Decisões para o dono* dos planos aprovados sozinhos), para o dono revisar.

A checklist fica no próprio card de release, em `.harness/board/cards/`, que já pode ser commitado direto na `dev`. Item M que falha, ou decisão que o dono não quer, vira um card de correção (`tipo: correcao`) já em Start, citando o card de origem. O release só sai quando a checklist está toda marcada; o dono pode tirar um card do release revertendo-o na `dev`.

O tech lead cria o card de release em Ideias quando o épico chega ao *pronto quando*, ou quando se acumulam `release_batch` cards mergeados (chave nova, padrão 5). Assim o teste não cresce sem fim.

### O quadro no piloto

- Um card com a verificação `APROVADO` fica **Com o agente: merge**, e não **Com você: teste**.
- Depois do merge, o card é Feito, e os M dele aparecem numa caixa **Teste acumulado** na tela inicial, com a contagem por ambiente.
- A tela inicial mostra o que espera o dono em três linhas: o épico a liberar, as perguntas irreversíveis e o teste do release.

## O que não muda

- O crítico e o verificador continuam em contexto limpo; quem implementa nunca verifica.
- Toda mudança de comportamento vem com teste.
- "Não consegui checar" nunca vira "passou".
- A `main` só recebe a `dev` pelo dono.
- O modo guiado continua igual a hoje, e é o padrão de um projeto novo.

## Riscos

- **A `dev` quebrar entre releases.** Com o merge automático, um erro chega na `dev` sem o dono ver. O CI no PR e a regressão do verificador seguram o grosso; o teste do release pega o resto. O Zen-tab-manager precisa de CI antes de entrar no piloto, ou o merge depende só da regressão local.
- **O teste do release ficar grande demais.** Por isso o `release_batch` e o agrupamento por ambiente.
- **Card de correção puxando correção.** Um card de correção que nasce do teste do release também passa pelo piloto, mas o tech lead avisa quando um mesmo card de origem já gerou duas correções.
- **Mais trilhas, mais conflito.** Com o merge saindo rápido, a trilha libera rápido, e dá para subir o `tracks`. Só depois de medir umas fatias no piloto, e só com ambiente isolado por worktree (a nota de 2026-12-08 explica).

## Ordem de implementação

1. **A chave `autonomy`** (`guided` | `pilot`) no `harness.yml`, o campo `autonomia` no card e o `harness config` mostrando os dois. A coluna calculada no piloto: verificação `APROVADO` vira **Com o agente: merge**.
2. **`harness merge <card>`** com as condições acima, e a exceção no `harness guard`.
3. **`harness approve <card> --auto`**: só no piloto, só com a última crítica sem bloqueante e sem decisão irreversível; grava "Aprovado pelo piloto (data)" com o hash, como a aprovação de hoje.
4. **O teste do release**: o comando que junta a checklist M e as decisões dos cards mergeados desde o último release no card de release, e a caixa **Teste acumulado** no quadro. Item que falha vira card de correção em Start.
5. **Liberar o épico**: `harness move --epic <slug> start`, e o botão no quadro.
6. **O texto do fluxo**: o piloto no `cycle.md`, no `owner.md`, no `slice.md` e no `branches.md`; a marca de decisão irreversível no `plan-author`, no `_template.md` e no `plan-critic`.
7. **O Zen-tab-manager**: criar a `dev` (e o CI, se não houver), pôr o projeto no piloto e medir as primeiras fatias: quantas vezes o épico parou no dono, quantos M foram para o release e quanto tempo o dono levou testando. O Deckify entra só depois disso.

Depois disso vêm as ferramentas determinísticas da mesma discussão, que baixam o custo de tokens em qualquer modo: `harness verify-a` (rodar os critérios A sem o verificador), `harness context` (o pacote de leitura de cada subagente), `harness tick` (a próxima ação do ciclo em JSON), `harness risk`, `harness evidence` e `harness pr`.

## Andamento

- **1 e 2, a chave e o merge:** o `autonomy` (`guiado` | `piloto`) no `harness.yml` e o `autonomia` no card. O piloto pedido onde não vale (integração igual à estável, modo silencioso, workspace) cai no guiado, com aviso no quadro. No piloto, a verificação `APROVADO` com PR aberto fica **Com o agente**: mergear, esperar o CI ou corrigir o CI vermelho. O `harness merge <card>` confere cada condição com o PR consultado na hora e mergeia por squash; além das condições da nota, confere que o card tem `coluna: feito` na branch e que nenhum código mudou depois do commit da verificação (só a `.harness/`). Correção sem CI roda a **Verificação** do projeto antes. O `gh pr merge` direto continua barrado pelo `harness guard`, que agora aponta o `harness merge`.
- **3 a 6, o resto do piloto:** o `harness approve <card> --auto` aprova o plano como `Aprovado pelo piloto`, só no piloto, com a crítica aprovada, sem pergunta aberta e sem decisão marcada `(irreversível)`; no quadro, a crítica aprovada no piloto fica **Com o agente**. O `harness release-test` junta os M abertos (pelo ambiente da checklist) e as decisões do piloto dos cards feitos na integração que a estável não tem (um `git diff` entre as duas branches diz quais) e grava no card de release com `--write`, guardando o que o dono marcou; com item aberto, o release fica **Com você: testar o release**, e a tela inicial mostra a contagem. O `harness move --epic <slug> start` e o botão *Liberar o épico* levam os cards do Backlog para o Start (os de Ideias ficam). A chave `release_batch` (padrão 5). As regras ficaram num arquivo só, o `workflow/pilot.md`, que o ciclo, o dono e o índice do fluxo apontam; o modelo do plano, o `plan-author` e o `plan-critic` ganharam a marca `(irreversível)` (decisão irreversível sem a marca é bloqueante).

# Quadro

<!-- Arquivo do Harness (genérico). Não edite aqui: mude no Harness e atualize com `harness update`. O que é do projeto fica no project.md. -->

O trabalho do projeto é um quadro de **cards** agrupados em **épicos**. Não há fases nem uma ordem global: o que bloqueia é o `depende` de cada card. Como o quadro anda está em [`.harness/workflow.md`](../workflow.md#quadro); aqui está o formato dos arquivos e como cada coluna é calculada.

```
.harness/board/
  README.md          este arquivo
  _card.md           modelo de card
  _epic.md           modelo de épico
  cards/<id>-<slug>.md
  epics/<slug>.md
```

## Card

Um arquivo por card, `cards/<id>-<slug>.md`, a partir de [`_card.md`](_card.md). Um arquivo por card é o que deixa várias branches andarem ao mesmo tempo sem conflito no quadro.

- **`id`** é um número inteiro: o maior `id` existente + 1 (o primeiro é o `first_card_id` do `harness.yml`). Ele só identifica: não diz ordem nem fase. Card novo **só nasce na integração local, com push logo em seguida**, para dois cards nunca pegarem o mesmo número; se o push falhar porque outro card com o mesmo `id` chegou antes, renumere o seu.
- **`epico`** é o slug de **um** épico, ou vazio. Um card pertence a um épico só (é o épico que diz quando aquilo está pronto); para ligar a outros, use `tags` e `depende`.
- **`depende`** lista os `id` que precisam estar **mergeados** antes de este card começar. Só bloqueio de verdade; "tem a ver com" vai no texto ou nas `tags`. Depender de um card descartado bloqueia para sempre: o tech lead avisa no resumo, e o dono corrige o `depende`.
- **`tags`**: módulos, áreas ou assuntos que o card toca, quantas precisar.
- **`cobre`**: os requisitos do épico (`R1`, `R2`) que este card entrega. O plano do card tem de entregá-los, e o crítico confere. Card sem épico, ou de épico sem requisitos, deixa vazio.
- **`tipo`**: `fatia` (o padrão: passa pelo fluxo de plano), `correcao` (pequena, sem plano, ver *Quando pular plano e crítica* em [`workflow/slice.md`](../workflow/slice.md)) ou `release` (leva a integração para a estável).
- **`prioridade`** (opcional): número. Ordem em que o Start é puxado: primeiro os cards com `prioridade`, do menor para o maior; depois os sem, por `id`. A ordem dos cards no épico não entra aqui: ela orienta o dono ao liberar e priorizar.
- **`ticket`** (opcional): o id do card no board do time (Jira, Kanbanize...), quando o projeto tem um. O quadro mostra o id ao lado do `#id` do Harness, e a busca acha o card por ele. Com `ticket_label` e `ticket_url` no `harness.yml`, ele aparece com o nome do board e o link para lá (veja *O board do time*, abaixo). O épico aceita o mesmo campo. Projeto sem board do time deixa vazio.
- **`coluna`**: só as colunas que **o dono** decide (tabela abaixo). As outras são calculadas.

O corpo diz **o que entrega**, do ponto de vista de uso, e o que fica **fora**. É daí que o plano parte, e o crítico confere o plano contra o card. Depois que o plano é aprovado, o card fica congelado: só a `coluna` muda (e o `ticket`, que não é do Harness: gravar o id que o board do time deu não muda o que o card entrega).

## Épico

Um arquivo por épico, `epics/<slug>.md`, a partir de [`_epic.md`](_epic.md). O épico é a **spec** do trabalho: o objetivo, o contexto, o escopo, os **requisitos** com id (`R1`, `R2`), o **pronto quando** (o critério de uso real que diz que o épico chegou lá), os riscos, as inferências, as decisões do dono e a lista dos cards. Atingir o *pronto quando* é um marco, não um fechamento: card novo num épico atingido é normal.

O `status` diz onde o épico está, do pedido aos cards:

| `status` | O que quer dizer | Quem muda |
|---|---|---|
| `rascunho` | Só o que o dono disse, ainda sem investigação nem perguntas. | o tech lead, pelo `/epic` |
| `refinado` | Investigado, com as perguntas respondidas (até 2 rodadas), as inferências listadas e a aprovação do dono. | o tech lead, com o sim do dono |
| `quebrado` | Os cards foram criados, e todo requisito é coberto por pelo menos um. | o tech lead, pelo `/breakdown` |

Épico de antes dos requisitos (sem `status`) continua valendo: só não passa pelo `/breakdown` sem antes ganhar os requisitos, o que o `/edit-epic` faz, reescrevendo-o no formato novo e citando os cards já feitos. O `/edit-epic` também muda os cards de um épico quebrado, sem tocar nos que já começaram ([`workflow/epic.md`](../workflow/epic.md#mudar-um-épico)). Trabalho pequeno não precisa de épico: um card sozinho basta.

## O board do time

Quando o projeto também é acompanhado num board do time (Jira, Kanbanize...), o card e o épico guardam o id de lá em `ticket`. Duas chaves opcionais do `harness.yml` dizem como mostrá-lo; projeto sem board do time não as tem:

```yaml
ticket_label: Kanbanize                                              # o nome que o quadro mostra ao lado do id
ticket_url: https://<empresa>.kanbanize.com/ctrl_board/<board>/cards/{ticket}/details/   # o link; {ticket} vira o id
```

O Harness não escreve no board do time: o id entra no card quando o dono (ou o agente, a pedido dele) o copia de lá.

## Colunas

| Coluna | Quem decide | Como se sabe |
|---|---|---|
| **Ideias** | dono | `coluna: ideias`. Rascunho; pode nem ter épico. |
| **Backlog** | dono | `coluna: backlog`. Escrito, mas não liberado. |
| **Start** | dono | `coluna: start`, sem branch e sem dependência aberta. Liberado: o tech lead pode puxar. |
| **Bloqueado** | calculado | `coluna: start`, sem branch, com algum card de `depende` ainda não mergeado. Ou: com branch e o plano já aprovado (pelo `/plan-epic`), esperando uma dependência ser mergeada para ir à trilha. |
| **Com o agente** | calculado | Tem branch (ou PR de release), e a tabela abaixo diz que é a vez do agente. |
| **Com você** | calculado | Tem branch (ou PR de release), e a tabela abaixo diz que é a vez do dono, com o motivo. |
| **Feito** | calculado | `coluna: feito` na integração, sem branch aberta. |
| **Descartado** | dono | `coluna: descartado`. Fica como histórico. |

**Fonte da verdade:** a integração vale para o card **sem** branch; para o card **com** branch, valem os arquivos da fatia (no worktree dela, inclusive o que ainda não foi commitado; sem worktree, na branch). Enquanto a branch existe, o campo `coluna` do card não é lido.

### Com branch: de quem é a vez

Para card `fatia`. A primeira linha que vale decide. "Branch" é `slice/<id>-<slug>` (o prefixo é o `slice_prefix` do `harness.yml`); os arquivos citados ficam em `.harness/plans/<id>-<slug>/`.

| # | Condição | Coluna |
|---|---|---|
| 1 | PR da branch mergeado | Feito (o tech lead apaga a branch e o worktree) |
| 2 | PR da branch fechado sem merge | Com você: **decisão** (descartar o card ou voltar com o PR) |
| 3 | `pendencias.md` com item aberto em *Para o dono* | Com você: **decisão** |
| 4 | `pendencias.md` com item aberto em *Para o agente* | Com o agente |
| 5 | `plan.md` com uma *Emenda* sem "aprovado por" | Com você: **emenda** |
| 6 | PR aberto, última `verification-rN.md` `APROVADO`, checklist manual toda marcada | Com você: **merge** |
| 7 | PR aberto, última `verification-rN.md` `APROVADO`, checklist com item aberto | Com você: **teste** |
| 8 | `Status` do `plan.md` é `Aprovado` com algum card de `depende` ainda não mergeado | Bloqueado (plano aprovado; espera a dependência) |
| 9 | `Status` do `plan.md` é `Aprovado`, `Em implementação` ou `Implementado` | Com o agente (esperando trilha, implementando, verificando ou abrindo o PR) |
| 10 | Última `critique-rN.md` `APROVADO` ou `APROVADO COM RESSALVAS`, plano ainda não aprovado | Com você: **plano** |
| 11 | Qualquer outro caso (rascunho, crítica pedindo revisão) | Com o agente (planejando) |

**Modo piloto** (`autonomy: piloto` no `harness.yml`, ou `autonomia: piloto` no card): as linhas 6 e 7 ficam **Com o agente**, que mergeia na integração pelo `harness merge` assim que o CI deixa; a checklist manual que sobrou vai para o teste do release. A linha 10 também fica **Com o agente** (`harness approve --auto`), a não ser que o plano tenha uma decisão `(irreversível)`. O card `release` com o PR aberto fica **Com você: testar o release** enquanto o *Teste do release* ou as *Decisões do piloto* dele tiverem item aberto ([`pilot.md`](../workflow/pilot.md)). O piloto só vale com a integração separada da estável e fora do modo silencioso e do workspace; onde não vale, o card segue o guiado e o `harness status` avisa.

Card de **tela** (`tipo: correcao` com `tags: [tela]`) fica **Com você: tela** em Start e enquanto não tem PR: o dono o ajusta pelo `/tela`. Com o PR aberto, vale o da correção.

Card `correcao` não tem plano: a branch é `fix/<id>-<slug>`, e valem as linhas 1 a 4 (o `pendencias.md` fica na mesma pasta `.harness/plans/<id>-<slug>/`, se for preciso); depois, **Com você: merge** com o PR aberto (no piloto, **Com o agente**, que mergeia), e **Com o agente** no resto.

Card `release` não tem branch própria: está **Com você: release** enquanto o PR da integração para a estável (título com `[<id>]`) estiver aberto (no piloto, antes disso, **Com o agente** se falta o roteiro do teste e **Com você: testar o release** com teste aberto), **Com o agente** em Start sem esse PR, e vira Feito quando o PR é mergeado.

## Regras

1. **Card com branch só é editado na branch.** Mexer nele também na integração dá conflito no merge.
2. **O card vira Feito pelo próprio PR.** Antes de abrir o PR, o tech lead muda `coluna: feito` no card, dentro da branch. Com o squash, a integração recebe o card já feito.
3. **Card novo só nasce na integração** (ver `id`). Trabalho descoberto no meio de uma fatia vira card novo na integração, nunca na branch, e entra em Ideias.
4. **Commit direto na integração só para o quadro:** arquivos de `.harness/board/` e a visão (`.harness/vision.md`), com `chore(quadro): ...`, pelo dono ou pelo tech lead, seguido de push. Código e todo o resto continuam só por PR.

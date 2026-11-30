---
slug: <slug, igual ao nome do arquivo>
titulo: <título>
status: rascunho  # rascunho | refinado | quebrado (ver board/README.md, Épico)
---

# <título>

## Objetivo

Para que serve este épico, do ponto de vista de uso, em 1 a 3 frases.

## Contexto

O que existe hoje e por que mudar agora. Cite o que a investigação achou: `arquivo`, ADR, card antigo.

## Escopo

**Dentro:**

- <o que entra>

**Fora:**

- <o que não entra, mesmo que pareça natural fazer junto>

## Requisitos

O que tem de acontecer para o épico chegar lá, cada um observável e com id. Os cards dizem quais cobrem (campo `cobre`), e todo requisito é coberto por pelo menos um card.

- **R1:** <o que o dono consegue fazer ou ver quando estiver pronto>

## Pronto quando

O critério de uso real que diz que o épico chegou lá. É um marco, não um fechamento: card novo depois disso é normal.

## Riscos

- <o que pode dar errado>. Impacto: alto | médio | baixo. Mitigação: <o que fazer>.

## Inferências

Tudo o que o épico assume sem que o dono tenha dito, com as mesmas regras das *Inferências* do plano (`.harness/plans/_template.md`).

- **INF1:** <o que foi assumido>. Base: <de onde veio>. Se estiver errado: <o que muda>.

## Decisões do dono

As respostas do dono nas rodadas de perguntas, uma por linha, com a data.

- <pergunta resumida>: <resposta> (AAAA-MM-DD).

## Em aberto

O que continuou sem resposta depois das rodadas de perguntas. Vira pergunta de novo no plano do card que depender disso.

- _nada_

## Cards

A lista dos cards do épico. Se a ordem importa, numere e diga por quê; a ordem que bloqueia de verdade vai também no `depende` de cada card. Se não importa, use uma lista simples.

- #<id> <título> (cobre R1)

## Mudanças

O que mudou no épico depois de quebrado em cards (`/edit-epic`), uma linha por mudança: `- AAAA-MM-DD: o que mudou e por quê`.

- _nenhuma ainda_

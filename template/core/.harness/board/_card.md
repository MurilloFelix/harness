---
id: <número: o maior id existente + 1>
titulo: <título curto>
epico: <slug do épico, ou vazio>
coluna: ideias  # ideias | backlog | start | feito | descartado (as outras colunas são calculadas, ver README)
tipo: fatia     # fatia | correcao | release
tamanho:        # pequeno | normal: o harness risk grava ao puxar a fatia (pequeno = sem plano nem crítica); preencha para mandar
depende: []     # ids que precisam estar mergeados antes de começar
tags: []        # módulos, áreas, assuntos
cobre: []       # requisitos do épico que este card entrega (R1, R2)
prioridade:     # opcional; menor sai primeiro do Start
ticket:         # opcional; o id no board do time (Jira, Kanbanize...), se o projeto tiver um
repo:           # só no workspace: o repositório em que o card mexe (um nome do repos do harness.yml), ou a lista, se mexer em mais de um: [app, pipeline]
branch:         # opcional; a branch da fatia, quando não segue o slice_prefix (modo silencioso)
autonomia:      # opcional; guiado | piloto: troca o autonomy do harness.yml só para este card
---

# <id>: <título>

## O que entrega

O que muda para o dono quando isto estiver pronto, do ponto de vista de uso, em 1 a 3 frases.

## Fora

O que **não** entra, mesmo que pareça natural fazer junto.

## Notas

Contexto, links, ADRs, dúvidas em aberto. Opcional.

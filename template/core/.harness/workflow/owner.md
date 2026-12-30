# O que o dono faz

<!-- Arquivo do Harness (genérico). Não edite aqui: mude no Harness e atualize com `harness update`. O que é do projeto fica no project.md. -->

Parte do [fluxo de trabalho](../workflow.md): como o dono decide e onde cada decisão fica gravada. O tech lead lê quando o dono decide algo, para registrar no arquivo certo.

**Tudo pode ser dito no chat.** O dono não precisa saber comandos nem abrir arquivos: "libera o 31", "aprovo o plano do 31", "na pergunta 2, a opção B", "aprovo a E2", "o M1 passou, o M2 falhou: o botão não aparece". O tech lead registra no arquivo da tabela abaixo, do jeito que o dono escreveria, com `(dito na conversa, AAAA-MM-DD)`, e commita como em qualquer edição do dono. Só com palavras explícitas do dono: "parece bom" não é aprovação, e na dúvida o tech lead pergunta. O merge do PR continua sendo só do dono, no GitHub.

Para liberar um card e aprovar o plano ou uma emenda, o tech lead usa `harness move <card> start` e `harness approve <card> [--amendment E1]`, que gravam como o dono gravaria. Sem a CLI, ele edita o arquivo à mão. A **página do quadro** (`harness web`) faz o mesmo com um botão: anotar uma ideia (vira card em Ideias, na integração, com o maior `id` + 1), liberar ou mover cards (também arrastando entre Ideias, Backlog e Start), aprovar o plano e as emendas, responder as perguntas de *Para o dono* e marcar a checklist. Também diz **não**: apontar o item M que falhou, pedir mudança, corrigir uma inferência ou recusar uma emenda vira um item em *Para o agente* no `pendencias.md`, com `(dito na página do quadro, AAAA-MM-DD)`. Ela grava nos arquivos e não commita; quem commita é o tech lead, no ciclo seguinte.

Quem prefere editar os arquivos também pode. Cada parada do fluxo é um arquivo que o dono edita **localmente**: no checkout principal (o quadro) ou no worktree da fatia (`<pasta dos worktrees>/<id>-<slug>/`). Não precisa commitar: o tech lead commita e dá push no ciclo seguinte. Não edite esses arquivos pela web do GitHub: a branch remota divergiria da local, e o tech lead não pode fazer rebase nem push forçado.

| Quando | O dono... | Onde |
|---|---|---|
| **liberar** | muda a `coluna` do card para `start` (ou `backlog`, `ideias`, `descartado`) | o card, no checkout principal (integração) |
| Com você: **plano** | lê *Decisões para o dono* e *Inferências* e muda o status para `Aprovado (AAAA-MM-DD)`; ou pede mudança num item em *Para o agente* (para corrigir uma inferência, cita o id: `INF2: ...`) | `plan.md`, `pendencias.md` |
| Com você: **decisão** | responde abaixo do item e marca `[x]` | `pendencias.md`, *Para o dono* |
| Com você: **emenda** | aprova a emenda escrevendo "aprovado por <dono> (AAAA-MM-DD)" nela; ou recusa num item em *Para o agente* | `plan.md`, *Emendas* |
| Com você: **teste** | executa os itens M e marca a checklist; se algo falhar, abre um item em *Para o agente* | última `verification-rN.md`, `pendencias.md` |
| Com você: **merge** | revisa o diff e faz o merge (squash); ou pede mudança num item em *Para o agente* (comentário no PR não é lido) | GitHub, `pendencias.md` |
| Com você: **release** | confere o PR da integração para a estável e faz o merge (merge commit) | GitHub |
| **descartar** um card com branch | pede num item em *Para o agente*; o tech lead fecha o PR, apaga a branch e marca o card | `pendencias.md` |

**No modo piloto** ([`pilot.md`](pilot.md)), o dono libera o épico inteiro, responde só as decisões irreversíveis e testa tudo de uma vez no release: marca `[x]` no *Teste do release* e nas *Decisões do piloto* do card de release, escreve `Falhou: ...` no que falhar (vira card de correção) e faz o merge do release.

## pendencias.md

Arquivo opcional na pasta da fatia (`.harness/plans/<id>-<slug>/`, também para card `correcao`), o canal entre o tech lead e o dono fora da conversa:

```markdown
# Pendências: <id> <título>

## Para o dono
- [ ] <pergunta ou escalação, com o contexto e as opções>
  Resposta: <o dono escreve aqui e marca [x]>

## Para o agente
- [ ] <pedido do dono: mudança no plano, problema achado no teste>
  Resolvido em: <o tech lead escreve aqui e marca [x]: commit, rodada de crítica ou de verificação>
```

Item aberto em *Para o dono* deixa o card em **Com você: decisão**; em *Para o agente*, em **Com o agente**. Quem marca `[x]` é quem resolveu: o dono em *Para o dono*, o tech lead em *Para o agente*, e só quando a resolução terminou (por exemplo, a verificação nova depois de uma correção). Itens fechados ficam como histórico. Uma resposta que muda o desenho ou um critério entra no plano: antes da aprovação, como revisão (com nova crítica); depois, como *Emenda*.

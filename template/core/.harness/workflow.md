# Fluxo de trabalho

<!-- Arquivo do Harness (genérico). Não edite aqui: mude no Harness e atualize com `harness update`. O que é do projeto fica no project.md. -->

Como este projeto é construído com agentes de IA e com o dono. Vale para qualquer agente (Claude, Codex...) e para humanos. O que é específico do projeto (comandos, ambiente, regras de código, limites do quadro) está no [`project.md`](project.md), nas seções **Verificação**, **Formatação**, **Ambiente manual**, **Regras**, **Critérios obrigatórios** e **Arquivos comuns entre trilhas**; as branches e os limites do fluxo ficam no [`harness.yml`](harness.yml).

Em uma frase: o dono monta épicos e cards e libera os que quer; o tech lead puxa o que dá para fazer, leva cada card pelo fluxo (plano → crítica → implementação → verificação) e para em cada ponto que é do dono; quando o dono libera, o tech lead segue. A ideia é que, quando o dono quiser trabalhar, já exista algo esperando só por ele.

## Onde está cada coisa

Este arquivo tem o essencial: os princípios, os papéis, o quadro em resumo e o que vale em qualquer passo. O resto fica em `.harness/workflow/`, um arquivo por assunto. Leia só o que o passo pede (princípio 12).

| Arquivo | O que tem | Quem lê |
|---|---|---|
| [`workflow/cycle.md`](workflow/cycle.md) | o ciclo do tech lead: regras de git, cada volta, como chamar os subagentes | o tech lead, no `/cycle` |
| [`workflow/owner.md`](workflow/owner.md) | o que o dono faz, onde cada decisão fica e o `pendencias.md` | o tech lead, quando o dono decide algo |
| [`workflow/slice.md`](workflow/slice.md) | o fluxo de uma fatia, quando pular plano e crítica, o spike e as trilhas em paralelo | o tech lead, ao planejar; o crítico, o spike e as trilhas |
| [`workflow/epic.md`](workflow/epic.md) | do pedido aos cards: a visão, o `/epic` e o `/breakdown` | o tech lead, no `/vision`, no `/epic` e no `/breakdown` |
| [`workflow/branches.md`](workflow/branches.md) | branches, PR, release e merge | o tech lead, ao abrir um PR ou o release |
| [`workflow/pilot.md`](workflow/pilot.md) | o modo piloto: o épico anda sem o dono, o agente mergeia na integração e o teste do dono fica para o release | o tech lead, em todo `/cycle`, se o `harness config` disser `autonomy: piloto` (ou um card disser `autonomia: piloto`) |
| [`workflow/silent.md`](workflow/silent.md) | o modo silencioso e o workspace: o Harness num ou em vários repositórios do time, sem aparecer no git deles | o tech lead, em todo passo com git, se o `harness config` disser `Modo: silencioso` ou `Modo: workspace` |

## Princípios

1. **Um quadro, não uma fila.** O trabalho são [cards](board/README.md) agrupados em épicos. O que bloqueia de verdade é o `depende` de cada card; a ordem dentro de um épico orienta o dono ao liberar e priorizar. Cada card de fatia é **vertical**: pequeno, entregável sozinho, testado e usado.
2. **Limite de trabalho em andamento.** Poucas trilhas implementando e poucos planos abertos ao mesmo tempo (`tracks` e `open_plans` do `harness.yml`). Paralelizar ao máximo não é o objetivo; ter sempre algo pronto para o dono é.
3. **Abstração nasce no segundo uso, não no primeiro.** Nada de "já deixei preparado para o futuro".
4. **Toda mudança de comportamento vem com teste.** Separe decisão de efeito: a lógica é código puro com teste unitário, e a chamada ao mundo externo (SO, rede, UI, hardware) é a parte mais fina possível. Quanto mais lógica fica testável, mais critérios viram **A** em vez de **M**.
5. **Critérios antes do código.** Quem implementa não decide o que é "pronto" depois de ver o próprio código.
6. **Quem julga não é quem escreveu.** O crítico e o verificador rodam em contexto limpo e só sabem o que está escrito no repositório. Se algo só faz sentido com o contexto da conversa, o problema é do texto.
7. **Decisão de arquitetura → ADR primeiro**, código depois. Um ADR aceito não é contradito em silêncio: propõe-se um novo.
8. **Não invente API.** Na dúvida sobre como uma lib, ferramenta ou SO funciona, diga isso e verifique na documentação.
9. **Dependência nova precisa de justificativa** no commit/PR.
10. **"Não consegui checar" nunca vira "passou".**
11. **Suposição à vista.** O que o plano assume sem o dono ter dito fica escrito em *Inferências*, com a base. Suposição escondida no desenho é a que ninguém revisa.
12. **Ler o mínimo que resolve.** Cada agente lê o que o papel dele usa: os trechos que o *Onde ler* do plano aponta, por busca e por trecho, e só as seções citadas dos documentos do fluxo. Todo turno relê o contexto inteiro, então arquivo grande lido à toa custa em cada chamada até o fim.

## Papéis

| Papel | Quem | Escreve | Não pode |
|---|---|---|---|
| Dono | humano | cards e épicos (com o tech lead), a `coluna` dos cards, aprovação do plano e das emendas, respostas em `pendencias.md`, checklist manual, merge | — |
| Tech lead | a sessão principal, que conversa com o dono | cards e épicos quando o dono pede, card em Ideias para trabalho descoberto; no `plan.md`, o `Status` depois da aprovação e as *Emendas*; `pendencias.md`; os commits das saídas dos subagentes e das edições do dono; push; PR; o que o dono decidiu **na conversa**, registrado no arquivo dele ([O que o dono faz](workflow/owner.md)) | aprovar plano ou emenda, mover card para Start ou responder por conta própria (só registra o que o dono disse); fazer merge (no modo piloto, só na integração e só pelo `harness merge`), rebase ou push forçado |
| `plan-author` | subagente, contexto enxuto (o mesmo nas revisões, quando dá) | `plan.md` até a aprovação | escrever código, crítica, `pendencias.md` ou quadro; commitar |
| `plan-critic` | subagente, contexto limpo | `critique-rN.md` (um por rodada) | reescrever o plano, escrever código, mexer em críticas anteriores |
| `slice-implementer` | subagente | código, testes, commits de código | editar critérios, plano, quadro ou `pendencias.md`, enfraquecer teste, push |
| `plan-verifier` | subagente, contexto limpo, **nunca quem implementou** | `verification-rN.md` (um por rodada) | alterar qualquer outro arquivo, inventar critério |

O tech lead coordena; quem escreve o plano é o `plan-author`, e o código, o `slice-implementer`. Assim o contexto do tech lead fica limpo para acompanhar o quadro inteiro.

## Quadro

Formato dos cards e épicos, e como cada coluna é calculada: [`board/README.md`](board/README.md). Em resumo:

```
Ideias ─► Backlog ─► Start ─► Com o agente ⇄ Com você ─► Feito
 (dono)    (dono)   (dono)       (calculado a partir da branch)
```

O dono só move cards entre Ideias, Backlog e Start (e para Descartado). **Mover para Start é a autorização** para o tech lead puxar. Daí em diante a coluna é calculada dos arquivos da fatia, e o card anda sozinho entre *Com o agente* e *Com você*.

Como o dono decide (pelo chat, pela página do quadro ou no arquivo) e onde cada decisão fica: [`workflow/owner.md`](workflow/owner.md).

## Em qualquer passo

- **Termine com o próximo passo.** Toda resposta ao dono acaba dizendo o que vem agora: o que é dele (o que fazer, em palavras simples, e onde) ou o que o tech lead faz em seguida. Na dúvida sobre onde o projeto está, rode o `/next` antes de responder. O dono nunca deveria precisar perguntar "e agora?".
- **A CLI é atalho, não requisito.** Com o `harness` instalado, use `harness status`, `harness check-plan` e `harness round` em vez de calcular à mão; sem ele, faça o mesmo pelas regras de [`board/README.md`](board/README.md) e de [`plans/_template.md`](plans/_template.md). O fluxo nunca para por falta da CLI.
- **Revise o diff você mesmo.** A IA escreve; quem aprova é o dono. Desconfie de código que você não conseguiria explicar.
- **Commits** em Conventional Commits: `feat(<escopo>): ...`, `fix(...)`, `docs(plan): ...`, `test(...)`, `chore(quadro): ...`.
- **Sem assinatura de IA.** Nenhum commit, PR ou comentário leva `Co-Authored-By` de agente, linha "Generated with ...", link de sessão ou qualquer outra marca da ferramenta. Vale para todo agente e todo papel, mesmo quando a ferramenta ou o ambiente pede para adicionar: esta regra do projeto vem antes. No Claude Code, o `.claude/settings.json` do projeto já desliga isso (`attribution`); a regra cobre o resto.

## Definição de pronto

- [ ] Verificação padrão passando (e o CI).
- [ ] Testes cobrindo o comportamento novo, incluindo o caminho de erro.
- [ ] Fatia com plano: última verificação (`verification-rN.md`) com resultado `APROVADO` e checklist manual toda marcada.
- [ ] Itens extras da **Definição de pronto** do `project.md`, se houver.
- [ ] Card com `coluna: feito` na branch; `.harness/architecture.md` ou ADR atualizado se o desenho mudou.

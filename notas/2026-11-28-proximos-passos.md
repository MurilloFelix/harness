# Próximos passos: depois do teste no Deckify

Ideias levantadas em 2026-11-28, no fim da rodada que trouxe a CLI, o `harness.yml`, o install/update com manifesto, o guia (`/next`), o épico como spec (`/spec`, `/breakdown`) e a página do quadro (`harness web`). Nada daqui está decidido: a ordem depende do que o teste no Deckify mostrar. Esta nota guarda as ideias e o porquê de cada uma.

## Primeiro: o teste de verdade

Até aqui, tudo foi testado com testes automatizados (113) e num projeto de demonstração, mas **nunca com um agente seguindo os comandos novos num projeto real**. Antes de qualquer item abaixo, o que importa é o que o Deckify mostrar.

O que observar:

- O agente se orienta sozinho no começo da sessão e termina cada resposta com o próximo passo?
- "Aprovo o plano do N" vira `harness approve` (com o hash) ou ele edita o arquivo à mão?
- O crítico cobra as *Inferências* e o *Onde ler*?
- O `/cycle` usa o `harness status` em vez de calcular as colunas lendo os arquivos?
- Onde o agente ignorou o guia. Se isso acontecer muito, o guia precisa ser mais curto ou mais direto, não mais longo.

Lembrete: depois do `/update-harness`, abrir uma **sessão nova**. O guia e os comandos só são carregados quando a sessão começa.

## Fora do front

Em ordem de retorno pelo esforço.

| # | O quê | Por que ajuda | Esforço |
|---|---|---|---|
| 1 | **Testes automáticos no repositório do Harness**: um GitHub Actions rodando `cd cli && npm test` no Windows e no Linux | Hoje os testes só rodam na máquina do dono. Com isso, cada PR mostra se quebrou algo antes do merge. | Pequeno |
| 2 | **O `update` mostra o que mudou** desde a versão instalada no projeto, pelo commit do manifesto e o histórico do Harness | É a pergunta de quem volta depois de um tempo: "o que tem de novo e o que eu faço com isso". Combina com versionar o Harness com tags e um changelog curto. | Pequeno |
| 3 | **Enxugar o `workflow.md`**, que já passa de 28 KB | O tech lead lê o arquivo inteiro a cada `/cycle`. Separar o passo a passo do ciclo das regras de referência segue o mesmo princípio de "ler o mínimo que resolve". | Médio |
| 4 | **Medir o consumo de tokens** numa fatia real | O *Onde ler* e a leitura enxuta nunca foram medidos. O verificador pode anotar os tokens de cada subagente da fatia, para comparar com uma fatia antiga do Deckify. | Pequeno |
| 5 | **`harness prune`**: limpar a branch e o worktree dos cards já mergeados, depois de o `gh` confirmar o merge | O quadro já mostra "PR mergeado: apagar a branch e o worktree" (o #128 está assim). Hoje isso depende do tech lead lembrar. | Pequeno |
| 6 | **Memória de erros compartilhada entre projetos** (`~/.harness/issues.md`), com uma "assinatura" de cada erro, ideia do Vostok | Problemas de Windows, Cargo e PowerShell se repetem entre os projetos. O implementador consulta antes da primeira tentativa de correção. | Médio |
| 7 | **Modelo pelo tipo de card**: correção pequena com um modelo mais barato | Economia direta nos cards pequenos. | Pequeno |
| 8 | **Regressão de testes**: o número de testes que passam não pode cair entre o começo e o fim da fatia | É o baseline do Vostok, sem os falsos positivos que ele teve: só acusa o que sumiu ou piorou. | Médio |
| 9 | **Outros agentes além do Claude Code**: os comandos existem só em `.claude/commands/` | O Codex lê o `AGENTS.md`, mas não tem `/next` nem `/cycle`. Gerar os prompts equivalentes, ou só apontar os arquivos no guia. | Pequeno, se for preciso |
| 10 | **Editar um épico depois de quebrado**: acrescentar, tirar ou mudar os cards dele e reescrever um épico no formato antigo ou que deixou de fazer sentido, sem mexer nos cards em andamento ou feitos, e citando os feitos na reescrita | Os épicos envelhecem: o escopo muda, o formato do Harness mudou (o Deckify tem épicos no formato antigo), e hoje não há um caminho para refazer sem perder o histórico. | Médio |

### Andamento

Itens 3 a 7, um PR por item (2026-11-29). Cada um entra aqui quando fica pronto:

- **3. Enxugar o `workflow.md`:** feito. O `workflow.md` virou um índice de 8 KB (princípios, papéis, o quadro em resumo, o que vale sempre e a definição de pronto), com um mapa de quem lê o quê. O resto foi para `docs/workflow/`, um arquivo por assunto: `cycle.md`, `owner.md`, `slice.md`, `spec.md` e `branches.md`. O `/cycle` lê 8 KB em vez de 30, e o `AGENTS.md`, que manda ler o `workflow.md` antes de escrever código, agora aponta para o índice. O texto foi movido sem mudar as regras.
- **4. Medir o consumo de tokens:** feito. Quem anota é o tech lead, e não o verificador, porque só ele vê os números: o resultado de cada subagente traz os tokens, as ferramentas e a duração. Cada chamada vira uma linha no `usage.md` da pasta da fatia, commitada junto com a saída do subagente (`harness usage <card> --add <papel> --tokens N`, ou à mão). O `harness usage` mostra o consumo de cada fatia por papel e a média entre as fatias, inclusive as já mergeadas; na página, o arquivo aparece na aba *Consumo* do card. Falta o principal: medir numa fatia real do Deckify. As fatias antigas não têm o arquivo, então a comparação começa da primeira fatia medida.
- **5. `harness prune`:** feito. Apaga o worktree e a branch, local e remota, de todos os cards com PR mergeado, só depois de o `gh` confirmar o merge (sem o `gh`, não apaga nada). Worktree com mudanças sem commit fica, e o relatório diz qual. PR fechado sem merge só aparece na lista, porque o dono decide. `--dry-run` mostra antes. O passo 3.1 do ciclo passou a usá-lo, e o card no quadro diz "falta apagar a branch e o worktree (harness prune)". No Deckify, o `--dry-run` achou o #147 (PR 52).
- **6. Memória de erros entre projetos:** feito. Fica em `~/.harness/issues.md`, uma para a máquina toda, com a assinatura de cada erro (trecho literal e estável da mensagem), a causa, a solução, as tags e o projeto onde apareceu. `harness issues search <termos>` devolve só as entradas que batem, das mais parecidas para as menos: a assinatura pesa mais, e colar a linha do erro inteira acha a entrada. `harness issues add` registra. O `slice-implementer` consulta antes da primeira tentativa de correção, registra o que resolveu com investigação e lista as duas coisas no relatório; é a única coisa que ele escreve fora do worktree. O guia e o ciclo pedem o mesmo ao tech lead. Diferente do Vostok, a memória não é do projeto: os erros de Windows, Cargo e PowerShell são os mesmos em todos.
- **7. Modelo pelo tipo de card:** feito. Chave nova `fix_model` no `harness.yml` (padrão `haiku`; vazio, o do arquivo do agente): o tech lead passa esse modelo ao chamar o `slice-implementer` num card de correção. Se ele escalar com o modelo mais barato, a próxima tentativa é com o modelo do agente, e só depois vai para o dono. No `usage.md`, o papel leva o modelo quando ele é outro (`slice-implementer (haiku)`), para comparar o custo. O `harness update` acrescenta a chave nos projetos (no Deckify, o `--dry-run` já mostra).

- **2. O `update` mostra o que mudou:** feito. Antes da lista de arquivos, o `harness update` (e o `--dry-run`) mostra o que mudou no Harness desde a versão instalada, pelo commit do manifesto: os commits agrupados em novidades, correções, fluxo e outros, sem as notas do próprio Harness. Depois, diz o que fazer: abrir uma sessão nova quando os agentes, os comandos ou o guia mudaram, conferir as chaves novas do `harness.yml` e decidir sobre o core alterado no projeto. O `/update-harness` passa isso ao dono em palavras simples. Ficaram de fora as tags e o changelog: os títulos dos PRs (squash, em Conventional Commits) já são o changelog, e o commit do manifesto já é a versão. No Deckify, o `--dry-run` lista 12 mudanças desde o `cf54f3f`.
- **8. Regressão de testes:** feito. O `slice-implementer` roda `harness baseline <card>` antes da primeira mudança: ele roda a Verificação do `AGENTS.md` no worktree e grava no `baseline.md` da fatia o código de saída e a contagem de testes de cada comando, lida do resumo do node --test, cargo, jest, vitest, pytest, mocha, dotnet e go -v. No fim, o `plan-verifier` roda `harness regression <card>`, que roda os mesmos comandos e compara. Para não ter os falsos positivos do Vostok, só conta o que piorou: menos testes passando, mais falhas, ou um comando que passava e agora falha. Teste novo, comando novo e saída diferente não contam, e mais testes pulados é aviso. Regressão reprova a verificação. Comando sem resumo de testes conhecido é comparado só pelo código de saída. Falta ver numa fatia real, com o `cargo test` e o `npm test` do Deckify.
- **9. Outros agentes além do Claude Code:** feito, pelo caminho de "apontar os arquivos no guia". O guia, que o `AGENTS.md` manda seguir em qualquer agente, ganhou a seção *Em outro agente*. Um comando pedido (`/cycle`, "segue") é lido do `.claude/commands/<nome>.md` e seguido. Um agente roda numa sessão nova, que garante o contexto limpo do crítico e do verificador. `harness prompt <nome> [texto]` imprime o texto pronto para colar, sem o cabeçalho e com o pedido no lugar de `$ARGUMENTS`; sem nome, lista os comandos e os agentes. Não gerei arquivos de comando próprios do Codex ou do Cursor: o formato de cada ferramenta muda e não deu para conferir aqui. Se um dia for usar uma delas no dia a dia, vale gerar a partir do `harness prompt`.
- **10. Editar um épico depois de quebrado:** feito, com o comando `/edit-epic`.
  - O tech lead separa os cards do épico em intocáveis (com branch, feitos e descartados) e mudáveis (Ideias, Backlog e Start; o de Start, avisando o dono). Propõe numa rodada só o texto e a tabela dos cards (manter, mudar, descartar, novo) e muda com o sim do dono.
  - Tirar um card é `coluna: descartado`, e o arquivo fica.
  - Na reescrita (formato antigo, ou um épico que deixou de fazer sentido), os cards feitos aparecem em *Cards* com "(feito)".
  - Requisito coberto por card que já começou não sai, e requisito novo continua a numeração.
  - Épico concluído não muda: escopo novo vira épico novo.
  - O `_epic.md` ganhou a seção opcional *Mudanças*, uma linha por mudança.
  - O `harness check-epic <slug> --edit` confere tudo isso contra o último commit.
  - O `harness next` lista os épicos no formato antigo, apontando o `/edit-epic`.
  - Junto, o `/spec` virou **`/epic`**, e o `docs/workflow/spec.md` virou `docs/workflow/epic.md`. Tudo no Harness chama épico (a pasta, o `_epic.md`, o `check-epic`, a tela Épicos, o `/edit-epic`), e "spec" só aparecia no comando. Os comandos de épico ficam `/epic` para criar e refinar, `/breakdown` para virar cards e `/edit-epic` para mudar depois. O `harness update` apaga o `spec.md` dos projetos e cria o `epic.md`.

  No Deckify há 6 épicos no formato antigo, e o soundpad ainda não cita o #147 nem o #149, que estão feitos: a reescrita vai precisar citá-los.

Com o 10, a lista combinada (3 a 7, 2, 8, 9 e 10) está feita. Fica o item 1, para quando houver minutos do GitHub Actions, e o teste de verdade no Deckify, que vale para quase todos: o consumo medido, o baseline num `cargo test` e a reescrita de um épico antigo.

Depois do 7, a lista ganhou os itens 2, 8 e 9, e o 10 fica por último. O **item 1** (testes no GitHub Actions) fica para depois: os minutos do GitHub Actions da conta acabaram, e ela não é paga.

## Front: a página do quadro

O que existe hoje: só em `127.0.0.1`, sem dependências nem build. Tem o "Agora", o quadro na ordem do fluxo, a gaveta de cada card com os arquivos da fatia, os épicos com a cobertura dos requisitos e os botões do dono (liberar e mover, aprovar o plano e as emendas, responder as perguntas e marcar a checklist).

**Atualização de 2026-11-29:** as cinco fases do front (PRs #10 a #14) entregaram quase tudo desta seção: os "nãos" do dono e a ideia nova, os avisos e a caixa de todos os projetos, o PR e o CI no card, a linha do tempo das rodadas, o plano em tópicos com as inferências, o filtro, os atalhos, o arrastar e a atualização ao vivo. A página usa Preact com htm, vendorizados, ainda sem build. Ficaram de fora o `a` para aprovar pelo teclado (aprovar continua sendo um clique com confirmação), o `j`/`k` entre cards, o cache por card (há só o cache curto do quadro) e abrir no celular.

### Decisões que faltam

O que mais falta é **dizer não**. Hoje a página só sabe aprovar.

- **Pedir mudança no plano.** Um botão "Pedir mudança" com um campo de texto, que cria um item em *Para o agente* no `pendencias.md`. É o par do "Aprovar o plano".
- **Corrigir uma inferência pelo clique.** Cada `INFn` do plano ganha um "corrigir", que cria em *Para o agente* um item como "INF2: o padrão é 5, não 10".
- **Item da checklist que falhou.** Além de marcar, um "falhou", com o que apareceu, que vira um item em *Para o agente*, como o workflow manda.
- **Recusar uma emenda.** O mesmo caminho: um item em *Para o agente*.
- **Nova ideia.** Um formulário curto que cria um card em Ideias, com o próximo id, na integração. É o "anota isso" sem abrir o chat.

### Ficar sabendo

- **Notificação no navegador** quando um card cai em "Com você", pela Notification API, e o título da aba com a contagem: "(2) Quadro".
- **Uma caixa de entrada de todos os projetos:** uma visão única com tudo o que espera o dono em cada projeto registrado, porque hoje é preciso trocar de projeto pelo seletor.
- **O estado do PR e do CI** na gaveta: link, checks e se dá para mergear (o `gh` já é consultado).

### Ler melhor

- **Histórico do card:** uma linha do tempo das rodadas (crítica 1 pede revisão, crítica 2 aprova, verificação 1 reprova, verificação 2 aprova), em vez de só as abas.
- **Plano em revisão:** destacar *Decisões para o dono* e *Inferências* no topo da aba Plano, que é o que o dono precisa ler para aprovar.
- **Filtros e busca:** por épico, tag e texto, quando o quadro crescer (o Deckify já tem 28 ideias).
- **Atalhos de teclado:** `j`/`k` entre cards, `a` para aprovar com confirmação, `Esc` já fecha.
- **Arrastar e soltar** entre Ideias, Backlog e Start, com a mesma ação de mover.

### Por baixo

- **Atualização ao vivo** pelo servidor (SSE com `fs.watch`), em vez de recalcular tudo a cada 5 s.
- **Cache por card:** hoje cada atualização roda o git de novo em cada card, e abrir um card carrega o quadro duas vezes. Guardar o estado de cada fatia pela data de alteração dos arquivos e pelo HEAD da branch.
- **Quando sair do JavaScript puro:** a página tem uns 17 KB de JavaScript. Ficar sem build enquanto der; quando entrarem o arrastar e soltar e a atualização ao vivo, vale pensar em Preact com Vite (a ideia original da nota de 29/10 era Node com React), pesando o custo de ter um passo de build no `npm link`.
- **Abrir no celular**, para aprovar de longe: exige escutar na rede local, com um token e HTTPS. Só com cuidado, porque hoje a segurança vem justamente de ouvir só em `127.0.0.1`.

### O que a página não deve fazer

- **Commitar, fazer push ou merge.** Isso continua sendo do tech lead, no ciclo, e o merge continua sendo do dono, no GitHub.
- **Rodar o `/cycle`.** Quem roda é o agente no chat. Se um dia fizer sentido disparar o ciclo sem o chat, o caminho é um mod ou uma tarefa agendada do Claude Code, como a nota de 29/10 já previa, e não a página.

## Limites conhecidos hoje

- Fatia sem worktree nesta máquina: a página e o `harness approve` mostram, mas não editam.
- Sem o `gh`, o estado dos PRs aparece como "não conferido", e o card com a verificação aprovada vai para "Com você" com um aviso.
- O congelamento por hash só vale para planos aprovados pelo `harness approve` ou pela página. Aprovação feita à mão, sem a linha *Aprovação*, não tem o que comparar.
- A página grava nos arquivos sem commitar. Se o agente estiver no meio de um ciclo, a conferência de versão evita gravar por cima, mas a ordem dos commits fica com o tech lead.

# Ciclo do tech lead

<!-- Arquivo do Harness (genérico). Não edite aqui: mude no Harness e atualize com `harness update`. O que é do projeto fica no project.md. -->

Parte do [fluxo de trabalho](../workflow.md). É o que o `/cycle` segue. Decisão do dono se registra como manda [O que o dono faz](owner.md); de quem é a vez de cada card sai do `harness status --json` (sem a CLI, da tabela *Colunas* de [`board/README.md`](../board/README.md#colunas)); os limites ficam no `harness.yml`. O fluxo de uma fatia, as trilhas e o spike estão em [`slice.md`](slice.md); branches e PR, em [`branches.md`](branches.md).

O tech lead trabalha em ciclos. Um ciclo começa quando o dono pede (`/cycle`, "segue", "liberei a 31") e **recomeça sozinho** sempre que um passo termina (um subagente voltou, um commit foi feito). Ele só para quando nada mais pode andar sem o dono. Não pergunta "quer que eu continue?": se há algo liberado para fazer, faz.

## Regras de git do tech lead

- **Commita tudo o que não é código, logo que aparece:** o plano que escreveu, a saída de cada subagente assim que ele volta (`docs(plan): <id> crítica rN`, `docs(plan): <id> verificação rN`) e as edições do dono (`docs(plan): <id> <o que o dono fez>`, `chore(quadro): ...`). Antes de chamar um subagente, o worktree está limpo.
- **Todo commit do tech lead é seguido de push**, na branch da fatia ou na integração.
- **Nunca mexe num worktree enquanto um subagente roda nele.** E, ao commitar uma edição do dono, commita só os arquivos do dono.
- **Só avança por fast-forward:** atualiza a integração local com `git merge --ff-only` da remota, e as branches com PR com `git pull --ff-only`. Se falhar, para e relata: nunca rebase nem push forçado.
- **Apagar:** `git worktree remove` sem `--force` (worktree sujo → relata e deixa); a branch mergeada por squash é apagada com `git branch -D` **só depois** de o `gh` confirmar o merge do PR dela.

## Cada volta

1. **Sincronizar.** `git fetch`; atualizar a integração local e as branches com PR (fast-forward). Calcular a coluna de cada card: `harness status --json`, ou pela tabela de [`board/README.md`](../board/README.md#colunas) sem a CLI.
2. **Recolher o que o dono fez.** No checkout principal, mudanças do dono em `.harness/board/` → `chore(quadro): ...` e push. Em cada worktree sem subagente rodando, as edições do dono (status do plano, emenda aprovada, checklist, `pendencias.md`) → commit e push.
3. **Fechar o que terminou.**
   1. PR de fatia ou correção mergeado: remover o worktree e apagar a branch (local e remota). `harness prune` faz isso para todos os cards mergeados de uma vez, só depois de o `gh` confirmar o merge, e deixa o worktree com mudanças sem commit (relata). Sem a CLI, pelas regras de git acima. PR de release mergeado: `coluna: feito` no card do release, na integração.
   2. PR fechado sem merge: item em *Para o dono* perguntando se o card é descartado ou se o PR volta.
   3. **Depois de qualquer merge na integração**, trazer a integração para cada branch com trilha ocupada (merge, nunca rebase), resolver os arquivos comuns, rodar a **Verificação**, commit e push. Se a fatia já tinha verificação `APROVADO` e o merge tocou algo que um critério cita, roda um `plan-verifier` novo, e o resumo avisa o dono que a checklist dela recomeça.
4. **Avançar o que já começou**, do mais perto do fim para o mais longe:
   1. **Item aberto em *Para o agente*:** antes da aprovação do plano, revisar o plano (como em [Revisar o plano](slice.md#revisar-o-plano)) e rodar nova crítica; depois, escrever uma *Emenda* (o dono aprova) ou mandar o `slice-implementer` corrigir e depois rodar um `plan-verifier` novo. Marcar `[x]` com *Resolvido em* só quando terminar. Pedido de descarte: fechar o PR, remover worktree e branch, e `coluna: descartado` no card, na integração.
   2. **Verificação `REPROVADO`:** `slice-implementer` corrige o que ela aponta → `plan-verifier` novo. **`INCOMPLETO`:** não há o que o implementador corrigir: item em *Para o dono* com o motivo (ambiente, critério ambíguo, lacuna na checklist) e as opções. Para lacuna na checklist, a opção é uma *Emenda* com a instrução que falta. Passou do limite de rodadas de verificação (`verification_rounds` do `harness.yml`) sem `APROVADO`: item em *Para o dono*.
   3. **`Status: Implementado` sem verificação do último commit:** `plan-verifier`.
   4. **Verificação `APROVADO` sem PR:** `coluna: feito` no card (na branch), commit, push e PR. Com a checklist toda marcada e sem mudanças desde a verificação, o card fica em Com você: merge.
   5. **`Status: Em implementação`** (o implementador parou: a sessão caiu, ou ele escalou e o dono já respondeu): `slice-implementer` retoma de onde parou. Não precisa de trilha nova: a fatia já ocupa uma.
   6. **`Status: Aprovado` com trilha livre**, e sem conflito com as fatias que estão implementando (campo **Trilha** dos planos): trazer a integração para a branch, `Status: Em implementação (aprovado em AAAA-MM-DD)`, commit, push, `slice-implementer`. Ao voltar `CONCLUÍDA` → `Status: Implementado (aprovado em AAAA-MM-DD)`; `ESCALADO` → item em *Para o dono* com o relatório e as opções (o status fica `Em implementação`).
   7. **Card `correcao` com branch:** `slice-implementer` em modo correção, com o modelo do `fix_model` do `harness.yml` (vazio, o do arquivo do agente) → o tech lead roda a **Verificação** → `coluna: feito`, commit, push, PR. Se ele escalar com o modelo mais barato, a próxima tentativa é com o modelo do agente; só se escalar de novo vai para o dono.
   8. **Plano em crítica:** com bloqueantes, revisar o plano como em [Revisar o plano](slice.md#revisar-o-plano), commit e push; depois, próxima rodada do `plan-critic`, passando a ele a lista dos outros cards com branch e o que cada um toca (do *Desenho* de cada plano). Passou do limite de rodadas de crítica (`critique_rounds` do `harness.yml`) sem aprovar, contando desde a última resposta do dono: item em *Para o dono* explicando o impasse, com os bloqueantes em aberto e quantas rodadas já foram. O limite só segura um loop: se o dono liberar, a contagem recomeça.
5. **Puxar do Start.** Na ordem de [`board/README.md`](../board/README.md#card) (prioridade, depois `id`), pulando os bloqueados:
   - **fatia**, enquanto houver menos **planos abertos** (cards de fatia com branch e plano ainda não aprovado: planejando, em crítica, esperando o dono) do que o limite: branch a partir da integração atualizada, worktree, `plan.md` a partir do card (commit e push), e crítica até aprovar.
   - **correcao**, se houver trilha livre (não conta nos planos abertos): branch `fix/<id>-<slug>`, worktree, e o passo 4.7. Se a correção não couber em *Quando pular plano e crítica* ([`slice.md`](slice.md)), item em *Para o dono* propondo virar fatia.
   - **release**, se não houver um PR de release aberto: o PR da integração para a estável.
6. **Relatar e parar.** Um resumo curto: o que está **com você** (com o motivo e o caminho do arquivo), o que está com o agente, o que está bloqueado e por quê, o próximo do Start e os cards que o tech lead criou em Ideias.

**Paralelo:** passos de cards diferentes podem rodar ao mesmo tempo (o crítico de um enquanto o implementador de outro trabalha), sempre dentro dos limites. Cada subagente recebe o caminho do worktree do card e trabalha só nele.

**Chamar um subagente:** o pedido é curto e só tem caminhos: o do `plan.md` (ou do card, numa correção), o do worktree e, para o crítico, a lista dos cards com branch e o que cada um toca. Nunca cole o plano, trechos da conversa ou o que o tech lead acha: o subagente lê o repositório, e o que não está escrito ali é um problema do texto. Nunca use um subagente que herda a conversa (fork) para esses papéis. O modelo é o do arquivo do agente, a não ser numa correção (passo 4.7), que usa o `fix_model`. Quando ele volta, o tech lead lê do arquivo dele só o veredito e os bloqueantes ou as falhas, e do relatório do implementador só a *Situação*, as *Escalações*, os *Desvios do plano* e as *Inferências na implementação*, que vão para a descrição do PR para o dono ver na revisão.

**Anotar o consumo.** O resultado de cada subagente traz os tokens, as ferramentas usadas e a duração. Anote numa linha do `usage.md` da pasta da fatia, com o papel e o arquivo que ele escreveu. O papel é um destes: `plano` (um subagente escrevendo ou revisando o plano ou uma emenda), `plan-critic`, `slice-implementer` ou `plan-verifier`; com outro modelo que o do agente, ele leva o modelo: `slice-implementer (haiku)`. A rodada e a emenda ficam no arquivo (`critique-r3.md`, `plan.md`), não no papel: `harness usage <card> --add <papel> --tokens N --tools N --duration 3m10s --file <arquivo>`, ou à mão, no formato do arquivo. Commite junto com a saída do subagente. Sem esses números (outra ferramenta, resultado sem eles), não anote: número estimado engana mais que nenhum. O `harness usage` compara as fatias e mostra se o *Onde ler* e a leitura enxuta estão funcionando.

**Memória de erros.** Erro que custou investigação, em qualquer projeto, fica em `~/.harness/issues.md`, com a assinatura (trecho literal da mensagem), a causa e a solução. O tech lead também consulta antes de investigar um erro (`harness issues search <trechos da mensagem>`) e registra o que resolveu (`harness issues add`), como manda a seção *Memória de erros* do `slice-implementer`. O que o implementador registrou vem no relatório dele.

**Trabalho novo descoberto no caminho** vira card em Ideias, criado na integração (regra 3 do quadro) e citado no resumo. O tech lead não o faz por conta própria nem o move para Start.

**Card sem branch e sem decisão do dono** (Ideias, Backlog) não é tocado pelo tech lead, a não ser que o dono peça.

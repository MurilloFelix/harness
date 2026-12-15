# Modo silencioso

<!-- Arquivo do Harness (genérico). Não edite aqui: mude no Harness e atualize com `harness update`. O que é do projeto fica no project.md. -->

Parte do [fluxo de trabalho](../workflow.md). Vale quando o repositório é **do time** e o Harness não pode aparecer nele: o dono usa o Harness sozinho, e os colegas só veem o código e os PRs de sempre. O `harness config` mostra `Modo: silencioso`, e a `.harness/` tem um `.git` próprio.

Tudo do fluxo continua igual (quadro, plano, crítica, implementação, verificação, o que é do dono). Esta página diz **onde** cada coisa vai e o que muda em branches, commits e PRs. Onde ela contradiz o [`cycle.md`](cycle.md) ou o [`branches.md`](branches.md), vale ela.

## Dois gits

| | Git do projeto (do time) | Git da `.harness/` (do dono) |
|---|---|---|
| O que tem | só código | o quadro, os épicos, a visão, os planos e tudo da pasta da fatia, o `project.md`, o `harness.yml` |
| Branches | a integração do time e as branches das fatias | uma só, sem remote |
| Commit | o implementador, no worktree | o tech lead: `git -C .harness add <arquivos>` e `git -C .harness commit -m "..."` |
| Push | só a branch da fatia, para abrir o PR | **nunca**: a `.harness/` fica só nesta máquina |

O `.git/info/exclude` do projeto esconde a `.harness/`, o `CLAUDE.local.md`, os arquivos do Harness em `.claude/` e a pasta dos worktrees. Por isso:

- **Nunca** `git add -f`, e nunca tire nada do bloco do Harness no exclude.
- Antes de cada commit no projeto, `git status` só pode mostrar código. Arquivo do Harness ali é um vazamento: pare e avise o dono.
- O `CLAUDE.md`, o `AGENTS.md`, o `.gitignore`, o PR template e o `.claude/settings.json` são do time. Não mexa neles.

## O card

Dois campos a mais no front matter:

- **`ticket`:** o id do trabalho no board do time (ex.: `APP-123`), se houver. O quadro do Harness é do dono, e o board do time continua sendo o do time. Com `ticket_label` e `ticket_url` no `harness.yml`, o quadro mostra o nome do board e o link (veja *O board do time* em [`board/README.md`](../board/README.md)).
- **`branch`:** o nome da branch da fatia, no padrão do time. É por ele que o quadro acha a fatia, já que o nome não segue o `slice_prefix`.

Quando o dono pedir, monte o texto de um card ou de um épico para o board do time (título, descrição, critérios de aceite), no formato de lá, para ele colar. Depois, grave o id que o board devolver em `ticket`.

## Os padrões do time

O `/adopt` no modo silencioso acrescenta ao `.harness/project.md` a seção **Padrões do time**, com o que ele achar no repositório (o histórico do git, o PR template, o CONTRIBUTING) e o que o dono confirmar:

- o nome das branches (ex.: `feature/<ticket>-<slug>`, `fix/<ticket>-<slug>`);
- a mensagem dos commits (ex.: Conventional Commits, com o ticket no escopo);
- o título e a descrição do PR (o template do time, se houver);
- a branch base dos PRs, que vai também no `integration_branch` do `harness.yml`.

## O que muda no fluxo

- **Branch e worktree:** a branch nasce da integração atualizada, com o nome do padrão do time. Grave o nome em `branch` no card **antes** de criar a branch, e commite na `.harness/`. O worktree fica na pasta dos worktrees, como no modo normal.
- **A pasta da fatia** (`plan.md`, críticas, verificações, `pendencias.md`, `usage.md`, `baseline.md`) fica em `.harness/plans/<id>-<slug>/`, **no checkout principal**, e não no worktree. O worktree só tem código. Cada subagente recebe os dois caminhos: o da pasta da fatia e o do worktree.
- **Commits do tech lead:** o plano, as saídas dos subagentes, as edições do dono e o quadro vão para o git da `.harness/`, com as mesmas mensagens do modo normal (`docs(plan): ...`, `chore(quadro): ...`). Não há push.
- **Commits de código:** no worktree, no padrão do time. O id do Harness não aparece em commit, branch ou PR. O ticket do time, sim, se o padrão pedir.
- **PR:** pelo padrão do time, com o template dele, se houver. A descrição diz o que mudou e como testar, e leva as *Inferências na implementação* se o dono quiser. Sem links para o card, o plano ou a verificação, que ninguém do time consegue abrir.
- **Merge:** do jeito do time. O `harness prune` limpa a branch e o worktree depois que o `gh` confirma o merge, como no modo normal.
- **Release:** não há card de release. A integração com a branch estável é do time.

## Workspace: um quadro para vários repositórios

O `harness config` mostra `Modo: workspace (...)`. A `.harness/` fica numa pasta **acima** dos repositórios do time, e o `repos` do `harness.yml` lista quais o quadro gerencia (pastas relativas ao workspace). Os repositórios não sabem de nada: nem exclude é preciso. Vale tudo o que está acima, com estas diferenças:

- **A sessão do agente abre na pasta do workspace**, não dentro de um repositório. Os comandos de git de uma fatia rodam no repositório dela (`git -C <repo>`) ou no worktree.
- **O card diz o repositório** no campo `repo` (um nome do `repos`). Com um repositório só na lista, ele é o padrão. O `harness status` avisa do card sem `repo` e do card com um `repo` fora da lista.
- **Os worktrees ficam no workspace**, em `<worktrees_dir>/<repo>/<nome>`, fora dos repositórios: `git -C <repo> worktree add ../.worktrees/<repo>/<nome> -b <branch>`.
- **A Verificação tem uma subseção por repositório** no `.harness/project.md` (`### <repo>`, cada uma com o seu bloco de comandos), e os **Padrões do time**, quando forem diferentes entre os repositórios, também. O `harness baseline` e o `harness regression` rodam os comandos do repositório da fatia (de cada um, no card em mais de um).
- **Um card mexe num repositório, de preferência.** Trabalho que muda dois repositórios em tempos diferentes vira dois cards, um em cada, com `depende` se um precisa do outro antes.
- **Card em mais de um repositório** (`repo: [app, pipeline]`): quando a mudança só funciona com os dois lados juntos, e nenhum pode ir sozinho para a integração. O card tem um plano só, e em cada repositório a mesma branch, um worktree (`<worktrees_dir>/<repo>/<nome>`) e um PR. O plano diz em que repositório cada passo mexe, e o *Onde ler* separa os trechos por repositório. O card fica em *Com você: merge* enquanto algum PR estiver aberto, e só vai para *Feito* com todos mergeados; o `harness prune` limpa cada repositório quando o PR dele é mergeado. Na descrição de cada PR, cite o outro: o dono revisa e faz o merge dos dois juntos.

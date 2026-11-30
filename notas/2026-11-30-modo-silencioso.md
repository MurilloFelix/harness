# Modo silencioso e a pasta `.harness/`

Ideia de 2026-11-30. Quero usar o Harness no trabalho, mas não posso impô-lo ao time nem commitar nada dele no repositório da empresa. O Harness precisa funcionar ali sem que os colegas vejam nada além do código e dos PRs.

## O que o Vostok faz

O Vostok é o harness de um colega, proposto para virar o padrão do time. Ele já usa na empresa sem que ninguém veja. Olhando o código:

- **Tudo numa pasta só (`vostok/`)**, mais arquivos de roteamento de poucas linhas na raiz: `AGENTS.md`, `CLAUDE.md`, `.claude/skills/` e `.claude/agents/`.
- **Não tem modo silencioso.** Nada no CLI ignora arquivos no git. O `init` ainda sobrescreve o `CLAUDE.md` e o `AGENTS.md` da raiz, guardando o original como `.local`.
- **A transparência é configuração da máquina dele.** No dia a dia, ele usa o `.git/info/exclude`. Quando trabalhou com o app-test e o remote-pipeline juntos, usou o Vostok numa pasta acima dos dois repos: o `Harness::locate` sobe pelos diretórios-pai procurando `vostok/config/main.yml`.
- **O trabalho do agente é local** (spec, plano, tarefa, registro, evidências). O que o time vê é um card gerado para colar no board da empresa (a seção *Card* de cada tarefa) e, se ligado, os documentos finais da spec.
- **O fluxo não commita nada do harness.** Commit só acontece quando o usuário pede, e não há worktrees.

## O que o Harness tem de diferente

O Harness usa o **git como banco do quadro**:

- o card mora em `docs/board/`, com `chore(quadro)` na integração;
- o plano, as críticas e as verificações ficam na branch da fatia e vão para o PR;
- a aprovação congela o plano por hash, e o `check-epic --edit` compara com o último commit;
- a branch é `slice/<id>-<slug>`, e o PR leva `[id]` no título e links para o plano.

Num repo que não pode conhecer o Harness, tudo isso vaza. Ignorar os arquivos da instalação é a parte fácil. A difícil é o fluxo.

## O desenho

### Tudo do Harness em `.harness/`, nos dois modos

A reestruturação vale também para o modo normal. O que hoje fica espalhado entre `docs/`, a raiz e o `AGENTS.md` vai para uma pasta só:

```
.harness/
  harness.yml          antes na raiz
  project.md           antes o AGENTS.md: o que é do projeto (regras, Verificação, ambiente manual...)
  manifest.json
  guide.md, workflow.md, workflow/
  vision.md
  architecture.md, adr/
  board/               README, _card, _epic, cards/, epics/
  plans/               README, _template, <id>-<slug>/
```

Na raiz ficam só os arquivos que as ferramentas procuram ali: `CLAUDE.md`, que importa `.harness/project.md` e `.harness/guide.md`, os `.claude/agents/` e `.claude/commands/`, e um `AGENTS.md` de duas linhas apontando para `.harness/` (para o Codex e os demais).

Por que nos dois modos: com um layout só, o modo silencioso deixa de ser outro Harness e vira "a mesma pasta, só que fora do git do projeto".

### Modo normal (Deckify, projetos meus)

Igual a hoje, só com os caminhos novos. `.harness/` é commitada no repo, o plano vai na branch da fatia, e as branches e os PRs seguem o padrão do Harness. O `harness update` migra: move os arquivos de `docs/`, o `harness.yml` e o conteúdo do `AGENTS.md` para `.harness/`.

Cuidado na migração: fatia aberta tem o plano em `docs/plans/<id>/` na branch dela. Melhor migrar com nenhuma fatia aberta. Enquanto isso, o CLI lê o plano nos dois lugares.

### Modo silencioso (trabalho)

`harness install --silent`. A mesma `.harness/`, mas:

- **É um repo git próprio**, privado e sem remote. O histórico continua servindo à aprovação por hash, ao `check-epic` e à verificação.
- **Nada aparece no repo da empresa:** o `.git/info/exclude` lista a `.harness/`, os arquivos do Harness em `.claude/`, o `CLAUDE.local.md` e a pasta dos worktrees. O exclude não vai para o commit e vale para todos os worktrees.
- **Não toca em arquivo acompanhado pelo git:**
  - os imports vão para o `CLAUDE.local.md`, que o Claude Code carrega junto com o `CLAUDE.md` do repo;
  - o `attribution` vai para o `.claude/settings.local.json`;
  - não instala o PR template, o `AGENTS.md` da raiz nem mexe no `.gitignore`.
- **O plano mora em `.harness/plans/`**, no checkout principal, e não na branch. O worktree da fatia só tem código.
- **Branch, commit e PR no padrão da empresa.** O card ganha `branch:` (o nome da branch, escolhido no padrão de lá) e `ticket:` (o id no board da empresa). O id do Harness não aparece em branch, commit ou PR, e o PR não tem links para plano ou verificação.
- **O quadro do Harness é pessoal.** O board da empresa continua sendo o do time. O card local tem `ticket:`. Para o caminho inverso (épico que vira trabalho para o time), o card tem o texto pronto para colar no board de lá.

Como fica o dia a dia: chega o APP-123 → card com `ticket: APP-123` → plano e crítica em `.harness/plans/` → branch `feature/APP-123-...` no worktree, só com código → PR no padrão do time → merge pelo time → o `harness prune` vê o merge pelo `gh` e limpa.

Os planos descrevem código da empresa: a `.harness/` fica só na máquina do trabalho, sem remote pessoal.

## Depois: o workspace, um quadro para vários repos

O caso que motivou: a pasta `RD/` junta, por assunto, os repos da empresa. A `RD/` não é repo, e cada subpasta tem os clones de uma frente (`CI-CD/` com app-test e ecommerce-remote-pipeline; `MFE/` com App, App-poc, App-spike, mfe-home...). Vários repos aparecem repetidos em mais de uma frente. É o mesmo arranjo que o colega usou com o Vostok: o harness na pasta acima.

### Como seria

A `.harness/` fica na pasta acima, que não é repo, e os repos ficam abaixo dela, sem saber de nada:

```
RD/CI-CD/
  .harness/              quadro, épicos, planos, harness.yml (git próprio, só do dono)
  CLAUDE.md, .claude/    do Harness; a pasta não é repo, então nada precisa ser escondido
  .worktrees/            os worktrees das fatias, fora dos repos
  app-test/              repo do time, intocado
  ecommerce-remote-pipeline/
```

O `harness.yml` lista os repos que o quadro gerencia, com um nome curto para cada um:

```yaml
repos:
  app: app-test
  pipeline: ecommerce-remote-pipeline
```

E o card diz em qual repo mexe e com que branch:

```yaml
ticket: APP-123
branches:
  app: feature/APP-123-build-cache
  pipeline: feature/APP-123-build-cache
```

### Por que é melhor que o modo silencioso de um repo

- **Os repos ficam totalmente limpos.** A pasta acima não é repo e os worktrees ficam fora deles, então nem o `.git/info/exclude` é preciso.
- **As regras do time continuam valendo.** A sessão abre na pasta acima e carrega o `CLAUDE.md` dela. O `CLAUDE.md` de cada repo é carregado quando o agente mexe em arquivos dentro dele.
- **Os clones repetidos não atrapalham.** O quadro só olha os repos listados. O `PNPM/app-test` não entra no quadro do `CI-CD/`, mesmo com o mesmo nome.

### O que muda no Harness

O modo silencioso já separou a pasta do Harness do repo de código (o `layout.js`). Falta:

- **O quadro olhar vários repos:** branches, worktrees e PRs de cada repo listado (hoje o `openProject` abre um git só).
- **O card com uma branch por repo** (`branches:`). A coluna Feito só quando todos os PRs entrarem.
- **Verificação por repo:** o `project.md` ganha uma seção *Verificação* para cada repo, e o `baseline` e o `regression` rodam os comandos de cada repo no worktree dele.
- **Os subagentes recebem um worktree por repo,** e o `harness prune` limpa cada um.
- **O `install` e o `update`** apontam para o workspace, e a pasta não precisa ser repo.

### Em que ordem

1. **Workspace com um repo por card:** a pasta acima, a lista de repos e o card com `repo:` e `branch:`. A maioria dos cards mexe num repo só, e isso já dá os repos limpos. Com um repo só na lista, é uma alternativa ao modo silencioso com exclude. **Feito** (`harness install --workspace`): o trabalho que muda dois repos vira dois cards, ligados por `depende`.
2. **Card em vários repos,** só quando aparecer um trabalho que mude, por exemplo, o app e o pipeline juntos e que não dê para separar em dois cards.

## Para depois

- **Hook local contra vazamento:** `pre-commit` que barra arquivo do Harness no repo da empresa. Com o exclude, só um `git add -f` vazaria, e projetos com husky (`core.hooksPath`) ignoram o `.git/hooks`. Por isso ficou de fora da primeira versão.
- **Texto do card para o board da empresa**, no formato de lá (Jira, Azure).

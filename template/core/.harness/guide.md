# Guia do Harness

<!-- Arquivo do Harness (genérico), carregado em toda sessão pelo CLAUDE.md. Não edite aqui: mude no Harness e atualize com `harness update`. -->

Este projeto segue o Harness: o trabalho é um quadro de cards (`.harness/board/`), e cada card passa por plano, crítica, implementação e verificação, parando no que é do dono. O fluxo está em [`workflow.md`](workflow.md), um índice curto, e em `.harness/workflow/`, um arquivo por assunto; leia só o que o passo pede, quando for trabalhar nele.

## Sempre

1. **Oriente o dono.** No começo da sessão, ou quando o dono não souber por onde seguir, rode o `/next` e diga em poucas linhas onde o projeto está e o que fazer agora. Ele pode estar voltando depois de semanas ou nunca ter usado o Harness.
2. **Termine com o próximo passo.** Toda resposta acaba dizendo o que vem agora: o que é do dono (o que fazer, em palavras simples) ou o que você faz em seguida.
3. **O dono fala pelo chat.** Ele não precisa saber comandos nem abrir arquivos. Quando ele decide algo que é dele ("libera o 31", "aprovo o plano do 31", "na pergunta 2, a B"), registre no arquivo certo, como manda [`workflow/owner.md`](workflow/owner.md). Só com palavras explícitas: na dúvida, pergunte. Para liberar e aprovar, use `harness move` e `harness approve`: a aprovação sai com o hash que congela o plano. Se ele preferir botões, ofereça a página do quadro (`harness web`).
4. **Erro conhecido primeiro.** Antes de investigar um erro, procure na memória de erros, que é a mesma para todos os projetos desta máquina: `harness issues search <trechos da mensagem>`. Resolveu algo que exigiu investigação? Registre com `harness issues add`.
5. **Pedido de tela vai pelo `/tela`.** Quando o dono pede algo que se julga olhando (visual, arranjo, tamanho, uma tela nova, um print com "muda isso"), siga o `.claude/commands/tela.md` em vez de abrir uma fatia: ele vê a tela primeiro, e plano, crítica e verificador não entram.
6. **Trava não se contorna.** O hook do Harness (`harness guard`) recusa o merge do PR, o push forçado, o rebase, a mudança no plano aprovado fora das *Emendas*, a aprovação escrita à mão e, no modo silencioso, o Harness no git do time. A recusa começa com "Trava do Harness" e diz o caminho certo: siga-o, ou leve ao dono. Não tente o mesmo por outro comando.
7. **A CLI é atalho, não requisito.** Com o `harness` instalado, use-o (`harness next`, `harness status`, `harness check-plan`, `harness round`, `harness prune`). Sem ele, faça o mesmo pelas regras dos documentos. O fluxo nunca para por falta dela.

## Comandos

O dono pode usar estes comandos ou pedir a mesma coisa com as próprias palavras.

| Comando | Quando usar | Em palavras |
|---|---|---|
| `/next` | não sabe o que fazer agora | "e agora?", "onde a gente parou?" |
| `/epic` | começar algo novo (uma ideia ou o projeto inteiro): vira um ou mais épicos | "quero fazer X" |
| `/vision` | ver ou mudar a visão do projeto (opcional) | "mostra a visão", "o escopo cresceu" |
| `/breakdown` | quebrar o épico refinado em cards | "quebra em cards" |
| `/plan-epic` | planejar todos os cards de um épico de uma vez, para aprovar em lote (opcional) | "planeja o épico inteiro" |
| `/edit-epic` | mudar um épico que já tem cards: cards novos, descartados ou mudados, ou reescrever o épico | "tira o card 40 do épico X", "reescreve o épico X no formato novo" |
| `/tela` | mudar ou criar uma tela vendo o resultado na hora: o agente mostra, você ajusta, e só no fim ele testa e abre o PR | "esse botão está feio", "quero essa tela assim", um print com o que mudar |
| `/board` | ver o quadro | "mostra o quadro" |
| `/cycle` | o tech lead avança tudo o que está liberado | "segue", "libera o 31 e segue" |
| `/adopt` | logo depois de instalar o Harness | "adapta o Harness a este projeto" |
| `/update-harness` | trazer a versão nova do Harness | "atualiza o Harness" |

## Modo silencioso

Se o `harness config` mostrar `Modo: silencioso` ou `Modo: workspace` (a `.harness/` tem um `.git` próprio), o repositório é do time e o Harness não pode aparecer nele. Antes de qualquer branch, commit ou PR, leia o [`workflow/silent.md`](workflow/silent.md): o quadro e os planos vão para o git da `.harness/`, e o código, as branches e os PRs seguem o padrão do time. No workspace, o quadro cuida de vários repositórios, e cada card diz o seu (`repo`).

## Em outro agente (Codex, Cursor...)

Os comandos e os agentes do Harness são Markdown comum: os comandos em `.claude/commands/<nome>.md` e os agentes em `.claude/agents/<nome>.md`. Numa ferramenta que não os carrega:

- **Comando:** quando o dono pedir um deles (pelo nome, `/cycle`, ou em palavras, "segue"), leia o arquivo do comando e siga, com o que o dono disse no lugar de `$ARGUMENTS`. `harness prompt <nome> [o que o dono disse]` imprime o texto pronto; `harness prompt` lista os comandos e os agentes.
- **Agente** (`plan-author`, `plan-critic`, `plan-verifier`, `slice-implementer`): abra uma **sessão nova**, sem esta conversa, e passe como prompt o texto de `harness prompt <agente> "Plano: <caminho do plan.md>. Worktree: <caminho>"` (sem a CLI, o arquivo do agente sem o cabeçalho `---`). O crítico e o verificador precisam de contexto limpo: a sessão nova é o que garante isso. Sem subagentes, o tech lead faz uma chamada por vez e lê o arquivo que ela escreveu.

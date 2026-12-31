# Harness

Meu jeito de trabalhar com agentes de IA (Claude Code, Codex...) empacotado para reaproveitar em qualquer projeto. Nasceu no [Deckify](../deckify), que continua sendo o projeto de referência.

A ideia em uma frase: **critérios antes do código, e quem julga nunca é quem escreveu.** Cada entrega é uma *fatia vertical* com um plano cujos critérios de aceite são verificáveis (A automático, I inspeção, M manual). Um crítico sem contexto revisa o plano, o dono aprova e congela, um implementador segue o plano, e um verificador sem contexto confere com evidência. O que a IA não consegue ver vira checklist do dono, e o merge é só dele.

O trabalho é um **quadro de cards** agrupados em épicos, não uma lista de fases. O dono monta os cards (com o agente) e move para **Start** os que libera; o **tech lead** (a sessão principal) puxa o que dá para fazer, leva cada card pelo fluxo e para em cada ponto que é do dono. Quando o dono libera, o tech lead segue sozinho. O objetivo é que, quando o dono quiser trabalhar, já exista algo esperando só por ele.

```
Ideias ─► Backlog ─► Start ─► Com o agente ⇄ Com você ─► Feito
 (dono)    (dono)   (dono)       (calculado dos arquivos da branch)

card ──► (spike) ──► plano ──► crítico (sem contexto) ──► dono aprova ──► implementação ──► verificador (sem contexto) ──► PR ──► dono testa ──► merge
                                 │ bloqueantes? revisa, nova rodada                          │ reprovado? corrige, nova rodada com um verificador novo
```

Um card é um `.md` (`.harness/board/cards/<id>-<slug>.md`), então várias branches andam ao mesmo tempo sem conflito no quadro. A integração diz o estado dos cards sem branch; a branch de cada fatia diz o estado do seu card, calculado dos arquivos do fluxo. Cada rodada de crítica e de verificação é um arquivo novo (`critique-rN.md`, `verification-rN.md`), nunca sobrescrito. Um spike opcional responde, rodando, o que a documentação não responde antes de o plano depender disso.

O fluxo completo está em [`template/core/.harness/workflow.md`](template/core/.harness/workflow.md).

Tudo do Harness fica numa pasta só no projeto, a `.harness/`. Na raiz ficam só os arquivos que as ferramentas procuram ali: o `CLAUDE.md`, o `AGENTS.md` de roteamento e o `.claude/`. Num repositório que é de um time, o [modo silencioso](#modo-silencioso) instala o Harness sem que nada dele apareça no git.

## Estrutura

```
home/                o que vai para a pasta do usuário (harness setup): a skill install-harness
cli/                 a CLI `harness` (Node, sem dependências): instala e atualiza o Harness nos projetos e calcula o que é regra fixa
template/
  core/              GENÉRICO: igual em todo projeto. Atualizado com `harness update`.
    .claude/agents/  plan-author, plan-critic, slice-implementer, plan-verifier
    .claude/commands/ /next (o que fazer agora), /epic, /breakdown, /plan-epic, /edit-epic, /vision, /tela, /board, /cycle, /adopt e /update-harness
    .github/         template de PR (fora do modo silencioso)
    .harness/guide.md     carregado em toda sessão pelo CLAUDE.md: orientar o dono, próximo passo sempre, tudo pelo chat
    .harness/workflow.md  índice curto: princípios, papéis, o quadro em resumo, o que vale sempre, definição de pronto
    .harness/workflow/    um arquivo por assunto: cycle (ciclo do tech lead), owner (o que o dono faz), slice (fatia, spike, trilhas), epic (do pedido aos cards), branches (PR e release), silent (o modo silencioso)
    .harness/board/       README (formato e colunas) + _card.md e _epic.md
    .harness/plans/       README + _template.md do plano
    .harness/adr/         0000-template.md
    .harness/_vision.md   modelo da visão do projeto (opcional, para projeto que nasce com o Harness)
  project/           DO PROJETO: criado uma vez, depois é seu. Nunca sobrescrito.
    .harness/project.md   regras, verificação, ambiente manual, critérios obrigatórios (antes, o AGENTS.md)
    .harness/harness.yml  branches e limites do fluxo (trilhas, planos abertos, fila do dono, rodadas, dono; e, se o projeto tiver board do time, `ticket_label` e `ticket_url`) e o modelo das correções; `harness config` mostra os valores
    .harness/architecture.md
    .harness/adr/README.md     índice de ADRs
    .harness/board/cards/      os cards do projeto (um .md por card)
    .harness/board/epics/      os épicos do projeto
    CLAUDE.md        só importa o .harness/project.md e o .harness/guide.md (no modo silencioso, vira o CLAUDE.local.md)
    AGENTS.md        duas linhas apontando para a .harness/, para o Codex e os demais (fora do modo silencioso)
    .claude/settings.json desliga a assinatura do Claude em commits e PRs (attribution) e liga as travas (o hook harness guard); se o projeto já tiver um, o install só acrescenta o hook (no modo silencioso, vira o settings.local.json)
```

**A regra que mantém isto genérico:** nada em `core/` cita linguagem, ferramenta, SO ou comando do projeto (git, `gh` e os arquivos `.claude/` são a exceção: são do fluxo, não do projeto). Tudo que é específico (comandos de verificação, onde o dono roda os testes manuais, regras de código, critérios que o crítico deve cobrar) mora no `.harness/project.md` do projeto, em seções com nomes fixos que os agentes procuram:

| Seção do `.harness/project.md` | Quem usa | Exemplo (Deckify) |
|---|---|---|
| **Verificação** | implementador, verificador, CI | `cargo fmt --check`, `clippy -D warnings`, `cargo test`, `node --test ...` |
| **Formatação** | implementador (antes de cada commit) | `cargo fmt --all` |
| **Ambiente da IA** | plano (critérios E), crítico, verificador | "o app sobe no Simulador do Mac pela skill `ios-mac`; print com `mac sim shot`" |
| **Ambiente manual** | plano (critérios M), crítico, verificador | "no Windows 11, com o agente rodando elevado" |
| **Critérios obrigatórios** | autor do plano, crítico | "fatia que muda a API atualiza o explorer" |
| **Regras** | todos | "sem `unwrap` fora de teste", "`unsafe` só em `deckify-win`" |
| **Arquivos comuns entre trilhas** | autor do plano, crítico | arquitetura, índice de ADRs, o explorer da API |

As branches e os limites do fluxo (branch de integração e estável, prefixos, pasta dos worktrees, trilhas, planos abertos, fila do dono, rodadas de crítica e de verificação, dono) ficam no `.harness/harness.yml`, um arquivo de configuração com comentários que a CLI e os agentes leem. Projeto antigo, sem ele, continua com a tabela *Parâmetros do fluxo* do `AGENTS.md`, e a CLI avisa.

### Projetos no formato antigo

Antes da `.harness/`, o fluxo e o quadro ficavam em `docs/`, e o `harness.yml` e o `AGENTS.md` na raiz. A CLI continua lendo esse formato, e o `harness update` migra: move os cards, os épicos, os planos, a visão, a arquitetura, os ADRs, o `harness.yml` e o `AGENTS.md` (que vira `.harness/project.md`) para a `.harness/`, troca os imports do `CLAUDE.md` e cria o `AGENTS.md` de roteamento. O que mais houver em `docs/` fica onde está. Melhor migrar sem fatia aberta: uma fatia aberta tem o plano em `docs/plans/` na branch dela e, depois de trazer a integração para a branch, a pasta precisa de um `git mv` para a `.harness/plans/`. Enquanto isso, a CLI lê o plano nos dois lugares.

## Modo silencioso

Para usar o Harness num repositório que é do time, onde ele não pode aparecer: `harness install --silent` (a skill `install-harness` pergunta).

- **Nada entra no git do projeto.** O `.git/info/exclude`, que é o `.gitignore` que não vai para o commit, esconde a `.harness/`, os arquivos do Harness em `.claude/`, o `CLAUDE.local.md` e a pasta dos worktrees. O `harness update` refaz só o bloco dele ali.
- **Arquivo do time não é mexido.** Os imports vão para o `CLAUDE.local.md`, que o Claude Code carrega junto com o `CLAUDE.md` do repositório, e o `attribution` vai para o `.claude/settings.local.json`. Sem PR template, sem `AGENTS.md`, sem mudança no `.gitignore`. Arquivo que o git do projeto acompanha fica como está, mesmo que tenha o nome de um do Harness.
- **A `.harness/` tem o próprio git**, só nesta máquina e sem remote. O quadro, os planos, as críticas e as verificações são commitados lá. O histórico continua servindo à aprovação por hash e ao `check-epic --edit`.
- **O quadro é do dono, e o board do time continua sendo o do time.** O card ganha `ticket` (o id no board do time) e `branch` (a branch no padrão do time, por onde o quadro acha a fatia). O plano fica em `.harness/plans/`, no checkout principal; o worktree só tem código. Branches, commits e PRs seguem o padrão do time, que o `/adopt` registra no `.harness/project.md`, sem o id do Harness e sem links para o plano.

As regras do fluxo nesse modo estão no [`workflow/silent.md`](template/core/.harness/workflow/silent.md). O porquê do desenho, e o que ficou para depois (o card em vários repositórios, um hook contra vazamento), está na [nota](notas/2026-11-30-modo-silencioso.md).

### Workspace: um quadro para vários repositórios

Numa pasta que não é repositório, mas tem os repositórios de uma frente de trabalho dentro: `harness install --workspace` (ou `--repos a,b`, para escolher quais).

```
CI-CD/                   o workspace
  .harness/              quadro, épicos, planos, harness.yml com repos: [app-test, ecommerce-remote-pipeline]
  CLAUDE.md, .claude/    do Harness; a pasta não é repositório, então nada precisa ser escondido
  .worktrees/<repo>/     os worktrees das fatias, fora dos repositórios
  app-test/              repositório do time, intocado
  ecommerce-remote-pipeline/
```

É o modo silencioso com vários gits: a `.harness/` tem o próprio git, branches e PRs seguem o padrão do time, e o card ganha `repo` (com um repositório só na lista, ele é o padrão). O quadro olha as branches, os worktrees e os PRs de cada repositório, e a CLI acha o workspace mesmo rodando de dentro de um repositório dele. A **Verificação** do `.harness/project.md` tem uma subseção por repositório (`### app-test`). Um card mexe, de preferência, num repositório: trabalho que muda dois em tempos diferentes vira dois cards. Quando os dois lados só funcionam juntos, o card leva a lista (`repo: [app-test, ecommerce-remote-pipeline]`): uma branch, um worktree e um PR em cada, e ele só fica feito com todos mergeados.

## CLI `harness`

Duas funções: instalar e atualizar o Harness nos projetos, e calcular o que é regra fixa (a coluna de cada card, os limites de trilhas, planos abertos e fila do dono, a forma do plano), para o agente não fazer isso lendo prosa.

**O fluxo do dia a dia não depende dela.** Você conversa com o chat; o agente roda a CLI por você quando ela está instalada e, sem ela (outra máquina, outro agente), faz o mesmo cálculo pelas regras de `docs/board/README.md` e do `_template.md`. Ninguém precisa decorar os comandos abaixo.

Prepare a máquina uma vez, com Node 22 ou mais novo:

```powershell
cd cli
npm link
harness setup
```

O `npm link` põe o comando `harness` no PATH, apontando para esta pasta: mudou o Harness, a CLI já está em dia. O `harness setup` grava em `~/.claude/skills/` a skill `install-harness` (fonte em [`home/`](home/.claude/skills/install-harness/SKILL.md)). É ela que deixa você pedir "instala o Harness aqui" ou `/install-harness` em qualquer pasta, antes de o projeto ter qualquer arquivo do Harness. Rode o `harness setup` de novo quando a skill mudar; o `update` avisa.

| Comando | O que faz |
|---|---|
| `harness setup` | Prepara a máquina: grava a skill `install-harness` na pasta do usuário. `--dry-run` mostra o que faria. |
| `harness next` | Diz onde o projeto está e o que fazer agora, em qualquer estado: pasta sem git, Harness não instalado, adoção pendente (marcadores `<...>` que sobraram), quadro vazio, o que está com você (e o que fazer, em palavras simples), quando rodar o `/cycle`. É o que o `/next` usa. |
| `harness install [pasta]` | Instala o Harness num projeto (ver [Instalar num projeto](#instalar-num-projeto)). `--dry-run` mostra o que faria. A pasta precisa ser um repositório git; fora de um, só com `--workspace` (ou `--force`, para um caso excepcional). |
| `harness update [pasta]` | Traz a versão nova do Harness sem tocar no que é do projeto (ver [Atualizar os projetos](#atualizar-os-projetos)). Antes, mostra o que mudou no Harness desde a versão instalada (pelo commit do manifesto, agrupado em novidades, correções e fluxo) e, depois, o que fazer: sessão nova do agente quando os agentes, os comandos ou o guia mudaram, e as chaves novas do `harness.yml`. `--all` para todos os projetos registrados; `--dry-run` e `--force`. |
| `harness web` | Abre no navegador a página do quadro, só em `127.0.0.1`: uma barra lateral com os cards em andamento e a navegação (Início, Quadro, Épicos, Visão), e uma tela inicial com o que espera você, cada item com o botão que leva direto ao lugar certo. Mostra as colunas calculadas, com um filtro (texto solto e `épico:`, `tag:`, `tipo:`, `prioridade:`, que viram chips) e as Ideias numa gaveta à parte, onde dá para anotar uma ideia nova; a gaveta de cada card (o card, o plano, as pendências, cada crítica e cada verificação, com a checklist do dono) os épicos numa tela própria (a lista com o sumário do épico aberto, o texto com os cards que cobrem cada requisito, e o progresso e os cards por coluna), e a visão do projeto, que dá para criar e editar ali. Atualiza ao vivo: o servidor avisa a página quando um arquivo do projeto muda, sem recarregar nem perder a rolagem. Troca de projeto entre os registrados, e a tela *Todos os projetos* mostra o que espera você em cada um. Avisa quando um card chega para você: na página aberta, com uma mensagem; com a aba em segundo plano, pelo aviso do navegador, se você ligar em "Ligar avisos". Atalhos de teclado (`?` mostra a lista): `g` e uma letra para navegar, `/` para filtrar, `n` para uma ideia nova, `[` e `]` para trocar de aba no card. Também grava o que é seu, com confirmação e só se o arquivo não mudou desde que você abriu: anotar uma ideia, liberar ou mover cards sem branch (com botão ou arrastando entre Ideias, Backlog e Start), aprovar o plano (com o hash) e as emendas, responder as perguntas de *Para o dono*, marcar a checklist e dizer não (o item que falhou, pedir mudança, corrigir uma inferência, recusar uma emenda: tudo vira pedido em *Para o agente*). O card abre no meio da tela, com as críticas e as verificações por rodada e a checklist fixa no topo. Não commita: o tech lead commita no ciclo seguinte. `--port`, `--no-open`, `--no-gh`, e `--all` (só os projetos registrados, na ordem do registro, sem pôr a pasta atual em primeiro: é o que o app usa). |
| `harness prompt [nome] [texto]` | Fora do Claude Code (Codex, Cursor, uma sessão nova): imprime o texto de um comando (`.claude/commands`) ou de um agente (`.claude/agents`) do projeto, sem o cabeçalho, com o texto no lugar de `$ARGUMENTS` (no agente, no fim, como a entrada dele). Sem nome, lista os comandos e os agentes. O guia explica o caminho para qualquer agente. |
| `harness guard` | As travas do fluxo, que antes eram só texto no guia. O install grava um hook `PreToolUse` no `.claude/settings.json` (no modo silencioso, no `settings.local.json`), e o Claude Code chama o `harness guard` antes de cada comando de terminal e de cada edição. Ele recusa, com o motivo e o caminho certo: o merge do PR (`gh pr merge`; no modo piloto, o caminho é o `harness merge`), o push forçado, o rebase, o push direto na estável (quando ela é separada da integração), a mudança no plano aprovado fora das *Emendas* (pelo hash da Aprovação), a aprovação (do plano ou de uma emenda) escrita à mão em vez do `harness approve` e, no modo silencioso, o `git add --force` e o commit que levaria arquivo do Harness para o git do time. É corrimão, não caixa de areia: pega o engano comum, não um agente decidido. Erro dentro dele nunca bloqueia: a chamada segue. Sem o `harness` no PATH, o hook falha e o Claude Code segue sem a trava. |
| `harness baseline <card>` e `harness regression <card>` | A regressão de testes da fatia. O `baseline` roda os comandos da **Verificação** do `.harness/project.md` no worktree, antes da primeira mudança, e grava no `baseline.md` o código de saída e a contagem de testes de cada um (lê o resumo do node --test, cargo, jest, vitest, pytest, mocha, dotnet e go -v). No fim, o `regression` roda os mesmos comandos e acusa só o que piorou: menos testes passando, mais falhas ou um comando que passava e agora falha. Teste novo, comando novo e saída diferente não contam; mais testes pulados é aviso. O implementador grava o baseline; o verificador roda a regressão, e regressão reprova. `--json`. |
| `harness merge <card>` | O merge do **modo piloto** (`autonomy: piloto` no `harness.yml`, ou `autonomia: piloto` num card): o agente mergeia na integração, por squash, o PR que passou na verificação. Antes, confere com o PR consultado na hora: o piloto vale (integração separada da estável, fora do modo silencioso e do workspace), o PR vai para a integração, sem conflito, CI verde (num projeto com workflows, espera o CI aparecer no PR), nenhuma pendência aberta, o card com `coluna: feito` na branch, a última verificação `APROVADO` e nenhum código mudado desde o commit verificado. Correção sem CI: roda a **Verificação** do projeto antes. Qualquer condição que falte para o merge, com o motivo. A estável continua só do dono, e o `gh pr merge` direto continua barrado pelo `harness guard`. `--dry-run`. O porquê está na [nota do modo piloto](notas/2026-12-18-modo-piloto.md). |
| `harness prune` | Apaga o worktree e a branch, local e remota, dos cards com PR mergeado. Só depois de o `gh` confirmar o merge; sem o `gh`, não apaga nada. Worktree com mudanças sem commit fica, e o relatório diz qual. PR fechado sem merge só aparece na lista: o dono decide. `--dry-run` mostra antes, `--json`. |
| `harness issues` | A memória de erros, uma só para todos os projetos da máquina (`~/.harness/issues.md`): cada erro que custou investigação, com a assinatura (um trecho literal e estável da mensagem), a causa e a solução. `search <termos>` devolve só as entradas que batem, das mais parecidas para as menos (dá para colar a linha do erro inteira); `add "Título" --signature ... --cause ... --solution ... --tags ...` registra. O implementador consulta antes da primeira tentativa de correção. `--json`. |
| `harness usage [card]` | O consumo de tokens de cada fatia, pelo `usage.md` que o tech lead anota quando cada subagente volta: por papel, no total e a média entre as fatias, para ver se a leitura enxuta funciona. `--add <papel> --tokens N` anota uma chamada; com `--agent <id>`, a chamada de um subagente continuado conta só o que o contexto dele cresceu desde a chamada anterior, mesmo em outro card. O id também acha a transcrição do subagente no Claude Code, de onde saem a versão do modelo e o esforço que rodaram de fato (`--model` e `--effort` os dizem à mão), e o comando compara cada papel por modelo e esforço. No fim, as sessões do `harness run` (de `~/.harness/runs.jsonl`, só desta máquina), com o tech lead e o custo de tabela da API. Lê também os cards já mergeados. `--json`. |
| `harness status` | Mostra o quadro com as colunas calculadas pela tabela de [`board/README.md`](template/core/.harness/board/README.md#colunas): primeiro o que está com você (com o motivo e o arquivo a abrir), depois com o agente, bloqueado e o Start na ordem em que sai. Não altera nada. `--json` para os agentes e a futura página do quadro; `--no-gh` para não consultar os PRs; `--repo <pasta>` para outro projeto. |
| `harness config` | Mostra a configuração do projeto, o modo (normal ou silencioso), cada chave do `.harness/harness.yml` com o valor e de onde ele vem (o arquivo, a tabela antiga do `AGENTS.md` ou o padrão), e os avisos: chave desconhecida, valor inválido. |
| `harness check-plan <card>` | Confere a forma do `plan.md` da fatia pelo [`_template.md`](template/core/.harness/plans/_template.md): cabeçalho preenchido, seções obrigatórias, marcadores do modelo esquecidos, critérios A/I/M com id, `Comando:`, `Esperado:` e `Onde:`, inferências com `Base:` e `Se estiver errado:` e o *Onde ler* (arquivo grande sem símbolo, arquivo que não existe), e avisa o plano longo (acima de 20 KB sem as *Respostas às críticas*, ou o *Desenho* acima de 10 KB), que todo subagente relê a cada turno. Erro sai com código 1; aviso não bloqueia. Aceita também o caminho de um `plan.md`. Só a forma: o conteúdo é do `plan-critic`. |
| `harness round <card> critique\|verification` | O caminho do próximo `critique-rN.md` ou `verification-rN.md` da fatia (`--amendment E1` para a crítica de uma emenda), no worktree se houver. Nenhuma rodada é sobrescrita. |
| `harness check-epic <slug>` | Confere a forma do épico (a spec) pelo [`_epic.md`](template/core/.harness/board/_epic.md): status, seções, marcadores do modelo, requisitos com id e inferências com base. No épico `quebrado`, confere a cobertura: todo requisito no `cobre` de algum card, nenhum card cobrindo requisito que não existe. No `rascunho`, o que falta é só aviso. Com `--edit`, confere uma mudança feita pelo `/edit-epic` contra o último commit: card em andamento, feito ou descartado intocado, nenhum card apagado, requisito coberto por eles ainda no épico, requisito novo continuando a numeração, todo card feito citado no texto e épico concluído sem mudança. |
| `harness approve <card> [--amendment E1 \| --auto]` | Registra a aprovação do dono: o plano vira `Aprovado (data)`, com a linha *Aprovação* guardando a data e o hash do que ficou congelado; ou a emenda ganha "aprovado por <owner> (data)". Só aprova plano que passou pelo crítico. É o que o tech lead roda quando você diz "aprovo o plano do 31". No **modo piloto**, `--auto` aprova sem o dono (`Aprovado pelo piloto`), só com a crítica aprovada, sem pergunta aberta e sem decisão marcada `(irreversível)`; as *Decisões para o dono* vão para a revisão do release. |
| `harness move <card> <coluna>` | Muda a coluna de um card sem branch: `ideias`, `backlog`, `start` (liberar) ou `descartado`. É o "libera o 40" do chat. `--epic <slug> start` libera o épico inteiro: os cards dele no Backlog vão para o Start (o botão *Liberar o épico* da tela do épico faz o mesmo). |
| `harness risk <card> [--write]` | **Card pequeno** ou fatia, por uma regra fixa, sem IA: o card é pequeno se o *O que entrega* é curto (até 600 caracteres), cobre no máximo um requisito e não toca dado do usuário, apagar, segurança, sincronização, contrato com outro sistema nem pede escolha do dono. Card pequeno vai sem plano nem crítica: o implementador trabalha a partir do card e o `plan-verifier` confere o que ele promete. `--write` grava `tamanho: pequeno` ou `normal` no card; preenchido à mão, o campo manda. `--json`. |
| `harness run [--max N] [--model M]` | O ciclo do tech lead, **um card por sessão nova** do Claude Code de linha de comando (`claude -p`), para o contexto não crescer card após card. Escolhe o card mais adiantado com o agente, ou puxa o próximo do Start dentro dos limites, e roda o `/cycle` preso a ele até o card ser mergeado ou parar no dono. Segue para o próximo até nada andar sem o dono, até uma sessão terminar sem o card andar, ou até `--max` cards (padrão 10). Se só falta o CI de um PR, espera por ele (até 30 min). Uma sessão que passa de `--session-timeout` minutos (padrão 240) é encerrada. O modelo é o `lead_model` do `harness.yml` (padrão sonnet), e o esforço, o `lead_effort` ou `--effort` (vazio, o do Claude Code); o resumo de cada sessão diz as versões que rodaram, e o comando avisa se o Claude Code é mais velho que o 2.1.354, o primeiro com o Opus 5.6 e o Sonnet 5.6; `--permission-mode` (padrão `auto`); `--dry-run` mostra o card e o pedido. `HARNESS_CLAUDE` aponta outro executável. |
| `harness release-test [<card> --write]` | O teste do release do **modo piloto**: os itens M que ficaram abertos na última verificação dos cards feitos na integração que a estável ainda não tem, agrupados pelo ambiente, e as *Decisões para o dono* dos planos aprovados pelo piloto. Sem card, mostra; com o card de release e `--write`, grava as seções *Teste do release* e *Decisões do piloto* no card, guardando o que o dono já marcou. Com mais itens que o `release_tests` do `harness.yml` (padrão 7), o dono não recebe a lista: o tech lead escreve um roteiro com as principais experiências, e o resto fica listado sem caixa, dizendo o que vai sem teste. A comparação usa a estável do GitHub, não a cópia local. Com item aberto, o release fica **Com você: testar o release**. `--json`. |

Testes: `cd cli && npm test`. O GitHub Actions roda os mesmos testes em cada PR e em cada push na `main`, no Windows e no Linux, com o Node 22 e o 24 ([`.github/workflows/test.yml`](.github/workflows/test.yml)), e compila e testa o app do quadro no Windows.

### O quadro como app (Windows)

A mesma página do `harness web`, numa janela própria, sem abrir o navegador: um executável pequeno em Rust ([`desktop/`](desktop/)) com o WebView2, o motor web que já vem no Windows 11.

- **Ícone na bandeja:** o clique mostra ou esconde a janela. O menu tem *Abrir o quadro*, *Recarregar* (reinicia o servidor, para pegar uma mudança no Harness) e *Sair*. Fechar a janela só a esconde.
- **Uma instância só:** abrir de novo (pelo ícone fixado na barra de tarefas, por exemplo) traz a janela que já está aberta.
- **O servidor é o `harness web --all`**, que o app sobe sem console e encerra ao sair, mesmo se o app cair. Precisa do Node 22 ou mais no `PATH`. O app usa o `cli/bin/harness.js` do repositório em que foi compilado; para outro, defina `HARNESS_CLI`.
- **Lembra** o tamanho e a posição da janela e a última página aberta, em `%LOCALAPPDATA%\Harness\desktop`.
- **Avisos:** com "Ligar avisos" e a janela escondida, o card que chega para você vira um aviso do Windows; o clique abre o app no card.
- **Links:** o do PR abre no navegador; a evidência abre numa janela do app.
- **Memória:** uns 230 MB com o quadro aberto, quase tudo do WebView2.

Para compilar (precisa do Rust) e abrir:

```powershell
cd desktop
cargo build --release
.\target\release\harness-board.exe
```

Com ele aberto, clique com o botão direito no ícone da barra de tarefas e escolha *Fixar na barra de tarefas*.

## Instalar num projeto

Pelo chat, numa sessão aberta na pasta do projeto: "instala o Harness aqui" ou `/install-harness` (precisa do `harness setup` feito uma vez). A skill mostra o que vai criar, instala com o seu sim e já segue para a adoção. Ou no terminal:

```powershell
harness install C:\caminho\do\projeto --dry-run   # mostra o que faria
harness install C:\caminho\do\projeto
```

- Cria os arquivos do `core/` e do `project/` do template, o `.harness/harness.yml` e a linha da pasta dos worktrees no `.gitignore` (no modo silencioso, o bloco do Harness no `.git/info/exclude` e o git próprio da `.harness/`).
- Grava o `.harness/manifest.json` (commite junto): o hash de cada arquivo do core instalado. É por ele que o `update` sabe o que o projeto alterou.
- Registra o projeto em `~/.harness/projects.json`, para o `update --all`.

Depois, abra uma sessão no projeto e rode o `/adopt` (ou peça "adapta o Harness a este projeto"). Fora do Claude Code, passe ao agente o prompt abaixo, que é o mesmo do `.claude/commands/adopt.md`.

### Usar no dia a dia

Você não precisa decorar nada. Em qualquer projeto com o Harness, o agente carrega o [`.harness/guide.md`](template/core/.harness/guide.md) em toda sessão. Por ele, o agente se orienta sozinho, termina toda resposta com o próximo passo e registra o que você decide no chat ("libera o 31", "aprovo o plano do 31"). Quando não souber por onde seguir, digite `/next` ou pergunte "e agora?".

| Comando | Quando usar |
|---|---|
| `/next` | não sabe o que fazer agora, voltou depois de um tempo, primeiro contato |
| `/epic` | começar algo novo, de uma ideia ao projeto inteiro: se o pedido tem mais de um marco, o tech lead propõe a divisão em épicos e qual seguir primeiro; cada épico vira uma spec refinada, com requisitos, riscos e inferências |
| `/breakdown` | quebrar o épico refinado em cards verticais, cobrindo todos os requisitos |
| `/plan-epic` | opcional: planejar e criticar todos os cards de um épico de uma vez, para o dono aprovar em lote e o ciclo depois só implementar; o card cuja dependência ainda não foi mergeada é planejado contra o plano dela e revalidado antes de implementar |
| `/vision` | ver ou mudar a visão do projeto: para quem, o problema, o que é, o que não é e a ordem dos marcos. Opcional, pensada para projeto que nasce com o Harness |
| `/tela` | mudar ou criar uma tela vendo o resultado: o agente mostra a tela rodando, você ajusta na hora, e teste, commit e PR vêm só depois do "ficou bom". Sem plano, crítica nem verificador |
| `/board` | ver o quadro |
| `/cycle` | o tech lead avança tudo o que está liberado e para no que é seu |
| `/adopt` | logo depois de instalar o Harness |
| `/update-harness` | trazer a versão nova do Harness para o projeto |

### Prompt de adoção

> Instalei o Harness neste projeto. Leia `.harness/workflow.md`, `.harness/board/README.md` e os arquivos que têm marcadores `<...>`: `.harness/project.md`, `.harness/harness.yml`, `.harness/architecture.md` e `.harness/adr/README.md`. Explore o código e me proponha o preenchimento: mapa do repo, comandos de **Verificação** e **Formatação** (os mesmos do CI, se houver), **Ambiente da IA**, **Ambiente manual**, **Regras** que o código já segue, **Critérios obrigatórios**, **Arquivos comuns entre trilhas** e os valores do `harness.yml` (branches, limites, dono). Pergunte o que não der para deduzir. Não invente comandos: rode cada um antes de escrever. Se o projeto já tem um `AGENTS.md`/`CLAUDE.md`, mescle sem perder nada. Se ele tem um roadmap, proponha os épicos e os cards a partir dele (o que já foi feito fica como histórico, sem virar card).

## Atualizar os projetos

1. Mude o fluxo **aqui** no Harness (em `template/core/`), não direto num projeto, e commite aqui primeiro (o Harness é um repositório git: o histórico dele é o changelog do fluxo).
2. No projeto, peça "atualiza o Harness" no chat, ou rode `harness update` (`--dry-run` para ver antes; `harness update --all` para todos os projetos registrados).
3. Revise o diff no projeto e commite como `chore(harness): atualiza para <commit>`, com o `.harness/manifest.json`.

O que o `update` faz com cada arquivo:

| Arquivo | O que acontece |
|---|---|
| core que o projeto não alterou | atualizado |
| core alterado no projeto | **mantido**, com aviso: a mudança tem de ir para o Harness. `--force` sobrescreve |
| core que saiu do Harness | removido, se o projeto não o alterou (é assim que um comando renomeado some do projeto) |
| do projeto (`.harness/project.md`, arquitetura...) | nunca sobrescrito; só criado se faltar |
| `.harness/harness.yml` | só ganha as chaves novas, no fim e com a data; nenhum valor seu muda. Num projeto antigo, nasce dos valores da tabela *Parâmetros do fluxo* do `AGENTS.md` e do menor id do quadro |

O `update` para, sem mexer em nada, se algum arquivo que ele mudaria tem mudança sem commit no projeto. O `harness status` avisa quando o core do projeto está atrás do Harness.

**Projeto instalado antes do manifesto** (pelo antigo `install.ps1`): o primeiro `update` atualiza todo o core que difere, marcado como "sem manifesto: confira o diff", remove os arquivos que saíram do core e que são iguais a alguma versão antiga deles no histórico do Harness (como o `/ciclo` e o `/quadro`), e cria o manifesto. Daí em diante vale a tabela acima.

**Projeto que ainda usa `docs/roadmap/`** (versão do Harness anterior ao quadro): o `update` traz o quadro, mas não apaga o roadmap, que é do projeto. Na mesma mudança, peça ao agente para: transformar o que falta fazer em épicos e cards (`docs/board/`), deixar o que já foi feito como histórico (o roadmap antigo vira um arquivo só de leitura, ou é apagado), revisar o `AGENTS.md` (o `harness.yml`, o prefixo `fix/<id>-<slug>`, e os links e menções ao roadmap em *O que é*, no mapa do repo e nos arquivos comuns) e pôr a pasta dos worktrees no `.gitignore`. Faça a migração sem fatia em andamento: uma branch `slice/1.3-...` aberta termina no fluxo antigo antes. Como mexe em mais do que o quadro, a migração vai por PR.

Se uma melhoria nasceu num projeto (por exemplo, uma regra nova no crítico do Deckify), traga-a de volta para o `core/` tirando o que for específico, e mova a parte específica para a seção certa do `.harness/project.md` daquele projeto.

**O que é genérico e o que não é:** se a mudança faz sentido em um projeto que não tem nada a ver (outra linguagem, outro SO), ela vai para o `core/`. Se não, ela vai para o `.harness/project.md` do projeto.

# Próximos passos: segurança, custo e um fluxo mais rápido

Ideias levantadas em 2026-12-08, depois da rodada do modo silencioso, do workspace e dos ajustes do quadro (PRs #24 a #29). São duas partes: o que vale atacar antes, e a ideia do dono de acelerar o fluxo com testes e evidências feitos pelo próprio chat, para depender menos do teste manual e trabalhar mais cards em paralelo. Nada daqui está decidido. A ordem combinada é atacar primeiro a primeira parte e só depois mudar o fluxo.

## O que os números mostram

### O gasto está no plano, não no código

O `harness usage` do Deckify, nas fatias grandes:

| Fatia | Total | Crítica e revisões do plano | Implementação |
|---|---|---|---|
| #119 | 2,0M | cerca de 1,6M (4 críticas, 4 revisões) | 276k |
| #140 | 3,2M | cerca de 2,6M (7 críticas, contando as emendas) | 238k + 133k |
| #121 | 1,9M | cerca de 1,6M (4 críticas, 4 revisões) | 69k |
| #118 | 1,1M | 728k (7 rodadas de crítica) | 197k |

Nessas fatias, uns 80% vão em escrever, criticar e reescrever o plano. As correções com haiku (#137, #138, #155, #157) custaram de 50k a 80k cada: o modelo barato funciona.

O #118 foi a 7 rodadas de crítica, com o limite em 4 (`critique_rounds`). Vale entender se foi o dono que mandou seguir ou se o limite não segurou.

Os nomes dos papéis não batem entre os projetos e as fatias (`critic` e `plan-critic`, `general-purpose (revisão 2)` e `tech lead (revisão 2, general-purpose)`). Por isso, a média do `harness usage` separa coisas iguais.

### O teste manual é grande

Critérios por plano (A automático, I inspeção, M manual):

| Projeto | Exemplos | M por plano |
|---|---|---|
| Deckify | #144 (A18 I14 M16), #158 (A19 I9 M14), 2.2 (A8 I12 M15) | de 4 a 16 |
| Zen-tab-manager | #1 (M5), #2 (M7), #3 (M5) | de 5 a 7 |

Os M do Zen-tab-manager #2 são, na maioria, coisas que um navegador automatizado consegue fazer: a prévia mostra a aba, salvar com tags, URL repetida não duplica, página que não é da web não é salva, Karakeep fora do ar avisa. Só o clique direito (M6 e M7) é mais difícil de automatizar. No Deckify é o contrário: muito do M é hardware (HID++, placa de captura, áudio) e continua sendo do dono.

## Parte 1: o que atacar antes

### 1. CI no repositório do Harness

Os bugs da última semana (o falso "core atrás", a dependência mergeada que continuava bloqueando, o quadro travando no `gh`) foram todos achados pelo dono, usando o quadro. Quase todos eram **duas partes do código calculando a mesma coisa de jeitos diferentes**: o `coreDrift` e o install, a dependência cumprida e a coluna Feito.

A nota de 2026-11-28 deixou o CI de fora porque os minutos do GitHub Actions tinham acabado. Mas o repositório é **público**, e em repositório público os runners padrão não gastam minutos. Vale tentar de novo: `cd cli && npm test` no Windows e no Linux, em cada PR.

Junto, um teste de ponta a ponta que monte um projeto em cada formato (normal, silencioso, workspace e antigo) e confira o quadro, o `install --dry-run`, o `update --dry-run` e o `coreDrift` de cada um. É ali que as divergências aparecem.

### 2. Travas de verdade, com hooks do Claude Code

Hoje as regras mais importantes são só texto no guia, e o agente pode ignorar:

- não mergear PR (`gh pr merge`);
- não dar push forçado nem fazer rebase em branch publicada;
- não editar plano aprovado fora das *Emendas* (o hash já existe para conferir);
- no modo silencioso e no workspace, não commitar a `.harness/` nem os arquivos do Harness no repositório do time.

Um hook `PreToolUse` instalado pelo `harness install` (no `settings.local.json` no modo silencioso, para não aparecer no repositório do time) bloquearia isso antes de acontecer. Nos repositórios da RD é onde mais importa. Também é pré-requisito para qualquer passo de mais autonomia (Parte 2).

### 3. Baixar o custo da crítica

- **Rodada 2 em diante lê só a diferença:** o crítico recebe o que mudou desde a rodada anterior e o que ele mesmo pediu, e não o plano inteiro de novo.
- **Bloqueante e sugestão separados:** só o bloqueante gera uma nova rodada. A sugestão vai como nota para o implementador.
- ~~**O limite segura de verdade**~~: **descartado pelo dono.** As 7 rodadas foram ele liberando, porque ainda havia bloqueante. O `critique_rounds` é só uma trava contra loop, e não um teto para as rodadas.
- **Nomes dos papéis padronizados** no `usage.md` (ou normalizados pelo `harness usage`), para medir antes e depois.

### 4. Menores

- **Migrar o Deckify** para a `.harness/`. É o projeto real mais antigo, ainda está no formato antigo, e é o melhor lugar para testar o que vier.
- **Cache por card no quadro**, pendente desde a nota de 2026-11-28. O travamento da semana era o `gh`, mas com 5 projetos e a tela *Todos os projetos*, o git rodando em cada card é o próximo gargalo.
- **Card em dois repositórios no workspace.** A nota do modo silencioso previa um card com uma branch por repositório (`branches:`), mas entrou só o `repo:`. Fazer quando aparecer um caso real na RD, como o app junto com o pipeline.

## Parte 2: acelerar o fluxo (ideia do dono)

A ideia: o próprio chat testa e mostra evidências, para o fluxo não depender 100% do teste do dono. Com isso, dá para trabalhar mais cards em paralelo e entregar mais rápido.

### Por que faz sentido

A **trilha só é liberada no merge**, inclusive enquanto o card espera o teste e o merge do dono (`workflow/slice.md`, *Trilhas em paralelo*). Hoje o limite de trilhas é, na prática, o limite do que o dono consegue testar. Aumentar `tracks` sem mudar isso só empilha cards em *Com você: teste*. Encurtar o teste do dono é o que de fato libera trilha.

Ao mesmo tempo, o gasto de hoje está em discutir o plano (4 a 7 rodadas de crítica), e não em provar que funciona. Mover parte desse orçamento da crítica para a evidência é provavelmente uma troca melhor: um print do botão funcionando convence mais que a terceira crítica sobre o texto do critério.

### Como seria

**Um tipo novo de critério, o E (evidência),** entre o A e o M:

- **A (automático):** comando e resultado esperado. Como hoje.
- **E (evidência):** um passo de uso real que a IA consegue fazer no ambiente do projeto: navegador automatizado, simulador do iOS (a skill `ios-mac` já faz isso para o App RD), app rodando com computer use, chamada a um serviço de teste. O **verificador**, em contexto limpo, executa e grava a evidência na pasta da fatia (`evidence/E1.png`, um log, um GIF curto), com o commit testado e os passos para reproduzir.
- **M (manual):** só o que a IA de fato não alcança: hardware físico, sensação de uso, conta ou ambiente real da empresa.

**O dono passa de quem executa para quem confere.** No quadro, a aba da verificação mostra cada E com a evidência ao lado. O dono olha, aprova ou aponta o que está errado (vira item em *Para o agente*, como hoje). Conferir um print leva segundos; montar o ambiente e executar leva minutos.

**O ambiente da IA no `project.md`.** Ao lado do *Ambiente manual*, uma seção *Ambiente da IA*: como subir o app num worktree, em que porta, com que dados de teste, e o que a IA não consegue fazer ali. O crítico passa a cobrar: "isto é M mesmo, ou dá para ser E?".

**A trilha separada da fila do dono.** Com o teste mais curto, dá para rever a regra: o card com toda a evidência pronta, esperando só o merge, deixa de ocupar trilha, e um limite próprio (`owner_queue`) segura quantos cards podem esperar o dono ao mesmo tempo.

### O que não faz sentido, ou precisa de cuidado

- **Tirar o dono do teste por inteiro.** O hardware do Deckify, a sensação de uso e o ambiente real da empresa continuam sendo M. O merge continua sendo do dono. A meta é o dono executar só o que só ele pode, e conferir o resto.
- **Evidência feita por quem implementou.** Quem escreveu o código tende a mostrar o caminho que funciona. A evidência é do verificador, em contexto limpo, como a verificação de hoje. E ela registra o commit testado: o erro clássico é o print do build errado.
- **A IA marcar a checklist do dono.** Evidência não é aprovação. A checklist continua sendo do dono, só que mais curta.
- **Paralelo sem ambiente isolado.** Duas trilhas não podem usar o mesmo simulador, o mesmo Metro na porta 8081 ou o mesmo perfil do navegador ao mesmo tempo. Antes de subir `tracks`, cada worktree precisa subir o próprio ambiente, ou a evidência entra numa fila.
- **Mais paralelo só move o gargalo.** Com mais cards ao mesmo tempo, o dono também aprova mais planos e revisa mais PRs. Se a fila de *Com você: plano* e *Com você: merge* crescer, o ganho some. Junto com a evidência, vale pensar em planos com menos *Decisões para o dono* e na caixa de *Todos os projetos* como a fila única do dono.
- **Custo.** Print e navegador automatizado gastam tokens. Só fecha a conta se a crítica ficar mais barata ao mesmo tempo (Parte 1, item 3).
- **Conflitos.** Mais trilhas, mais merges da integração na branch de quem chega depois, e cada merge que mexe em algo citado por um critério pede uma verificação nova, agora com evidência nova. O campo *Trilha* do plano já cuida disso, mas o custo da reverificação cresce.

### O CI do projeto também é evidência

Os critérios A rodando no CI do PR (no repositório do projeto, não só no do Harness) são a evidência mais barata e mais confiável que existe: não depende de confiar no chat. Onde o projeto tem CI, o verificador pode citar o check verde do PR em vez de só a própria execução.

### Por onde começar, quando for a hora

1. Um projeto onde a evidência rende mais: o Zen-tab-manager (navegador) ou o App RD (simulador do iOS pela `ios-mac`).
2. O tipo E no modelo do plano, no crítico e no verificador, e a pasta `evidence/` na fatia.
3. A seção *Ambiente da IA* no `project.md` desse projeto.
4. A evidência na aba da verificação do quadro.
5. Medir numa ou duas fatias: quantos M viraram E, quanto tempo o dono gastou conferindo e quanto custou em tokens.
6. Só então mexer na regra da trilha e no `tracks`.

A Parte 1 prepara o terreno: as travas deixam o agente andar mais sozinho com segurança, a crítica mais barata paga a evidência, e o CI é a primeira evidência que não depende do chat.

## Andamento

- **1. CI no repositório do Harness:** o GitHub Actions roda `npm test` em cada PR e em cada push na `main`, no Windows e no Linux, com o Node 22 (o mínimo do `engines`) e o 24. O clone é completo, porque o install lê o histórico do Harness para achar os arquivos que saíram do core. Antes de subir, os testes rodaram como num runner novo: sem identidade do git, sem o `gh` autenticado e com a pasta do usuário vazia. Um teste falhou ali: o do modo silencioso esperava o primeiro commit da `.harness/`, que precisa da identidade do git. O install já trata esse caso (cria o repositório e diz para configurar), então só o teste mudou, e agora usa uma identidade só dele (`test/git-identity.js`). Depois, o teste de ponta a ponta (`test/e2e.test.js`): pela CLI e com o template de verdade, um projeto em cada formato, e em cada um o `config`, o `status`, o `update --dry-run`, o `next` e a trava têm de concordar (instalado agora, nada a fazer, nenhum aviso falso, a trava ligada). O formato antigo é instalado pelo próprio Harness do #23 (`git archive` do commit, por isso o clone completo) e levado ao formato novo pelo `harness update`. Conferido que o teste pega o bug do #29: com a correção desfeita, o silencioso e o workspace falham.
- **2. Travas com hooks:** o comando `harness guard`, que o install grava como hook `PreToolUse` do Claude Code (no `settings.json`; no modo silencioso, no `settings.local.json`), para o terminal (Bash e PowerShell) e as edições (Edit e Write). Nos projetos que já existem, o `harness update` acrescenta o hook ao settings sem mexer no resto. Ele recusa:
  - o merge do PR (`gh pr merge`, e a API de merge pelo `gh api`);
  - o push forçado (`-f`, `--force`, `--force-with-lease`, refspec com `+`) e o rebase (`git rebase`, `git pull --rebase`). Terminar um rebase em andamento continua valendo;
  - no plano aprovado, a mudança fora das *Emendas* (pelo hash da Aprovação) e a linha Aprovação alterada;
  - aprovar à mão: o `Status: Aprovado` e o "aprovado por" na emenda são só do `harness approve`;
  - no modo silencioso, o `git add --force` e o commit com arquivo do Harness no índice. A `.harness/`, com git próprio, entra no índice como uma entrada só, `.harness`.
  
  O comando é lido em pedaços (`&&`, `;`, `|`, aspas, `cd`, `git -C`, `bash -c`), então `echo "gh pr merge"` ou uma mensagem de commit com "rebase" passam. A recusa sai no formato do Claude Code (`permissionDecision: deny`), e o motivo começa com "Trava do Harness" e diz o caminho certo. O guia pede ao agente para não contornar. Erro dentro do guard não bloqueia (a chamada segue). Leva uns 400 ms por chamada, pelo atalho do npm.
  
  Não é caixa de areia: o agente ainda pode editar o plano com um comando de terminal, ou rodar o `harness approve` sem as palavras do dono. É o corrimão que pega o engano comum. Testado chamando o `harness guard` do Git Bash e do PowerShell como o hook chama, e numa sessão de verdade do Claude Code (app desktop, projeto de teste): o `git push --force` e o Edit no plano aprovado foram recusados com a mensagem da trava, e a sessão registrou a mudança como Emenda.
- **3. Crítica mais barata:** no Deckify, o 118 gastou 7 rodadas de crítica de uns 100 mil tokens cada (o implementador, 134 mil), e as rodadas finais custam quase o mesmo que a primeira. Depois da primeira rodada vem uma cauda de 1 bloqueante por rodada, e esses bloqueantes quase sempre nascem do conserto da rodada anterior: conserto só no *Desenho*, sem critério que o confira (118 r3, 2.1a r4 e r5); a mesma regra escrita de três jeitos (118 r5); uma recomendação adotada que quebrou outra parte (118 r6). Cada rodada também traz de 5 a 15 recomendações novas, sobre o plano inteiro. O que mudou:
  - **Revisar o plano** (`workflow/slice.md`): conserto completo (*Desenho* e critério, passos M e *Inferências* juntos), uma regra escrita igual em todos os lugares, recomendação só quando vale uma rodada a mais, e conferir antes de chamar o crítico.
  - **Respostas às críticas** (antes *Respostas às perguntas das críticas*): uma linha por bloqueante, recomendação e pergunta, com as seções e os ids que mudaram. É o mapa da rodada seguinte.
  - **O crítico da rodada 2 em diante** relê o plano e as críticas, mas o código, os ADRs e o `project.md` só onde o plano mudou. Confere cada conserto por inteiro e só recomenda sobre o que mudou.
  - **O limite** ficou como está, e o texto diz que é trava contra loop: o dono libera mais rodadas enquanto houver bloqueante.

  Falta medir: comparar no `harness usage` os próximos planos do Deckify com os de antes (tokens por rodada e rodadas por plano).
- **3. Nomes dos papéis:** o `harness usage` soma o papel anotado de qualquer jeito ("critic", "general-purpose (revisão 3)", "tech lead (plano, general-purpose)") num de quatro: `plano`, `plan-critic`, `slice-implementer` e `plan-verifier`, com o modelo quando a linha diz um. O `--add` já grava o nome padronizado, e o resumo mostra chamadas por fatia e tokens por chamada. Com isso apareceu o maior custo, que estava espalhado em 30 nomes: **escrever e revisar o plano**. No Deckify, são 1,17 milhão de tokens por fatia (4,8 chamadas de uns 247 mil), contra 640 mil da crítica (4,4 de uns 145 mil) e 290 mil do implementador. Cada revisão relê tudo de novo. A *Revisar o plano* da crítica mais barata já ajuda (menos rodadas, menos revisões), mas a revisão em si é o próximo alvo de custo.
- **4. Cache por card no quadro:** medido antes, quase todo o tempo de carga é abrir processos do git (uns 50 ms cada no Windows); ler os arquivos dos cards custa pouco. Duas mudanças: a lista de worktrees é pedida uma vez só (antes, duas), e o que se lê de uma branch sem worktree (a pasta da fatia e o estado dela) fica guardado pelo commit da ponta, que não fica velho: um commit novo é outra chave. Num projeto normal, a carga caiu de 3 para 2 processos (de uns 150 ms para uns 90 ms); um card com branch e sem worktree, que custava uns 7 processos a cada carga da página, passa a custar zero depois da primeira.
- **4. Card em dois repositórios no workspace:** o card aceita a lista (`repo: [app, pipeline]`). Ele tem um plano só, e em cada repositório a mesma branch, um worktree e um PR. A coluna soma os PRs: feito só com todos mergeados, fechado sem merge em algum é decisão do dono, um repositório ainda sem PR é trabalho do agente, e senão fica no merge. O `harness prune` limpa cada repositório quando o PR dele é mergeado, o `baseline` e o `regression` rodam a Verificação de cada repositório no worktree dele (`baseline-<repo>.md`), e a página do card mostra os repositórios e um PR por linha. Dois cards com `depende` continuam sendo o caminho padrão; a lista é para quando os dois lados só funcionam juntos.
- **Parte 2, passos 2 a 4: o critério E.** Piloto: o workspace CI-CD (`app-test`), a partir do card #13 (*App builda e abre com pnpm no iOS e no Android*), cujo M de build e abertura no iOS vira E. O App oficial fica de fora.
  - **No plano:** a subseção *E: Evidência*, entre a I e a M, com *Passos*, *Esperado* e *Evidência* (print, log ou gif). O `harness check-plan` cobra os três. O M passa a ser só o que a IA não alcança.
  - **O verificador** executa cada E no *Ambiente da IA*, grava a prova em `evidence/rN/` (uma pasta por rodada, do commit verificado), abre a prova e compara com o *Esperado*. E que falha reprova; ambiente fora do ar ou ocupado por outra trilha é NÃO VERIFICADO. O item vai para a checklist do dono para conferir, e só o dono marca.
  - **O crítico** cobra M que daria para ser E e E que o *Ambiente da IA* não sustenta. Sem a seção preenchida, não há E.
  - **O `project.md`** ganha a seção *Ambiente da IA* no modelo. No CI-CD, ela descreve o iOS pela `ios-mac` (print com `mac sim shot`, navegação só por deep link, um verificador por vez no Mac) e deixa como M o Android, o GitLab e o Maestro.
  - **No quadro:** a checklist mostra cada E com o print ao lado (e o log como link), servido da pasta `evidence/` da fatia, no worktree ou na branch.

  Falta o passo 5: medir no #13 quantos M viraram E, quanto tempo o dono gastou conferindo e quanto custou em tokens. Só depois mexer na regra da trilha.

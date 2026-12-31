# Fluxo de uma fatia

<!-- Arquivo do Harness (genérico). Não edite aqui: mude no Harness e atualize com `harness update`. O que é do projeto fica no project.md. -->

Parte do [fluxo de trabalho](../workflow.md): o caminho de um card de fatia, da branch ao merge, quando pular plano e crítica, o spike e as trilhas em paralelo. Estrutura de pastas e o porquê em [`plans/README.md`](../plans/README.md).

1. **Branch e worktree.** A partir da integração **atualizada**, crie `slice/<id>-<slug>` (o `id` e o `slug` do card) num worktree próprio, na pasta dos worktrees (`worktrees_dir` do `harness.yml`). Spike, plano, crítica, código e verificação vão todos nela.
2. **Spike (opcional).** Só quando o desenho depende de algo que só se descobre rodando. Ver [Spike](#spike).
3. **Plano.** `.harness/plans/<id>-<slug>/plan.md`, a partir de [`plans/_template.md`](../plans/_template.md) e do card. O `plan-author` escreve (o tech lead o chama, com o card e o worktree); o que só o dono pode decidir vai em *Decisões para o dono* (ou, se travar o desenho, em `pendencias.md` antes de seguir), e tudo o que ele assumiu sem o dono dizer vai em *Inferências*, com a base e o que muda se estiver errado. O *Onde ler* aponta os trechos de código que os subagentes precisam, com arquivo e símbolo. Todo critério de aceite tem id e tipo:
   - **A (automático):** comando exato + resultado esperado; o verificador executa.
   - **I (inspeção):** onde olhar no código; o verificador lê e cita `arquivo:linha`.
   - **E (evidência):** um uso real que a IA consegue fazer no **Ambiente da IA** do `project.md` (abrir o app, clicar, ver a tela). O verificador executa e grava a prova (print, log ou GIF) em `evidence/` na pasta da fatia; o dono confere a prova em vez de executar.
   - **M (manual):** o que a IA não alcança (ver **Ambiente manual** no `project.md`): hardware físico, sensação de uso, conta ou ambiente real. Vira checklist do dono, que tem de dar para seguir sem abrir o chat, com setup, passos e resultado esperado (formato e exemplo no [modelo](../plans/_template.md)).
4. **Crítica, em rodadas.** `plan-critic` escreve `critique-r1.md`. Os bloqueantes são resolvidos no plano, que sobe de revisão (`Em crítica (revisão 2)`), e a crítica roda de novo num arquivo novo (`critique-r2.md`...) até o veredito ser `APROVADO` ou `APROVADO COM RESSALVAS`, ou até o limite de rodadas. O limite é uma trava contra loop, não um teto: ao chegar nele, o impasse vai para o dono, que libera mais rodadas enquanto houver bloqueante de verdade. Nenhuma crítica é sobrescrita. Ver [Revisar o plano](#revisar-o-plano).
5. **Aprovação.** Com você: plano. O dono lê *Decisões para o dono* e *Inferências* e aprova: o `Status` vira `Aprovado (AAAA-MM-DD)` e a linha *Aprovação* guarda a data e o **hash** do plano (`harness approve` ou o botão da página). **A partir daqui os critérios e o card estão congelados**, e o hash prova isso: se o plano mudar fora das *Emendas*, o `harness status`, a página e o `harness check-plan` acusam. Mudança só como *Emenda* no fim do plano, aprovada pelo dono (e, se mudar critério, com a crítica da emenda em `critique-eX-rN.md`). No card, depois da aprovação, só a `coluna` (e o `ticket`) muda.
6. **Implementação.** Quando houver trilha livre e a fila do dono estiver abaixo do limite. O status passa a `Em implementação` e, ao terminar, `Implementado`. Passos pequenos; ao fim de cada um: formatação, verificação padrão verde, um commit.
7. **Verificação, em rodadas.** `plan-verifier`, em contexto limpo, escreve `verification-r1.md`. Se sair `REPROVADO`: corrige e roda um verificador **novo**, que escreve `verification-r2.md` sem ler as anteriores. Nenhuma verificação é sobrescrita.
8. **PR.** Com a verificação `APROVADO`, o tech lead marca o card como feito (na branch), dá push e abre o PR para a integração.
9. **Teste e merge.** Com você: teste. O dono confere a prova de cada item E, executa os itens M e marca a checklist na última verificação (a `APROVADO`); o tech lead commita e dá push. Com você: merge. O dono revisa e faz o merge. Se o teste achar um problema, ele vira item em *Para o agente*: o implementador corrige, um verificador novo escreve uma nova verificação, e a checklist recomeça nela. Passo que o dono não conseguiu seguir sozinho também vira item: se só a instrução está errada, o tech lead a corrige por *Emenda*, um verificador novo gera a checklist, e o dono refaz só os itens que mudaram, porque o código é o mesmo.

**Quando pular plano e crítica:** correção de poucas linhas, docs, ajuste de lint/format. Nesses casos o card é `tipo: correcao` (branch `fix/<id>-<slug>`): o implementador trabalha a partir do card, e basta a verificação padrão. Na dúvida (adiciona funcionalidade pública, toca mais de um módulo, mexe em segurança), é fatia.

**Card pequeno:** uma fatia curta, que cobre no máximo um requisito e não toca dado do usuário, segurança, contrato com outro sistema nem pede escolha do dono, também vai sem plano nem crítica. Quem decide é uma regra fixa, o `harness risk <card>`, que o tech lead roda ao puxar e que grava `tamanho: pequeno` ou `normal` no card; preenchido à mão, o campo manda. O implementador trabalha a partir do card, e o `plan-verifier` confere o que o *O que entrega* promete, com a checklist manual do dono como numa fatia.

**Tela:** o que se julga olhando (visual, arranjo, uma tela nova) vai pelo `/tela`: o dono vê e ajusta numa sessão com o agente, e só depois do "ficou bom" vêm a verificação padrão e o PR. O card é `tipo: correcao` com `tags: [tela]`, de qualquer tamanho; o ciclo não o pega. Se a tela depende de dado ou regra nova, a tela vem primeiro, e o resto vira uma fatia que parte dela pronta: o plano cita a tela aprovada em vez de descrever o visual.

**Fora do Claude Code** (Codex etc.): o quadro e o fluxo são só arquivos e git, então qualquer agente faz o papel de tech lead seguindo esta página. Para crítico e verificador, abra uma sessão **nova** e passe como prompt o corpo do arquivo do agente (`.claude/agents/*.md`, sem o cabeçalho), junto com o caminho do plano e do worktree: `harness prompt <agente> "Plano: <caminho>. Worktree: <caminho>"` imprime o texto pronto. Sessão nova = sem contexto, que é o objetivo. Os comandos (`/cycle`, `/next`...) também são arquivos: veja *Em outro agente* no [`guide.md`](../guide.md).

## Revisar o plano

Quase todo bloqueante depois da primeira rodada nasce do conserto da rodada anterior: um conserto que ficou só no *Desenho*, uma regra que mudou num lugar e não nos outros, uma recomendação adotada que quebrou outra parte. Cada rodada custa quase o mesmo que a primeira, então o `plan-author` revisa para não abrir bloqueante novo:

- **Conserto completo.** Todo bloqueante resolvido aparece no *Desenho* **e** num critério que o confere (o verificador não inventa critério). Se muda o que o dono vê, os passos M mudam junto. Se assume algo novo, ganha uma linha em *Inferências*.
- **Uma regra, um texto.** Antes de mudar uma regra, busque no plano todos os lugares que a descrevem (*Desenho*, critérios, comentários de código citados, *Inferências*) e mude todos, com as mesmas palavras.
- **Recomendação não é obrigação.** Adote a pequena e local. A que muda o desenho entra só se valer uma rodada a mais, e com o mesmo cuidado de um bloqueante; senão fica de fora, com o porquê.
- **Diga o que mudou.** Em *Respostas às críticas*, uma linha por bloqueante, recomendação e pergunta, com as seções e os ids que mudaram. O crítico da rodada seguinte usa isso como mapa.
- **Confira antes de chamar o crítico.** Releia as partes que mudaram contra os critérios e as *Inferências*: a contradição que você acha agora custa uma rodada a menos.

## Spike

Quando o desenho depende de um comportamento que a documentação não responde (como uma lib, o SO, um hardware ou um serviço externo se comporta de verdade), descubra rodando antes de planejar em cima de um palpite.

- **Pergunta primeiro.** Escreva as perguntas que o spike responde (no ADR ou no rascunho do plano). Sem pergunta, não é spike, é implementação adiantada.
- **Programa descartável** em `.harness/plans/<id>-<slug>/spike/`, fora do build e da **Verificação** do projeto (se a ferramenta de build pegaria a pasta sozinha, exclua-a). Logs e artefatos de build ficam fora do git.
- **Resultado em `spike.md`**, na pasta da fatia: data, ambiente, cada pergunta com a resposta e a evidência (trechos de log, números), e o que isso muda no plano ou no ADR.
- **Spike não vira código da fatia.** O que se aproveitar é reescrito pelos passos do plano, com teste. O plano e o ADR citam o `spike.md`; o crítico o lê como evidência.
- Spike que precisa rodar no **Ambiente manual** é do dono: vira item em *Para o dono*, com o programa pronto e o que observar.

## Trilhas em paralelo

Uma **trilha** é um card com o **agente implementando**: uma fatia com `Status: Em implementação` ou `Implementado`, ou uma correção com branch, até a verificação passar. Quando o card passa a esperar o teste ou o merge do dono, ele sai da trilha e entra na **fila do dono** (`owner_queue` do `harness.yml`): esperar você não ocupa o agente. Com a fila cheia, o agente não começa outra implementação, para o que espera você não crescer sem fim. Planejar não ocupa trilha, mas tem o seu próprio limite (**planos abertos**).

- **Só cards independentes ocupam trilhas ao mesmo tempo.** Dois cards implementam juntos quando não mexem nos mesmos módulos nem nas mesmas pastas de código. Se uma fatia aprovada conflita com uma que está implementando ou esperando o teste ou o merge do dono, ela espera a outra ser mergeada: a fila do dono libera a trilha, não o código.
- **Todas saem da integração**, nunca uma da outra, e cada uma no seu worktree.
- **O plano declara a trilha** (campo **Trilha**): com quais cards pode implementar junto, com quais conflita, quais arquivos tocam em comum (índices, docs compartilhados, arquivos gerados; o `project.md` lista os de sempre) e o que muda se outro chegar antes à integração. O crítico cobra isso, com a lista de cards abertos que o tech lead passa a ele.
- **Quem chega depois se atualiza** (passo 3.3 do [ciclo](cycle.md#cada-volta)): a branch traz a integração por **merge** (nunca rebase), resolve os arquivos comuns, regenera o que for gerado e roda a **Verificação** de novo. Se o merge mexeu em algo que um critério cita, roda uma nova rodada de verificação.

## Planejar o épico de uma vez

O fluxo de sempre planeja cada card quando ele sai do Start, contra o código daquele momento. O `/plan-epic` é a alternativa, **opcional**: o dono reserva um tempo, o tech lead planeja e critica todos os cards de um épico de uma vez, o dono aprova em lote, e depois o `/cycle` só implementa, verifica e chama para testar.

- **Na ordem das dependências.** Primeiro os cards que não dependem de ninguém do épico; cada camada começa quando os planos de que ela depende passaram pelo crítico.
- **Contrato.** Card cuja dependência ainda não foi mergeada é planejado contra o **plano** dela, não contra o código: o plano ganha a linha *Contrato*, usa só o que o plano da dependência promete, com os mesmos nomes, e registra cada uso em *Inferências*. O crítico confere esse contrato.
- **Um autor por camada.** O mesmo `plan-author` escreve os planos de uma camada um depois do outro e reaproveita o que já leu do épico e do código. A camada seguinte, ou o próximo plano quando o contexto dele passa de 250 mil tokens, começa com um autor novo, que recebe os planos das dependências: o contexto de um autor só cresce, e cada chamada relê tudo.
- **Plano aprovado espera a dependência.** Com a dependência ainda aberta, o card fica em **Bloqueado** ("plano aprovado; espera #21"), mesmo com o plano aprovado. Quando ela é mergeada, ele vai para a trilha.
- **Revalidação antes de implementar.** O que foi mergeado pode não ser exatamente o que o plano da dependência prometia (uma emenda, um desvio do implementador). Antes de implementar um plano com *Contrato*, o `plan-critic` confere só isso e escreve `revalidation-rN.md`: `VALE` segue; `NÃO VALE` vira *Emenda*. É o preço de planejar antes, e é pequeno: ele lê só o que o plano usa da dependência.

# <nome do projeto>: o que é deste projeto

Instruções para qualquer agente de IA (Claude, Codex...) e para humanos trabalhando no **<nome do projeto>**. **Leia isto, [`.harness/workflow.md`](workflow.md) e [`.harness/architecture.md`](architecture.md) antes de escrever código.**

Ao começar, siga o [`.harness/guide.md`](guide.md): ele diz como orientar o dono e quais comandos existem. O fluxo de trabalho (quadro de cards, tech lead, plano → crítica → implementação → verificação, branches, PR, definição de pronto) é o do Harness e está em [`.harness/workflow.md`](workflow.md). Este arquivo guarda só o que é **deste projeto**. Os agentes em `.claude/agents/` procuram as seções abaixo pelo nome: não as renomeie.

## O que é

<1 parágrafo: o que o projeto faz, para quem, as peças principais e a stack.> Decisões em [`.harness/adr/`](adr/), trabalho no [quadro](board/README.md).

## Mapa do repo

```
<pasta>             <o que mora nela>
.harness/           tudo do Harness: este arquivo, o fluxo, a arquitetura, os ADRs, o quadro e os planos
.harness/board/     o quadro: cards/<id>-<slug>.md e epics/<slug>.md
.harness/plans/     um plano por fatia: plan.md, critique-rN.md, verification-rN.md (e spike.md, pendencias.md, se houver)
.harness/harness.yml  branches e limites do fluxo (trilhas, planos abertos, rodadas)
.claude/agents/     subagentes do fluxo: plan-critic, slice-implementer, plan-verifier
.claude/commands/   /next, /board, /cycle, /adopt e /update-harness (ver .harness/guide.md)
```

## Regras

Regras do projeto, além dos princípios do [`.harness/workflow.md`](workflow.md). Numeradas, para o plano e a crítica poderem citá-las ("regra 3").

1. <regra de arquitetura. Ex.: "Módulos não dependem uns dos outros.">
2. <regra de erro. Ex.: "Sem `unwrap`/`panic` fora de teste: erro vira `Result`.">
3. <regra de código perigoso/plataforma. Ex.: "Acesso ao SO só na camada `x`.">
4. <regra de documentação. Ex.: "Toda função pública tem doc comment.">

## Verificação

Rode antes de dizer que terminou. O CI roda exatamente isto. O implementador roda a cada passo e o verificador, no fim.

```sh
<comando de formatação em modo check>
<comando de lint com avisos como erro>
<comando de testes>
<outros: build, doc, testes de outra linguagem...>
```

<Requisitos de ambiente, se houver. Ex.: "exige Node 22+".>

## Formatação

Corrige a formatação antes de cada commit:

```sh
<comando de formatação que escreve>
```

## Ambiente da IA

Onde e como o verificador executa os critérios **E**: o que a IA usa como o dono usaria e prova com um print, um log ou um GIF. Sem esta seção preenchida não há critério E, e o que o dono vê é M.

- <Como subir o app num worktree: comando, porta, dados de teste. Ex.: "`npm run dev -- --port 5180` na pasta da fatia".>
- <Como gerar cada tipo de prova. Ex.: "print com `npx playwright screenshot http://localhost:5180 evidence/r1/E1.png`".>
- <O que a IA não alcança aqui (fica M). Ex.: "o hardware X", "a conta real da empresa".>
- <Se duas trilhas podem usar o ambiente ao mesmo tempo. Ex.: "um simulador só: um verificador por vez".>

## Ver a tela

O jeito mais rápido de ver uma mudança de tela, usado pelo `/tela`:

- <Comando que sobe a tela com recarga automática e o endereço. Ex.: "`npm run dev`, em `http://localhost:5173`". Projeto sem tela: apague esta seção.>
- <De onde vêm os dados de exemplo e como tirar o print.>

## Ambiente manual

Onde e como o dono executa os critérios **M** (o que a IA não consegue ver):

- <Ex.: "Windows 11, com o app rodando elevado", "navegador real no celular", "dispositivo físico X".>
- <Preparação padrão. Ex.: "saia da instância do dia a dia antes de testar o build da branch".>
- <O que toda checklist precisa saber e não muda entre fatias. Ex.: em qual terminal os comandos rodam, onde ficam a configuração e os logs, como abrir a ferramenta de teste.>

## Critérios obrigatórios

O autor do plano inclui, e o crítico cobra, estes critérios sempre que a fatia se encaixar:

- <Ex.: "Fatia que muda a API pública → critério de atualizar a documentação da API e o fixture de referência.">
- <Ex.: "Fatia que instala hook/recurso global → critério de que desligar o módulo o remove de verdade.">
- Fatia com decisão de arquitetura nova → ADR em `.harness/adr/` com critério I conferindo que está `Aceito` e no índice.

## Arquivos comuns entre trilhas

Arquivos que toda fatia costuma tocar e que o campo **Trilha** do plano tem de citar. As branches e os limites do fluxo (trilhas, planos abertos, rodadas) ficam no [`harness.yml`](harness.yml).

- <Ex.: `.harness/architecture.md`, o índice de ADRs, este `project.md`, arquivos gerados e como regenerá-los.>

## Definição de pronto (extras do projeto)

Além da [definição de pronto do workflow](workflow.md#definição-de-pronto):

- [ ] <Ex.: "Todo campo de ação nova tem doc comment.">

## Idioma e estilo

- Código, identificadores, mensagens de erro e logs em **<idioma>**.
- Comentários, docs, ADRs e commits em **<idioma>**.
- Formatação: <formatador padrão>.

---
name: install-harness
description: Instala o Harness no projeto atual, ou diz que ele já está instalado. O Harness é o fluxo de trabalho com agentes do dono, com quadro de cards, plano, crítica, implementação e verificação. Use quando o usuário pedir para instalar, colocar ou começar a usar o Harness num projeto, ou digitar /install-harness.
---

# Instalar o Harness

Esta skill é da máquina, não do projeto: ela existe para o projeto que ainda não tem o Harness. Gravada pelo `harness setup`; não edite aqui, mude no repositório do Harness (`home/.claude/skills/install-harness/`) e rode `harness setup` de novo.

1. **Repositório.** Rode `git rev-parse --show-toplevel`. Se a pasta não for um repositório git, pergunte se pode criar um (`git init`) e pare até o sim.
2. **Já instalado?** Se existe `.harness/manifest.json`, `.harness/workflow.md` ou, no formato antigo, `docs/workflow.md`, diga que o Harness já está aqui. Ofereça o `/next`, para saber onde o projeto está, e o `/update-harness`, se o `harness status` avisar que o core está atrás. Pare.
3. **CLI.** Rode `harness --help`. Se o comando não existir, explique que a instalação usa a CLI do repositório do Harness. Ela é instalada uma vez por máquina, com `npm link` na pasta `cli/` desse repositório. Ofereça rodar, se o dono disser onde o repositório está. Pare até ele responder.
4. **O repositório é de quem?** Pergunte, se o dono não disse: o repositório é dele, ou é de um time onde o Harness não pode aparecer? No segundo caso, a instalação é no **modo silencioso**: acrescente `--silent` aos comandos abaixo. Nada do Harness entra no git do projeto, e a `.harness/` ganha um git próprio, só nesta máquina.
   - Se a pasta **não é** um repositório, mas tem repositórios dentro (uma pasta com os repositórios de uma frente de trabalho), a instalação é um **workspace**: `--workspace` no lugar de `--silent`. Um quadro só cuida de todos, e os repositórios ficam intocados. O comando lista as subpastas que são repositórios; para escolher, `--repos a,b`. Pule o passo 1 nesse caso.
5. **Prévia.** Rode `harness install --dry-run` e mostre em poucas linhas o que será criado. Se o projeto já tem `AGENTS.md` ou `CLAUDE.md`, diga que eles são mantidos e que a adoção mescla o conteúdo.
6. **Instalar.** Com o sim do dono, rode `harness install` (com `--silent`, se for o caso).
7. **Adotar.** Siga o `.claude/commands/adopt.md` que acabou de ser instalado (leia o arquivo: o `/adopt` pode não aparecer na lista até a próxima sessão). A adoção termina com o commit da instalação junto.
8. Termine com o próximo passo, como manda o `.harness/guide.md` recém-instalado: em geral, contar o primeiro trabalho para virar épicos e cards.

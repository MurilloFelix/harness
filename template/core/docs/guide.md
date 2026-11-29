# Guia do Harness

<!-- Arquivo do Harness (genérico), carregado em toda sessão pelo CLAUDE.md. Não edite aqui: mude no Harness e atualize com `harness update`. -->

Este projeto segue o Harness: o trabalho é um quadro de cards (`docs/board/`), e cada card passa por plano, crítica, implementação e verificação, parando no que é do dono. O fluxo está em [`workflow.md`](workflow.md), um índice curto, e em `docs/workflow/`, um arquivo por assunto; leia só o que o passo pede, quando for trabalhar nele.

## Sempre

1. **Oriente o dono.** No começo da sessão, ou quando o dono não souber por onde seguir, rode o `/next` e diga em poucas linhas onde o projeto está e o que fazer agora. Ele pode estar voltando depois de semanas ou nunca ter usado o Harness.
2. **Termine com o próximo passo.** Toda resposta acaba dizendo o que vem agora: o que é do dono (o que fazer, em palavras simples) ou o que você faz em seguida.
3. **O dono fala pelo chat.** Ele não precisa saber comandos nem abrir arquivos. Quando ele decide algo que é dele ("libera o 31", "aprovo o plano do 31", "na pergunta 2, a B"), registre no arquivo certo, como manda [`workflow/owner.md`](workflow/owner.md). Só com palavras explícitas: na dúvida, pergunte. Para liberar e aprovar, use `harness move` e `harness approve`: a aprovação sai com o hash que congela o plano. Se ele preferir botões, ofereça a página do quadro (`harness web`).
4. **Erro conhecido primeiro.** Antes de investigar um erro, procure na memória de erros, que é a mesma para todos os projetos desta máquina: `harness issues search <trechos da mensagem>`. Resolveu algo que exigiu investigação? Registre com `harness issues add`.
5. **A CLI é atalho, não requisito.** Com o `harness` instalado, use-o (`harness next`, `harness status`, `harness check-plan`, `harness round`, `harness prune`). Sem ele, faça o mesmo pelas regras dos documentos. O fluxo nunca para por falta dela.

## Comandos

O dono pode usar estes comandos ou pedir a mesma coisa com as próprias palavras.

| Comando | Quando usar | Em palavras |
|---|---|---|
| `/next` | não sabe o que fazer agora | "e agora?", "onde a gente parou?" |
| `/spec` | começar algo novo (uma ideia ou o projeto inteiro): vira um ou mais épicos | "quero fazer X" |
| `/vision` | ver ou mudar a visão do projeto (opcional) | "mostra a visão", "o escopo cresceu" |
| `/breakdown` | quebrar o épico refinado em cards | "quebra em cards" |
| `/board` | ver o quadro | "mostra o quadro" |
| `/cycle` | o tech lead avança tudo o que está liberado | "segue", "libera o 31 e segue" |
| `/adopt` | logo depois de instalar o Harness | "adapta o Harness a este projeto" |
| `/update-harness` | trazer a versão nova do Harness | "atualiza o Harness" |

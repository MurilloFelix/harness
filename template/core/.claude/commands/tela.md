---
description: Muda ou cria uma tela com o dono olhando. Mostra a tela rodando, ajusta na hora pelo que ele diz e só no fim testa, commita e abre o PR. Sem plano, crítica nem verificador.
argument-hint: "[o que mudar na tela, com um print se tiver, ou o id de um card de tela]"
---

O dono quer mudar **o que se vê**: visual, arranjo, tamanho, texto, um botão, uma tela nova. Aqui quem julga é o olho dele, e cedo. Você mesmo faz, nesta sessão, sem chamar subagente.

O dono disse: $ARGUMENTS

## Regras

- **Mostre antes de polir.** A primeira versão na tela vem o quanto antes, sem teste novo, sem documento e sem rodar a **Verificação** inteira. O capricho vem depois do "ficou bom".
- **Não escreva o pedido de volta.** Nada de plano, critérios ou lista de estados. Uma frase dizendo o que você vai mudar basta.
- **Uma pergunta, no máximo**, e só se as respostas levarem a telas diferentes. Prefira mostrar a perguntar.
- **Leia pouco:** o componente, o estilo dele e, do guia visual do projeto, só a seção daquela tela, por busca. Reaproveite componentes e cores que já existem.
- **Só o que o dono pediu.** Viu outra coisa feia ou quebrada? Diga em uma linha no fim.
- **Nunca diga que ficou bom sem ter visto.** Sem conseguir abrir a tela, diga isso e peça para o dono olhar.

## Passos

1. **Separar o que não é tela.** Se o pedido também mexe em dado guardado, apaga algo, muda permissão, API ou regra de negócio, faça aqui só a tela, com dado de exemplo onde faltar, e proponha o resto como card depois que a tela for aprovada. Diga isso em uma frase. Tela nova sem a lógica pronta entra na integração **sem nada que leve a ela** (o botão que a abre vem com o card da lógica), e o dado de exemplo fica só no teste ou na página de desenvolvimento, nunca no que o usuário recebe.
2. **Card e branch.** Sem card, crie um na integração: `tipo: correcao`, `coluna: start`, `tags: [tela]`, com o pedido do dono nas palavras dele em *O que entrega*. Commit (`chore(quadro): ...`) e push. Branch `fix/<id>-<slug>` e worktree, como em `.harness/workflow/branches.md`. Com a tag `tela`, o quadro mostra o card com o dono, e o ciclo não o pega.
3. **Ver a tela.** Use o jeito que está em *Ver a tela* no `.harness/project.md`. Se a seção não existe, descubra o mais rápido que funciona (servidor de desenvolvimento com recarga, a página com dados de exemplo, a ferramenta de print do *Ambiente da IA*), rode-o e grave a seção em poucas linhas: o comando, o endereço e como tirar o print. Nunca use os dados reais do dono.
4. **Primeira versão.**
   - **Ajuste em tela que existe:** faça direto.
   - **Tela nova, ou arranjo que pode ir por caminhos diferentes:** mostre **2 opções** de verdade diferentes, simples, com os componentes do projeto, e deixe o dono escolher antes de construir. O que não for escolhido é apagado.
5. **Mostrar.** Abra a tela você mesmo e olhe o print antes de mostrar: compare com o pedido, com o print do dono e com o guia visual; veja também a janela estreita e o conteúdo longo, que são onde o layout quebra. Conserte o que estiver errado. Depois mostre ao dono: o print e como ver ao vivo. Termine com "o que muda?".
6. **Ajustar.** Aplique o que ele disser e mostre de novo, quantas vezes ele quiser. Se o mesmo ponto voltar duas vezes, pare de adivinhar: mostre 2 versões daquele ponto lado a lado.
7. **Fechar, só depois de o dono aprovar a tela** ("ficou bom", "pode subir"):
   1. Teste para a lógica nova, se houver (uma conta, um filtro). Aparência não ganha teste. Teste que quebrou por causa do visual novo: atualize a expectativa, sem afrouxar o que ele protege.
   2. No guia visual, só a regra que mudou, em uma ou duas linhas.
   3. **Formatação** e a **Verificação** do `.harness/project.md` inteira. Se consertar algo mudou o que se vê, mostre de novo.
   4. `coluna: feito` no card, commit, push e PR, como numa correção. No modo piloto, `harness merge <card>`; no guiado, o merge é do dono.
8. Termine com o próximo passo. O dono já aprovou a tela: não peça para testar de novo.

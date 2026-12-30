# <id>: <título>

- **Status:** Rascunho | Em crítica (revisão N; [crítica N-1](critique-rN-1.md): <veredito>) | Aprovado (AAAA-MM-DD) | Em implementação (aprovado em AAAA-MM-DD) | Implementado (aprovado em AAAA-MM-DD)
- **Aprovação:** _(gravada na aprovação, pelo `harness approve` ou pela página do quadro: a data e o hash do plano. Não edite à mão.)_
- **Data:** AAAA-MM-DD
- **Card:** [#<id> <título>](../../board/cards/<id>-<slug>.md)
- **Épico:** [<título>](../../board/epics/<slug>.md) | _nenhum_
- **ADRs relacionados:** <links>
- **Spike:** [`spike.md`](spike.md) | _não houve_
- **Contrato:** _(só quando o plano é escrito antes do merge de uma dependência, no `/plan-epic`)_ planejado antes do merge de #<id> (usa o plano dele: <o que usa>). Antes de implementar, uma revalidação confere o que foi mergeado.
- **Trilha:** independente de: <cards que podem implementar junto, ou "qualquer um">. Conflita com: <cards que mexem nos mesmos módulos; espera o merge deles>. Arquivos comuns: <lista>. Se outro chegar antes à integração: <o que muda aqui>.

## Objetivo

O que muda para o dono quando isto estiver pronto, do ponto de vista de uso, em 1 a 3 frases. Parte do *O que entrega* do card; se divergir dele, diga por quê em *Decisões para o dono*.

## Fora de escopo

O que **não** entra nesta fatia, mesmo que pareça natural fazer junto. Inclui o *Fora* do card.

## Desenho

- Arquivos novos ou alterados, cada um com o ponto onde muda: a função, o tipo ou a seção (`src/input.rs`, `fn remap`), nunca só "o módulo X".
- Tipos, funções e interfaces públicas (nomes, entrada, saída).
- Fluxo principal e fluxos de erro.
- Dependências novas, com justificativa.
- Decisão nova de arquitetura → ADR antes (link aqui).
- Comportamento externo de que o desenho depende → documentação ou `spike.md` (link aqui), nunca suposição.

Pense em testabilidade: o que puder ficar fora da camada de plataforma/UI, em código puro testável, vira critério **A** em vez de **M**.

### Onde ler

O que o crítico, o implementador e o verificador precisam ler do código para fazer o trabalho deles, e nada além disso. Eles leem por busca e por trecho a partir daqui, e nunca um arquivo de mais de 300 linhas inteiro. Um ponto por linha, com o motivo:

- `<arquivo>`: `<função, tipo ou padrão de busca>`: <por que ler: o que muda ali, o que serve de exemplo, de onde vem um dado>.

Arquivo pequeno (até 300 linhas) pode ir sem o símbolo. Teste existente que serve de modelo entra aqui também.

## Passos

1. <passo> (cada passo termina com a verificação padrão verde e um commit)
2. …

## Critérios de aceite

Regras para todo critério:

- Tem id (`A1`, `I1`, `E1`, `M1`) e é **observável**. Se alguém sem contexto perguntaria "o que isso quer dizer?", reescreva.
- Cobre também o caminho de erro, não só o caminho feliz.
- Inclui os **Critérios obrigatórios** do `project.md` que se aplicam a esta fatia.
- Depois da aprovação, **não se edita**. Mudança só em *Emendas*.

### A: Automáticos (o verificador executa)

- **A1:** <critério>.
  Comando: `<comando exato>`
  Esperado: <saída / código de saída / teste específico passando>

### I: Inspeção (o verificador lê o código)

- **I1:** <critério>.
  Onde: `<arquivo ou padrão de busca>`

### E: Evidência (o verificador executa no Ambiente da IA e grava a prova; o dono confere)

Um uso real que a IA consegue fazer sozinha, como o dono faria: abrir o app, clicar, ver a tela. Só vale com o **Ambiente da IA** do `project.md` preenchido, e só com o que ele diz que a IA alcança; o resto é M. O verificador segue os passos, grava a prova em `evidence/` na pasta da fatia e põe o item na checklist do dono, que **confere** a prova em vez de executar.

- **Passos:** comandos e ações prontos para rodar no Ambiente da IA, na ordem. Sem "teste a tela": diga o comando, o deep link, a URL, o que clicar. Se algo do sistema pode cobrir a tela (pedido de permissão, aviso de notificação, teclado), diga como fechá-lo antes do print.
- **Esperado:** o que a prova tem de mostrar, concreto o bastante para o dono conferir num olhar. Num print, o que tem de aparecer na parte da tela que o critério prova, pelo nome que se lê nela (um título, um botão, um item de lista): "abre na Home" não basta, porque uma Home vazia ou coberta também "abre"; diga o que a Home mostra quando funciona (o carrossel *Ofertas*, a lista de produtos). Num log, o texto exato de cada linha que tem de aparecer e de cada uma que não pode (ou o código de saída, a contagem): o verificador busca cada uma e entrega a leitura pronta, e o dono só a confirma.
- **Evidência:** `print`, `log` ou `gif`. Um print por estado que o dono precisa ver.

- **E1:** <critério>.
  Passos: <o que fazer no Ambiente da IA>
  Esperado: <o que a evidência mostra>
  Evidência: print

### M: Manuais (o dono executa no ambiente manual, vira checklist)

Só o que a IA não alcança: o que o **Ambiente da IA** do `project.md` diz que ela não consegue fazer (hardware físico, sensação de uso, conta ou ambiente real). O que ela alcança é E.

O dono tem de conseguir seguir os M sem abrir o chat, o plano ou outro arquivo. Escreva já no formato final: eles viram a checklist e, depois da aprovação, ficam congelados.

- **Texto simples:** frases curtas, uma ação por passo, sem ids de critério nem termos internos da fatia. Botão, menu e mensagem com o nome exato da tela.
- **Comando pronto para copiar:** inteiro, dizendo em qual terminal e pasta roda. Valor que muda (`<id>`) diz de onde sai. Nada de "suba o servidor", "configure X" ou "como no plano". **Pasta da fatia** é o worktree: o verificador escreve o caminho no topo da checklist.
- **Arquivo de configuração:** caminho completo e o trecho pronto para colar.
- **Esperado:** o que o dono vê ou ouve quando deu certo, concreto.
- **Se falhar:** só quando há algo específico a fazer (causa comum, o que conferir, qual log abrir). No resto, vale a regra geral do topo da checklist.

**Preparação:** o que o dono faz antes dos itens. Feature nova sempre tem: o que ela é e como chegar nela, o que instalar, o que buildar e rodar, o que ter em mãos para testar (arquivo, conta, aparelho), como saber que ficou pronto e como desfazer no fim. Só entra o que os itens usam e o dono ainda não tem: mudança pequena em algo que já roda tem uma linha de preparação, ou nenhuma.

Exemplo de feature nova (o `meuapp` é inventado; troque tudo):

````markdown
**Preparação**

O que é: o `meuapp` agora exporta relatórios em PDF por um servidor local. Você sobe o servidor, manda um arquivo e recebe o PDF.

1. Confira se o `meuapp` está instalado. O comando tem de mostrar 2.0 ou mais:

   ```
   meuapp --version
   ```

2. Copie um arquivo `.csv` pequeno qualquer para a pasta da fatia, com o nome `teste.csv`.
3. Abra um terminal na pasta da fatia, suba o servidor e deixe esse terminal aberto:

   ```
   meuapp serve --dados ./dados-teste
   ```

   Pronto quando aparecer `ouvindo na porta 7400`.
   Se falhar: `porta em uso` quer dizer que outro servidor ficou aberto. Feche-o e rode de novo.

Ao terminar: aperte `Ctrl+C` no terminal do servidor e apague a pasta `dados-teste`.

- **M1:** Exportar um relatório.
  1. Abra um segundo terminal na pasta da fatia e rode:

     ```
     meuapp enviar teste.csv --saida relatorio.pdf
     ```

  2. Abra o `relatorio.pdf`.

  Esperado: o terminal mostra `relatorio pronto`, e o PDF abre com uma tabela igual ao `teste.csv`.
- **M2:** Arquivo inválido é recusado.
  1. No mesmo terminal, rode `meuapp enviar README.md --saida ruim.pdf`.

  Esperado: o terminal mostra `formato inválido`, e o `ruim.pdf` não é criado.
````

Exemplo de mudança pequena, sem preparação:

```markdown
- **M1:** O botão mostra o nome novo.
  1. Abra o app e vá em Relatórios.

  Esperado: o botão diz `Exportar PDF`.
```

## Riscos

- <o que pode dar errado e como o plano lida com isso>

## Respostas às críticas

Uma linha por bloqueante tratado, recomendação adotada ou deixada de fora, e pergunta do crítico, agrupadas por rodada. Diz onde o plano mudou (seções e ids): é o mapa do crítico da rodada seguinte, que confere o que mudou em vez de reler tudo. Resposta que muda o desenho entra também no *Desenho* e nos critérios; aqui fica só o resumo e onde está.

- **Crítica 1, C1 (<resumo>):** <o que mudou> (<seções / ids>).
- **Crítica 1, R2 (<resumo>):** adotada (<seções / ids>) | fora: <por quê>.
- **Crítica 1, <pergunta resumida>:** <resposta> (<seção / id>).

## Decisões para o dono (na aprovação)

Escolhas que o plano faz e que o dono aprova junto com ele: alternativas descartadas, comportamentos discutíveis, divergências do card, cards criados em Ideias por causa desta fatia. Cada uma diz o que sai do plano se o dono não quiser.

Marque com `(irreversível)` a decisão que um revert na integração não desfaz: mexer em dado que o usuário já tem (migração, formato salvo, apagar), agir fora do repositório (publicar, serviço pago, conta) ou contradizer um ADR aceito. No [modo piloto](../workflow/pilot.md), só ela para o plano no dono; as outras seguem a opção do plano e vão para a revisão do release.

- **<decisão>:** <por quê>. Se não quiser: <critérios / seções que mudam>.
- **<decisão>** (irreversível)**:** <por quê>. Se não quiser: <critérios / seções que mudam>.

## Inferências (na aprovação)

Tudo o que o plano assume sem que o dono tenha dito. Não é inferência o que vem do card, do épico, de um ADR, do `project.md`, de uma resposta do dono no `pendencias.md` ou do `spike.md`: isso tem fonte. O resto é, e fica aqui, mesmo que pareça óbvio: um nome de comando, um valor padrão, o formato de uma mensagem, qual caso de borda fica de fora.

Só entra aqui o que tem uma leitura claramente dominante e muda pouco se estiver errado. O que mexe em escopo, arquitetura, critério M, dependência nova ou contradiz um ADR **não é inferência**: vai para *Decisões para o dono* ou, se travar o desenho, para *Para o dono* no `pendencias.md`.

- **INF1:** <o que foi assumido>. Base: <de onde veio: `arquivo:linha`, trecho do card, convenção que o código já segue>. Se estiver errado: <seções e critérios que mudam>.

Para corrigir, o dono cita o id num item em *Para o agente* (`INF2: o padrão é 5, não 10`). Antes da aprovação, a correção vira revisão do plano, com crítica nova. Aprovar o plano aprova também as inferências que ficaram.

## Emendas

Mudanças nos critérios depois da aprovação, escritas pelo tech lead. Cada uma com id (`E1`), data, motivo e crítica da emenda (`critique-e1-rN.md`), se mudar critério. Enquanto não tiver "aprovado por <dono> (AAAA-MM-DD)", escrito pelo dono, o card fica em Com você: emenda e ninguém implementa a emenda.

- _nenhuma_

---
description: Quebra um épico refinado em cards pequenos, verticais e com o mínimo de dependência, cobrindo todos os requisitos. Propõe primeiro e cria só com o sim do dono.
argument-hint: "[slug do épico]"
---

Quebre o épico em cards. As regras do card estão em `.harness/board/README.md`, seção *Card*, e o modelo em `.harness/board/_card.md`.

O dono disse: $ARGUMENTS

## Regras

- **Só épico `refinado`.** Rascunho vai antes pelo `/epic`. Épico `quebrado` não se quebra de novo: para mudar os cards dele, use o `/edit-epic`.
- **Card vertical:** pequeno, entregável sozinho, testado e usado. Nada de "card de backend" e "card de frontend" da mesma coisa.
- **Todo requisito coberto.** Cada `R` do épico aparece no `cobre` de pelo menos um card.
- **Dependência só de verdade.** `depende` só quando um card precisa do outro mergeado para começar. Cards que podem andar juntos não dividem arquivos sem necessidade; isso deixa as trilhas em paralelo.
- **Não acrescente escopo.** O que não está no épico não vira card. Se a quebra mostrar uma lacuna, pergunte, e a resposta entra no épico antes.
- **Spike primeiro**, quando um card depende de algo que só se descobre rodando (ver *Spike* no `.harness/workflow/slice.md`): ele é o primeiro card, e os outros dependem dele.

## Passos

1. Leia o épico inteiro e confira o `status`. Leia o código das partes afetadas só o bastante para dividir bem, por busca e por trecho.
2. **Propor.** Mostre a tabela, sem criar arquivo nenhum:

   | # | Título | Tipo | Depende de | Cobre | O que entrega |
   |---|---|---|---|---|---|
   | 1 | ... | fatia | - | R1, R2 | ... |

   **Tela nova ou redesenho** vira um card próprio, antes do card da lógica (que o põe no `depende`): `tipo: correcao`, `tags: [tela]`, feito com o dono pelo `/tela`. O dono vê o visual antes de se gastar plano com ele. Um botão ou campo numa tela que já existe não precisa disso: vai junto com a lógica.

   Abaixo dela: a ordem sugerida e por quê, os arquivos que mais de um card toca e a confirmação de que todo `R` está coberto. Pare e espere o dono.
3. Ajuste o que o dono pedir, até o sim explícito.
4. **Criar**, na integração:
   - um arquivo por card, `.harness/board/cards/<id>-<slug>.md`, pelo modelo. `id` a partir do maior que existe + 1 (o primeiro é o `first_card_id` do `.harness/harness.yml`); `coluna: backlog`; `epico`, `depende` com os ids reais, `cobre`. O corpo traz *O que entrega* e *Fora*;
   - no épico, a seção *Cards* com cada card e o que ele cobre, e `status: quebrado`.
5. Confira com `harness check-epic <slug>`, que inclui a cobertura, ou sem a CLI pela regra acima.
6. **Commitar** na integração: `chore(quadro): cards do épico <slug>`, e push.
7. Termine com o próximo passo: os cards estão no Backlog, e há dois jeitos de começar. Um a um: basta o dono dizer "libera o #N" (ou "libera os de cima"), e cada plano é escrito quando chega a vez dele; diga qual você liberaria primeiro e por quê. Ou o épico inteiro: o `/plan-epic <slug>` planeja todos agora, o dono aprova em lote, e depois o ciclo só implementa.

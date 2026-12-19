import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verificationState } from '../src/slice.js';
import { parseChecklist } from '../web/views/doc-topics.js';
import {
  answerQuestion,
  approveAmendment,
  approvePlan,
  approvalOf,
  checklistItems,
  openQuestions,
  pendingAmendmentIds,
  planChangedSinceApproval,
  setCardColumn,
  setChecklistItem,
} from '../src/edits.js';

const CARD = '---\nid: 7\ntitulo: Som\ncoluna: ideias  # ideias | backlog | start\ntipo: fatia\n---\n\n# 7: Som\n';

const PLAN = `# 7: Som

- **Status:** Em crítica (revisão 2; [crítica 1](critique-r1.md): PRECISA REVISÃO)
- **Data:** 2026-11-28

## Passos

1. Testes.

## Critérios de aceite

- **A1:** passa.

## Emendas

- _nenhuma_
`;

test('mover card: troca só a coluna e mantém o comentário', () => {
  assert.equal(setCardColumn(CARD, 'start'), CARD.replace('coluna: ideias  #', 'coluna: start  #'));
  assert.throws(() => setCardColumn(CARD, 'feito'), /não é do dono/);
  assert.throws(() => setCardColumn('# sem front matter\ncoluna: x', 'start'), /não tem o campo "coluna"/);
});

test('aprovar o plano grava o Status e a Aprovação com a data e o hash', () => {
  const approved = approvePlan(PLAN, '2026-11-28');
  assert.match(approved, /^- \*\*Status:\*\* Aprovado \(2026-11-28\)\n- \*\*Aprovação:\*\* 2026-11-28, hash [0-9a-f]{12}$/m);
  assert.equal(approvalOf(approved).date, '2026-11-28');
  assert.throws(() => approvePlan(approved, '2026-11-29'), /já está aprovado/);
});

test('congelamento: mudar o plano acusa; Status e Emendas podem mudar', () => {
  const approved = approvePlan(PLAN, '2026-11-28');
  assert.equal(planChangedSinceApproval(approved), false);
  assert.equal(planChangedSinceApproval(approved.replace('1. Testes.', '1. Outro passo.')), true);
  assert.equal(planChangedSinceApproval(approved.replace('Aprovado (2026-11-28)', 'Em implementação (aprovado em 2026-11-28)')), false);
  assert.equal(planChangedSinceApproval(approved.replace('- _nenhuma_', '- **E1** (2026-11-30): troca o A1.')), false);
  assert.equal(planChangedSinceApproval(approved.replace(/\n$/, '  \n\n')), false, 'espaço no fim não conta');
  assert.equal(planChangedSinceApproval(PLAN), false, 'sem aprovação não há o que comparar');
});

test('emenda: lista as pendentes e aprova com o dono e a data', () => {
  const plan = PLAN.replace('- _nenhuma_', '- **E1** (2026-11-29): muda o A1.\n  Crítica: critique-e1-r1.md\n- **E2** (2026-11-30): ícone.\n  aprovado por Murillo (2026-11-30)');
  assert.deepEqual(pendingAmendmentIds(plan), ['E1']);
  const approved = approveAmendment(plan, 'E1', 'Murillo', '2026-12-01');
  assert.match(approved, /Crítica: critique-e1-r1\.md\n  aprovado por Murillo \(2026-12-01\)\n- \*\*E2\*\*/);
  assert.deepEqual(pendingAmendmentIds(approved), []);
  assert.throws(() => approveAmendment(approved, 'E2', 'Murillo', '2026-12-01'), /já está aprovada/);
  assert.throws(() => approveAmendment(plan, 'E9', 'Murillo', '2026-12-01'), /não existe/);
});

const VERIFICATION = `- **Resultado:** APROVADO

## Critérios

- [ ] **M1:** isto não é da checklist

## Checklist manual (dono do projeto, Windows)

\`\`\`
- [ ] **M9:** exemplo em bloco de código
\`\`\`

- [ ] **M1:** Abrir.
  1. passo
- [x] **M2:** Fechar.

## git status
`;

test('checklist: lê e marca só os itens da seção, fora dos blocos de código', () => {
  assert.deepEqual(checklistItems(VERIFICATION), [
    { id: 'M1', checked: false },
    { id: 'M2', checked: true },
  ]);
  const checked = setChecklistItem(VERIFICATION, 'M1', true);
  assert.match(checked, /## Checklist manual[\s\S]*- \[x\] \*\*M1:\*\* Abrir\./);
  assert.match(checked, /## Critérios\n\n- \[ \] \*\*M1:\*\* isto não é da checklist/);
  assert.match(setChecklistItem(VERIFICATION, 'M2', false), /- \[ \] \*\*M2:\*\* Fechar\./);
  assert.throws(() => setChecklistItem(VERIFICATION, 'M9', true), /não está na checklist/);
});

const PENDENCIAS = `# Pendências: 7 Som

## Para o dono

- [x] **1. Formato?** A ou B.
  Resposta: A (2026-11-28).
- [ ] **2. Volume?**
  - **A.** fixo.
  - **B.** por som.
  Resposta: <o dono escreve aqui e marca [x]>
- [ ] **3. Cor?** Sem placeholder.

## Para o agente

- [ ] pedido
`;

test('pendências: lista as abertas e responde no lugar do marcador ou no fim do item', () => {
  assert.deepEqual(openQuestions(PENDENCIAS).map(({ index, text }) => [index, text.split('\n')[0]]), [
    [0, '**2. Volume?**'],
    [1, '**3. Cor?** Sem placeholder.'],
  ]);
  assert.doesNotMatch(openQuestions(PENDENCIAS)[0].text, /Resposta/, 'o marcador do modelo não faz parte da pergunta');
  assert.deepEqual(openQuestions(PENDENCIAS).map(({ line, last }) => [line, last]), [[7, 10], [11, 11]], 'as linhas do item no arquivo, com o marcador');
  const first = answerQuestion(PENDENCIAS, 0, 'B', '2026-11-29');
  assert.match(first, /- \[x\] \*\*2\. Volume\?\*\*\n  - \*\*A\.\*\* fixo\.\n  - \*\*B\.\*\* por som\.\n  Resposta: B \(dita na página do quadro, 2026-11-29\)\n- \[ \] \*\*3/);
  const second = answerQuestion(first, 0, 'azul\ncom borda', '2026-11-29');
  assert.match(second, /- \[x\] \*\*3\. Cor\?\*\* Sem placeholder\.\n  Resposta: azul com borda \(dita na página do quadro, 2026-11-29\)\n\n## Para o agente/);
  assert.throws(() => answerQuestion(second, 0, 'x', '2026-11-29'), /não está mais em aberto/);
  assert.throws(() => answerQuestion(PENDENCIAS, 0, '  ', '2026-11-29'), /vazia/);
});

test('checklist: item E (conferir a evidência) junto com os M; id que não é E nem M é recusado', () => {
  const verification = VERIFICATION.replace('- [ ] **M1:** Abrir.', '- [ ] **E1:** A tela abre.\n\n  ![E1](evidence/r1/E1.png)\n\n- [ ] **M1:** Abrir.');
  assert.deepEqual(checklistItems(verification).map((item) => item.id), ['E1', 'M1', 'M2']);
  assert.match(setChecklistItem(verification, 'E1', true), /- \[x\] \*\*E1:\*\* A tela abre\./);
  assert.throws(() => setChecklistItem(verification, 'M.*', true), /item de checklist inválido/);
  assert.throws(() => setChecklistItem(verification, 'A1', true), /item de checklist inválido/);
});

test('checklist com item E: o quadro conta o E como aberto, e a página o mostra com a evidência', () => {
  const verification = '- **Resultado:** APROVADO\n\n## Checklist manual (dono)\n\n- [ ] **E1:** A tela abre.\n\n  ![E1](evidence/r1/E1.png)\n\n- [x] **M1:** Abrir.\n';
  assert.deepEqual(verificationState(verification), { result: 'aprovado', checklistOpen: 1, checklistDone: 1, commit: null });
  const { items } = parseChecklist(verification.split('## Checklist manual (dono)\n')[1]);
  assert.deepEqual(items.map((item) => [item.id, item.checked]), [['E1', false], ['M1', true]]);
  assert.equal(items[0].details, '![E1](evidence/r1/E1.png)');
});

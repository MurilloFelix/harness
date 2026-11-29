import assert from 'node:assert/strict';
import { test } from 'node:test';
import { epicSections, epicStats, parseRequirements } from '../web/views/epics.js';

const EPIC = `---
slug: audio
titulo: Áudio
status: quebrado
---

# Áudio

Um parágrafo de abertura.

## Objetivo

Tocar sons.

## Requisitos

Antes da lista.

- **R1:** Uma tecla toca
  um som.
- **R2:** O volume aparece.

## Cards

- #1 Tocar som

## Riscos

\`\`\`
## isto não é seção
\`\`\`
`;

test('épico: seções sem o front matter, o título e a seção Cards; cerca não vira seção', () => {
  const { intro, sections } = epicSections(EPIC);
  assert.equal(intro, 'Um parágrafo de abertura.');
  assert.deepEqual(sections.map(({ title }) => title), ['Objetivo', 'Requisitos', 'Riscos']);
  assert.match(sections[2].body, /## isto não é seção/);
});

test('épico: requisitos com a continuação e o texto antes da lista', () => {
  const { before, items } = parseRequirements(epicSections(EPIC).sections[1].body);
  assert.equal(before, 'Antes da lista.');
  assert.deepEqual(items, [
    { id: 'R1', text: 'Uma tecla toca um som.' },
    { id: 'R2', text: 'O volume aparece.' },
  ]);
});

test('épico: a conta por coluna, sem descartados, e o grupo na lista', () => {
  const cards = [
    { id: 1, epico: 'audio', column: 'feito' },
    { id: 2, epico: 'audio', column: 'dono' },
    { id: 3, epico: 'audio', column: 'descartado' },
    { id: 4, epico: 'outro', column: 'feito' },
  ];
  const stats = epicStats({ slug: 'audio', status: 'quebrado' }, cards);
  assert.deepEqual([stats.total, stats.done, stats.byColumn.dono.map((card) => card.id), stats.group], [2, 1, [2], 'ativo']);
  assert.equal(epicStats({ slug: 'outro', status: 'quebrado' }, cards).group, 'concluido');
  assert.equal(epicStats({ slug: 'novo', status: 'rascunho' }, cards).group, 'rascunho');
  assert.equal(epicStats({ slug: 'novo', status: null }, cards).group, 'ativo');
});

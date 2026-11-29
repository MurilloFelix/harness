import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrivals } from '../web/notify.js';
import { ignoresShortcuts, shortcutAction } from '../web/shortcuts.js';

test('atalhos: g e uma letra navega; o resto, uma tecla', () => {
  assert.deepEqual(shortcutAction('g'), { action: null, pending: true });
  assert.deepEqual(shortcutAction('q', { pending: true }), { action: { type: 'view', view: 'quadro' }, pending: false });
  assert.deepEqual(shortcutAction('x', { pending: true }), { action: null, pending: false });
  assert.deepEqual(shortcutAction('n').action, { type: 'board', name: 'new-idea' });
  assert.deepEqual(shortcutAction('/').action, { type: 'board', name: 'filter' });
  assert.deepEqual(shortcutAction('?').action, { type: 'help' });
  assert.equal(shortcutAction('[').action, null, 'sem card aberto, [ não faz nada');
});

test('atalhos: com um card aberto, só as abas, a ajuda e a navegação', () => {
  assert.deepEqual(shortcutAction(']', { cardOpen: true }).action, { type: 'tab', step: 1 });
  assert.deepEqual(shortcutAction('[', { cardOpen: true }).action, { type: 'tab', step: -1 });
  assert.equal(shortcutAction('n', { cardOpen: true }).action, null);
  assert.deepEqual(shortcutAction('e', { pending: true, cardOpen: true }).action, { type: 'view', view: 'epicos' });
});

test('atalhos: num campo ou com Ctrl, a tecla é do campo', () => {
  assert.equal(ignoresShortcuts({ target: { tagName: 'INPUT' } }), true);
  assert.equal(ignoresShortcuts({ target: { tagName: 'BUTTON' }, ctrlKey: true }), true);
  assert.equal(ignoresShortcuts({ target: { tagName: 'BUTTON' } }), false);
});

test('avisos: só o que chegou desde a última leitura, e de novo quando volta', () => {
  const project = (owner) => [{ index: 0, path: '/p', name: 'p', owner }];
  const first = arrivals(null, project([{ id: 1, reason: 'plano' }]));
  assert.deepEqual(first.arrived, [], 'a primeira leitura não avisa');
  const second = arrivals(first.keys, project([{ id: 1, reason: 'plano' }, { id: 2, reason: 'teste' }]));
  assert.deepEqual(second.arrived.map(({ item }) => item.id), [2]);
  const gone = arrivals(second.keys, project([{ id: 1, reason: 'plano' }]));
  assert.deepEqual(gone.arrived, []);
  const back = arrivals(gone.keys, project([{ id: 1, reason: 'plano' }, { id: 2, reason: 'teste' }]));
  assert.deepEqual(back.arrived.map(({ item }) => item.id), [2], 'saiu e voltou: avisa de novo');
  const nextStep = arrivals(back.keys, project([{ id: 1, reason: 'teste' }, { id: 2, reason: 'teste' }]));
  assert.deepEqual(nextStep.arrived.map(({ item }) => [item.id, item.reason]), [[1, 'teste']], 'mesmo card, motivo novo');
});

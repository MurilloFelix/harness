import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptRelease, ACCEPTED_PREFIX, markReleaseFailed, releaseItems, releaseOpenItems, renderReleaseTest, setReleaseItem } from '../src/release.js';

const card = [
  '---',
  'id: 9',
  'tipo: release',
  '---',
  '# 9: Release',
  '',
  '## Teste do release',
  '',
  '<!-- nota -->',
  '',
  '### PC',
  '',
  '- [ ] **#3 M1:** Abrir a lista.',
  '  1. Clique em Lists.',
  '  Esperado: abre.',
  '- [x] **#4 M2:** Fechar.',
  '',
  '## Decisões do piloto',
  '',
  '- [ ] **#3:** Ordem alfabética.',
  '',
].join('\n');

test('release: os itens das duas seções, com a chave, o ambiente e os passos', () => {
  const items = releaseItems(card);
  assert.deepEqual(items.map((item) => [item.key, item.part, item.environment, item.checked]), [
    ['#3 M1', 'teste', 'PC', false],
    ['#4 M2', 'teste', 'PC', true],
    ['#3 Ordem alfabética.', 'decisoes', null, false],
  ]);
  assert.equal(items[0].details, '1. Clique em Lists.\nEsperado: abre.');
});

test('release: marcar, anotar a falha e aceitar pelo uso', () => {
  const marked = setReleaseItem(card, '#3 M1', true);
  assert.equal(releaseOpenItems(marked), 1);
  assert.throws(() => setReleaseItem(card, '#99 M1', true), /não está no teste do release/);

  const failed = markReleaseFailed(marked, '#3 M1', 'não abriu', '2026-12-20');
  const item = releaseItems(failed)[0];
  assert.equal(item.checked, false, 'o que falhou volta a ficar aberto');
  assert.deepEqual(item.failed, ['não abriu (2026-12-20)']);
  assert.match(failed, /Esperado: abre\.\n {2}Falhou: não abriu \(2026-12-20\)\n- \[x\] \*\*#4 M2/);

  const { text, count } = acceptRelease(failed, '2026-12-21');
  assert.equal(count, 1, 'aceita a decisão; o item com falha fica aberto');
  assert.equal(releaseOpenItems(text), 1);
  assert.match(text, new RegExp(`<!-- nota -->\\n\\n${ACCEPTED_PREFIX}2026-12-21: 1 item`));
  assert.throws(() => acceptRelease(acceptRelease(card, 'd').text, 'd'), /não há item aberto/);
});

test('release: regravar o teste guarda a falha e o aceite que o dono escreveu', () => {
  const test = {
    items: [{ card: 3, environment: 'PC', key: 'M1', text: '**M1:** Abrir a lista.', body: ['  1. Clique em Lists.'] }],
    decisions: [],
  };
  const previous = acceptRelease(markReleaseFailed(card, '#3 M1', 'não abriu', 'd'), 'd').text;
  const rendered = renderReleaseTest(test, previous);
  assert.match(rendered, /- \[ \] \*\*#3 M1:\*\* Abrir a lista\.\n {2}1\. Clique em Lists\.\n {2}Falhou: não abriu \(d\)/);
  assert.match(rendered, new RegExp(`^${ACCEPTED_PREFIX}d:`, 'm'));
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeColumn } from '../src/column.js';
import { acceptRelease, ACCEPTED_PREFIX, markReleaseFailed, newSinceScript, releaseItems, releaseNeedsScript, releaseOpenItems, renderReleaseTest, scriptProblems, setReleaseItem, withReleaseTest } from '../src/release.js';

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

// --- o roteiro: poucas experiências no lugar da lista inteira ---

const many = {
  items: ['M1', 'M2', 'M3'].map((key) => ({ card: 3, environment: 'PC', key, text: `**${key}:** Item ${key}.`, body: ['  1. Passo.'] })),
  decisions: [],
};
const empty = '---\nid: 9\ntipo: release\n---\n\n# 9: Release\n';
const withScript = (text, ...steps) => text.replace(/^> Falta o roteiro.*$/m, steps.join('\n'));

test('roteiro: até o limite, os itens vão com caixa; acima dele, o dono espera o roteiro', () => {
  assert.equal(releaseOpenItems(withReleaseTest(empty, many, 3)), 3);
  const waiting = withReleaseTest(empty, many, 2);
  assert.equal(releaseOpenItems(waiting), 0, 'nenhuma caixa enquanto falta o roteiro');
  assert.equal(releaseNeedsScript(waiting), true);
  assert.match(waiting, /0; 3 vão sem teste/);
  assert.match(waiting, /^- #3 M1: Item M1\.$/m);
  const column = (releaseNeedsScript) => computeColumn({ card: { tipo: 'release', coluna: 'start', releaseOpen: 0, releaseNeedsScript }, releasePr: { state: 'OPEN', url: 'u' } });
  assert.deepEqual([column(true).column, column(true).detail], ['agente', 'escrever o roteiro do teste do release']);
  assert.equal(column(false).reason, 'release');
});

test('roteiro: regravar guarda os passos, a marca e a falha, e diz o que ele cobre', () => {
  const written = withScript(withReleaseTest(empty, many, 2), '- [ ] **R1:** Abrir e fechar (#3 M1, M3)', '  1. Clique.', '', '  Esperado: abre.', '- [ ] **R2:** O visual');
  let text = withReleaseTest(written, many, 2);
  assert.equal(releaseNeedsScript(text), false);
  assert.deepEqual(releaseItems(text).map((item) => item.key), ['R1', 'R2']);
  assert.match(text, /o roteiro cobre 2; 1 vão sem teste/);
  assert.match(text, /^- #3 M3: Item M3\. \(R1\)$/m);
  assert.match(text, /^- #3 M2: Item M2\.$/m);

  text = markReleaseFailed(setReleaseItem(text, 'R2', true), 'R1', 'não abriu', 'd');
  const again = withReleaseTest(text, many, 2);
  assert.equal(again, text, 'regravar sem novidade não muda o card');
  assert.deepEqual(releaseItems(again).map((item) => [item.checked, item.failed.length]), [[false, 1], [true, 0]]);
  assert.match(releaseItems(again)[0].details, /Esperado: abre\./);

  const later = { ...many, items: [...many.items, { ...many.items[0], card: 4 }] };
  assert.deepEqual(newSinceScript(again, later), ['#4 M1']);
  assert.deepEqual(newSinceScript(again, many), []);
});

test('roteiro: na lista antiga, o item em que o dono mexeu continua com a caixa', () => {
  const old = markReleaseFailed(setReleaseItem(withReleaseTest(empty, many), '#3 M1', true), '#3 M2', 'quebrou', 'd');
  const text = withReleaseTest(old, many, 2);
  assert.deepEqual(releaseItems(text).map((item) => [item.key, item.checked, item.failed.length]), [['#3 M1', true, 0], ['#3 M2', false, 1]]);
  assert.match(text, /Dos 1 itens/);
});

test('roteiro: passos demais, id repetido e item de outro release são recusados', () => {
  const script = (...steps) => withScript(withReleaseTest(empty, many, 2), ...steps);
  assert.deepEqual(scriptProblems(script('- [ ] **R1:** a (#3 M1)'), many, 2), []);
  assert.match(scriptProblems(script('- [ ] **R1:** a', '- [ ] **R2:** b', '- [ ] **R3:** c'), many, 2)[0], /tem 3 testes, e o limite é 2/);
  assert.match(scriptProblems(script('- [ ] **R1:** a', '- [ ] **R1:** b'), many, 2)[0], /repete/);
  assert.match(scriptProblems(script('- [ ] **R1:** a (#8 M1)'), many, 2)[0], /#8 M1/);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addAgentRequest, ideaCard, slugify } from '../src/edits.js';
import { chipText, matchesFilter, parseFilter } from '../web/filter.js';
import { ciSummary, prSummary } from '../src/github.js';
import { docMeta, parseChecklist, parseDoc, topicLabel } from '../web/views/doc-topics.js';

test('pedido ao agente: cria o pendencias.md com as duas seções', () => {
  assert.equal(
    addAgentRequest(null, 'M1 falhou: a seta corta', { title: '3 Ícone', date: '2026-11-28' }),
    '# Pendências: 3 Ícone\n\n## Para o dono\n\n## Para o agente\n\n- [ ] M1 falhou: a seta corta (dito na página do quadro, 2026-11-28)\n',
  );
});

test('pedido ao agente: entra no fim de Para o agente, sem mexer em Para o dono', () => {
  const current = '# P\n\n## Para o dono\n\n- [x] pergunta\n  Resposta: A\n\n## Para o agente\n\n- [x] feito\n  Resolvido em: abc\n';
  const next = addAgentRequest(current, 'muda\no botão', { title: 'x', date: '2026-11-28' });
  assert.equal(next, `${current}- [ ] muda o botão (dito na página do quadro, 2026-11-28)\n`);
  const empty = addAgentRequest('# P\n\n## Para o dono\n\n## Para o agente\n', 'a', { title: 'x', date: 'd' });
  assert.equal(empty, '# P\n\n## Para o dono\n\n## Para o agente\n\n- [ ] a (dito na página do quadro, d)\n');
  assert.match(addAgentRequest('# P\n\n## Para o dono\n', 'b', { title: 'x', date: 'd' }), /## Para o dono\n\n## Para o agente\n\n- \[ \] b/);
  assert.throws(() => addAgentRequest(null, '  ', { title: 'x', date: 'd' }), /vazio/);
});

test('CI do PR: falhou, rodando, ok e sem checks', () => {
  assert.equal(ciSummary([{ conclusion: 'SUCCESS' }, { conclusion: 'FAILURE' }]), 'falhou');
  assert.equal(ciSummary([{ conclusion: 'SUCCESS' }, { status: 'IN_PROGRESS', conclusion: '' }]), 'rodando');
  assert.equal(ciSummary([{ conclusion: 'SUCCESS' }, { conclusion: 'SKIPPED' }, { state: 'SUCCESS' }]), 'ok');
  assert.equal(ciSummary([]), null);
  assert.deepEqual(prSummary({ number: 52, url: 'u', state: 'OPEN', statusCheckRollup: [{ conclusion: 'SUCCESS' }] }), {
    number: 52,
    url: 'u',
    state: 'OPEN',
    ci: 'ok',
  });
  assert.equal(prSummary(null), null);
});

const VERIFICATION = `# Verificação 1

## Critérios

| id | status |
|---|---|

## Checklist manual (dono do projeto, Windows)

Pasta da fatia: \`C:/wt/3-icone\`

**Preparação**

1. Abra o app.

- [x] **M1:** O ícone aparece.
  1. Olhe a tecla.

  Esperado: uma seta.
- [ ] **M2:** Some ao fechar.

## git status

(vazio)
`;

const VERIFICATION_WITH_META = `# Verificação 1: 3-icone

- **Data:** 2026-11-28
- **Commit:** a68dc2a
- **Resultado:** APROVADO

${VERIFICATION.replace('# Verificação 1\n', '')}`;

test('verificação: os dados do teste à parte e as seções em ordem', () => {
  const { meta, sections } = parseDoc(VERIFICATION_WITH_META);
  assert.deepEqual(meta, [
    ['Data', '2026-11-28'],
    ['Commit', 'a68dc2a'],
    ['Resultado', 'APROVADO'],
  ]);
  assert.deepEqual(
    sections.map(({ title }) => title),
    ['Critérios', 'Checklist manual (dono do projeto, Windows)', 'git status'],
  );
  assert.match(sections[1].body, /^\nPasta da fatia/);
  assert.deepEqual(parseDoc('# sem seções').sections, []);
});

test('checklist da verificação: itens com título, passos e o que vem antes', () => {
  const { preparation, items } = parseChecklist(parseDoc(VERIFICATION).sections[1].body);
  assert.match(preparation, /^Pasta da fatia: `C:\/wt\/3-icone`[\s\S]*\*\*Preparação\*\*\n\n1\. Abra o app\.$/);
  assert.deepEqual(
    items.map(({ id, checked, title }) => [id, checked, title]),
    [
      ['M1', true, 'O ícone aparece.'],
      ['M2', false, 'Some ao fechar.'],
    ],
  );
  assert.equal(items[0].details, '1. Olhe a tecla.\n\nEsperado: uma seta.');
});

test('dados do cabeçalho do plano: sai o que já está no card e a trilha, que vira tópico', () => {
  const plan = [
    '# 7: Som',
    '',
    '- **Status:** Aprovado (2026-11-28)',
    '- **Data:** 2026-11-20',
    '- **Card:** [#7](x)',
    '- **Épico:** [a](y)',
    '- **Spike:** _não houve_',
    '- **Trilha:** independente.',
    '',
    '## Objetivo',
    '',
    'x',
  ].join('\n');
  assert.deepEqual(docMeta('plan', plan), [
    ['Data', '2026-11-20'],
    ['Spike', '_não houve_'],
  ]);
  assert.deepEqual(docMeta('critique', '- **Veredito:** APROVADO\n\n## Bloqueantes\n'), [['Veredito', 'APROVADO']]);
});

test('dados do cabeçalho: subitens recuados entram no campo, e campo vazio sai', () => {
  const plan = ['- **ADRs relacionados:**', '  - [0040](x): novo.', '  - [0023](y): a web.', '- **Spike:**', '', '## Objetivo'].join('\n');
  assert.deepEqual(parseDoc(plan).meta[0], ['ADRs relacionados', '\n- [0040](x): novo.\n- [0023](y): a web.']);
  assert.deepEqual(docMeta('plan', plan).map(([label]) => label), ['ADRs relacionados']);
});

test('a abertura do arquivo não vira dado do cabeçalho: os campos do topo, sim', () => {
  const critique = [
    '# Crítica 4: 147',
    '',
    '- **Veredito:** APROVADO COM RESSALVAS',
    '- **Data:** 2026-11-28',
    '',
    'A revisão 4 trata as recomendações. Conferi no código:',
    '',
    '- **O teste sem token (A1):** cabe como o A1 descreve.',
    '',
    '## Bloqueantes',
    '',
    'Nenhum.',
  ].join('\n');
  const { meta, intro, sections } = parseDoc(critique);
  assert.deepEqual(meta, [
    ['Veredito', 'APROVADO COM RESSALVAS'],
    ['Data', '2026-11-28'],
  ]);
  assert.match(intro, /^A revisão 4 trata[\s\S]*\*\*O teste sem token \(A1\):\*\* cabe/);
  assert.deepEqual(sections.map(({ title }) => title), ['Bloqueantes']);
});

test('nomes curtos dos tópicos, para a barra caber numa linha', () => {
  assert.deepEqual(
    ['Situação das críticas anteriores', 'Bloqueantes', 'Recomendações', 'Critérios M que poderiam virar A', 'Perguntas para o autor'].map(topicLabel),
    ['Anteriores', 'Bloqueantes', 'Recomendações', 'M que viram A', 'Perguntas'],
  );
  assert.equal(topicLabel('Observações (fora dos critérios, não afetam o resultado)'), 'Observações');
  assert.equal(topicLabel('Detalhes das falhas'), 'Falhas');
});

test('filtro do quadro: chips por campo, palavras soltas e aspas', () => {
  assert.deepEqual(parseFilter('épico:"meu épico" tag:ui som Tipo:correcao'), {
    chips: [
      { key: 'epico', value: 'meu épico' },
      { key: 'tag', value: 'ui' },
      { key: 'tipo', value: 'correcao' },
    ],
    words: ['som'],
  });
  assert.deepEqual(parseFilter('http://x hora:12'), { chips: [], words: ['http://x', 'hora:12'] });
  assert.equal(chipText({ key: 'epico', value: 'meu épico' }), 'épico:"meu épico"');
});

test('filtro do quadro: mesma chave soma, chaves diferentes restringem', () => {
  const cards = [
    { id: 1, titulo: 'Abrir o editor', epico: 'soundpad', tags: ['audio', 'ui'], tipo: 'fatia', prioridade: 1 },
    { id: 2, titulo: 'Corrigir o volume', epico: null, tags: ['audio'], tipo: 'correcao', prioridade: null },
    { id: 3, titulo: 'Tema escuro', epico: 'visual', tags: ['ui'], tipo: 'fatia', prioridade: null },
  ];
  const ids = (text) => cards.filter((card) => matchesFilter(card, parseFilter(text))).map((card) => card.id);
  assert.deepEqual(ids('tag:ui'), [1, 3]);
  assert.deepEqual(ids('tag:ui tag:audio'), [1, 2, 3]);
  assert.deepEqual(ids('tag:ui epico:sound'), [1]);
  assert.deepEqual(ids('epico:sem'), [2]);
  assert.deepEqual(ids('prioridade:1'), [1]);
  assert.deepEqual(ids('editor'), [1]);
  assert.deepEqual(ids('#2'), [2]);
  assert.deepEqual(ids('escuro tema'), [3]);
  assert.deepEqual(ids(''), [1, 2, 3]);
});

test('ideia nova: o card no formato do modelo, com o título seguro para o front matter', () => {
  const card = ideaCard({ id: 9, title: ' Busca  rápida ', text: '', date: '2026-11-29' });
  assert.match(card, /^---\nid: 9\ntitulo: Busca rápida\nepico:\ncoluna: ideias\ntipo: fatia\n/);
  assert.match(card, /# 9: Busca rápida\n\n## O que entrega\n\n_A definir/);
  assert.match(card, /Anotada na página do quadro em 2026-11-29\.\n$/);
  assert.match(ideaCard({ id: 1, title: '2026', date: 'd' }), /^titulo: "2026"$/m);
  assert.match(ideaCard({ id: 1, title: '[wip] x', date: 'd' }), /^titulo: "\[wip\] x"$/m);
  assert.throws(() => ideaCard({ id: 1, title: ' ', date: 'd' }), /título/);
  assert.equal(slugify('Ação: ícone #3 do Stream Deck!'), 'acao-icone-3-do-stream-deck');
  assert.equal(slugify('!!!'), 'ideia');
});

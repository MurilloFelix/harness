import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addAgentRequest } from '../src/edits.js';
import { ciSummary, prSummary } from '../src/github.js';
import { parseChecklist, parseVerification } from '../web/views/card.js';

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
  const { meta, sections } = parseVerification(VERIFICATION_WITH_META);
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
  assert.deepEqual(parseVerification('# sem seções').sections, []);
});

test('checklist da verificação: itens com título, passos e o que vem antes', () => {
  const { preparation, items } = parseChecklist(parseVerification(VERIFICATION).sections[1].body);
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

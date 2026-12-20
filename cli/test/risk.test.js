import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classify, setCardSize } from '../src/risk.js';
import { computeColumn } from '../src/column.js';
import { checkPlan, planSize } from '../src/plan-check.js';

const card = (extra = {}) => ({ id: 1, titulo: 'Chips na busca', tipo: 'fatia', tamanho: null, cobre: ['R3'], ...extra });
const text = (delivery, notes = '') => `---\nid: 1\ntipo: fatia     # fatia | correcao\n---\n# 1\n\n## O que entrega\n\n${delivery}\n\n## Fora\n\nnada\n\n## Notas\n\n${notes}\n`;

test('risk: card curto, com um requisito e sem nada sensível, vai sem plano', () => {
  assert.equal(classify(card(), text('Digitar #tag vira chip.')).path, 'leve');
});

test('risk: longo, com vários requisitos ou tocando algo sensível, é fatia', () => {
  assert.equal(classify(card(), text('x'.repeat(700))).path, 'fatia');
  assert.match(classify(card({ cobre: ['R1', 'R2'] }), text('curto')).reasons[0], /cobre 2 requisitos/);
  assert.match(classify(card(), text('Apagar a lista escolhida.')).reasons.join(), /apaga ou remove/);
  assert.match(classify(card(), text('curto', 'O token do Karakeep fica salvo.')).reasons.join(), /credencial/);
  assert.match(classify(card(), text('Três protótipos.')).reasons.join(), /escolha do dono/);
  assert.equal(classify(card(), text('Usa a API do Karakeep para ler as tags.')).path, 'leve', 'usar uma API não é mudar um contrato');
});

test('risk: o tamanho do card manda, e correção e release não passam pela regra', () => {
  assert.equal(classify(card({ tamanho: 'normal' }), text('curto')).path, 'fatia');
  assert.equal(classify(card({ tamanho: 'pequeno' }), text('x'.repeat(900))).path, 'leve');
  assert.equal(classify(card({ tipo: 'correcao' }), text('curto')).path, 'correcao');
});

test('risk: grava o tamanho no card, com ou sem a linha', () => {
  assert.match(setCardSize(text('a'), 'pequeno'), /^tipo: fatia {5}# fatia \| correcao\ntamanho: pequeno\n/m);
  const withLine = '---\ntipo: fatia\ntamanho:        # pequeno | normal\n---\n';
  assert.equal(setCardSize(withLine, 'normal'), '---\ntipo: fatia\ntamanho: normal        # pequeno | normal\n---\n'.replace('normal        #', 'normal #'));
});

test('coluna: card pequeno sem plano vai da implementação à verificação, sem passar pelo plano', () => {
  const small = { id: 1, tipo: 'fatia', tamanho: 'pequeno', coluna: 'start' };
  const slice = (verification) => ({ hasPlan: false, pendencias: { owner: 0, agent: 0 }, pendingAmendments: [], lastVerification: verification });
  const column = (verification, pr = null, autonomy = 'guiado') => computeColumn({ card: small, branch: 'slice/1-x', pr, slice: slice(verification), autonomy });
  assert.equal(column(null).detail, 'implementando (card pequeno, sem plano)');
  assert.equal(column({ result: 'reprovado', file: 'verification-r1.md' }).detail, 'corrigindo o que a verificação apontou');
  const pr = { state: 'OPEN', url: 'u' };
  assert.equal(column({ result: 'aprovado', checklistOpen: 1, file: 'v' }, pr).reason, 'teste');
  assert.equal(column({ result: 'aprovado', checklistOpen: 0, file: 'v' }, pr, 'piloto').column, 'agente');
  const normal = computeColumn({ card: { ...small, tamanho: null }, branch: 'slice/1-x', pr: null, slice: slice(null) });
  assert.equal(normal.detail, 'planejando', 'sem o tamanho, continua pedindo plano');
});

test('check-plan: avisa o plano e o Desenho longos, sem contar as Respostas às críticas', () => {
  const plan = `## Desenho\n\n${'d'.repeat(11 * 1024)}\n\n## Respostas às críticas\n\n${'r'.repeat(30 * 1024)}\n`;
  const size = planSize(plan);
  assert.ok(size.plan < 12 && size.design > 10);
  const warnings = checkPlan(plan).warnings;
  assert.ok(warnings.some((w) => /^Desenho longo: 11 KB/.test(w)));
  assert.ok(!warnings.some((w) => /^plano longo/.test(w)));
  assert.ok(checkPlan(`## Desenho\n\n${'d'.repeat(21 * 1024)}\n`).warnings.some((w) => /^plano longo: 21 KB/.test(w)));
});

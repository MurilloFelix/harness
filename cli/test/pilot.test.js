import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeColumn } from '../src/column.js';
import { DEFAULT_PARAMS, fromYaml } from '../src/config.js';
import { mergeChecks } from '../src/merge-command.js';
import { autonomyOf, autonomyWarnings } from '../src/pilot.js';

const params = { ...DEFAULT_PARAMS, autonomy: 'piloto', integration: 'dev', stable: 'main' };
const layout = { silent: false, workspace: false };
const card = (extra = {}) => ({ id: 10, tipo: 'fatia', coluna: 'start', depende: [], repos: [], autonomia: null, ...extra });
const verification = { n: 2, file: 'verification-r2.md', result: 'aprovado', checklistOpen: 3, checklistDone: 0, commit: 'abc1234' };
const slice = (extra = {}) => ({
  hasPlan: true,
  planStatus: 'implementado',
  planChanged: false,
  pendingAmendments: [],
  lastCritique: { verdict: 'aprovado' },
  lastVerification: verification,
  pendencias: { owner: 0, agent: 0 },
  ...extra,
});
const green = [{ conclusion: 'SUCCESS' }];
const pr = (extra = {}) => ({ number: 7, state: 'OPEN', baseRefName: 'dev', mergeable: 'MERGEABLE', statusCheckRollup: green, url: 'https://pr/7', ...extra });

test('config: autonomy aceita guiado e piloto; o padrão é guiado', () => {
  assert.equal(fromYaml('').params.autonomy, 'guiado');
  assert.equal(fromYaml('autonomy: piloto\n').params.autonomy, 'piloto');
  const { params: wrong, warnings } = fromYaml('autonomy: solto\n');
  assert.equal(wrong.autonomy, 'guiado');
  assert.match(warnings[0], /guiado ou piloto/);
});

test('autonomia: o card troca o modo do projeto, e o piloto não vale sem dev nem no repositório do time', () => {
  assert.equal(autonomyOf(card(), params, layout).mode, 'piloto');
  assert.equal(autonomyOf(card({ autonomia: 'guiado' }), params, layout).mode, 'guiado');
  assert.equal(autonomyOf(card({ autonomia: 'piloto' }), { ...params, autonomy: 'guiado' }, layout).mode, 'piloto');
  const sameBranch = autonomyOf(card(), { ...params, integration: 'main' }, layout);
  assert.equal(sameBranch.mode, 'guiado');
  assert.match(sameBranch.blocked, /só do dono/);
  assert.equal(autonomyOf(card(), params, { silent: true, workspace: false }).mode, 'guiado');
  const warnings = autonomyWarnings([card({ autonomia: 'solto' })], { ...params, integration: 'main' }, layout);
  assert.equal(warnings.length, 2);
});

test('coluna no piloto: verificação aprovada com PR aberto é do agente, mesmo com checklist manual aberta', () => {
  const base = { card: card(), branch: 'slice/10-x', slice: slice(), autonomy: 'piloto' };
  const result = computeColumn({ ...base, pr: pr() });
  assert.deepEqual([result.column, result.detail], ['agente', 'mergear na integração (harness merge)']);
  assert.equal(computeColumn({ ...base, pr: pr({ statusCheckRollup: [{ conclusion: 'FAILURE' }] }) }).detail, 'o CI do PR falhou: corrigir antes do merge');
  assert.equal(computeColumn({ ...base, pr: pr({ statusCheckRollup: [{ status: 'IN_PROGRESS' }] }) }).detail, 'esperando o CI para mergear');
  assert.equal(computeColumn({ ...base, autonomy: 'guiado', pr: pr() }).reason, 'teste');
  const fix = computeColumn({ card: card({ tipo: 'correcao' }), branch: 'fix/10-x', slice: slice({ hasPlan: false }), pr: pr(), autonomy: 'piloto' });
  assert.equal(fix.column, 'agente');
  assert.equal(computeColumn({ ...base, pr: pr({ state: 'MERGED' }) }).column, 'feito');
});

const ready = {
  card: card(),
  mode: { mode: 'piloto' },
  pr: pr(),
  slice: slice(),
  params,
  cardOnBranch: { coluna: 'feito' },
  changedSinceVerified: ['.harness/board/cards/10-x.md'],
};
const failing = (input) => mergeChecks(input).filter((check) => !check.ok).map((check) => check.text);

test('merge: com tudo certo, nenhuma condição falha', () => {
  assert.deepEqual(failing(ready), []);
  // Sem CI, vale a verificação aprovada (o verificador roda a regressão).
  assert.deepEqual(failing({ ...ready, pr: pr({ statusCheckRollup: [] }) }), []);
});

test('merge: cada condição que falta para o merge', () => {
  const cases = [
    [{ mode: { mode: 'guiado' } }, /o merge é do dono/],
    [{ card: card({ tipo: 'release' }) }, /release/],
    [{ pr: null }, /nenhum PR aberto/],
    [{ pr: pr({ baseRefName: 'main' }) }, /não para a integração/],
    [{ pr: pr({ mergeable: 'CONFLICTING' }) }, /conflito/],
    [{ pr: pr({ mergeable: 'UNKNOWN' }) }, /ainda não calculou/],
    [{ pr: pr({ statusCheckRollup: [{ conclusion: 'FAILURE' }] }) }, /CI do PR falhou/],
    [{ slice: slice({ pendencias: { owner: 1, agent: 0 } }) }, /pergunta\(s\) aberta\(s\) para o dono/],
    [{ cardOnBranch: { coluna: 'start' } }, /coluna: feito/],
    [{ slice: slice({ lastVerification: { ...verification, result: 'reprovado' } }) }, /não está APROVADO/],
    [{ slice: slice({ planChanged: true }) }, /plano mudou/],
    [{ changedSinceVerified: ['src/app.js', '.harness/board/cards/10-x.md'] }, /o código mudou depois do commit verificado .*src\/app\.js/],
    [{ changedSinceVerified: null }, /não achei o commit verificado/],
  ];
  for (const [change, pattern] of cases) {
    const problems = failing({ ...ready, ...change });
    assert.ok(problems.some((text) => pattern.test(text)), `${JSON.stringify(change)} → ${JSON.stringify(problems)}`);
  }
});

test('merge de correção: sem CI, só com a Verificação do projeto passando aqui', () => {
  const fix = { ...ready, card: card({ tipo: 'correcao' }), slice: slice({ hasPlan: false, lastVerification: null }), pr: pr({ statusCheckRollup: [] }) };
  assert.deepEqual(failing(fix), ['sem CI: falta rodar a Verificação do projeto']);
  assert.deepEqual(failing({ ...fix, localVerification: { ok: true } }), []);
  assert.match(failing({ ...fix, localVerification: { ok: false, failed: 'npm test' } })[0], /npm test/);
  assert.deepEqual(failing({ ...fix, pr: pr() }), []);
});

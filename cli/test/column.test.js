import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeColumn } from '../src/column.js';

const card = (extra = {}) => ({ id: 10, tipo: 'fatia', coluna: 'start', depende: [], ...extra });
const slice = (extra = {}) => ({
  hasPlan: true,
  planStatus: 'em-critica',
  pendingAmendments: [],
  lastCritique: null,
  lastVerification: null,
  pendencias: { owner: 0, agent: 0 },
  ...extra,
});
const open = { state: 'OPEN', url: 'https://pr/1' };
const approved = (checklistOpen) => ({ n: 2, file: 'verification-r2.md', result: 'aprovado', checklistOpen, checklistDone: 1 });
const withBranch = (extra) => computeColumn({ card: card(), branch: 'slice/10-x', pr: null, slice: slice(), ...extra });

test('sem branch: colunas do dono valem como estão', () => {
  for (const coluna of ['ideias', 'backlog', 'start', 'feito', 'descartado']) {
    assert.equal(computeColumn({ card: card({ coluna }), branch: null }).column, coluna);
  }
});

test('sem branch: start com dependência aberta fica bloqueado', () => {
  const result = computeColumn({ card: card({ depende: [3, 4] }), branch: null, openDependencies: [3, 4] });
  assert.deepEqual(result, { column: 'bloqueado', detail: 'espera #3, #4' });
});

test('card de tela: fica com o dono até o PR, e a tag só vale em correção', () => {
  const tela = card({ tipo: 'correcao', tags: ['tela'] });
  const column = (extra) => computeColumn({ card: tela, branch: 'fix/10-x', pr: null, slice: null, autonomy: 'piloto', ...extra });
  assert.equal(column({ branch: null }).reason, 'tela');
  assert.equal(column({ branch: null, openDependencies: [3] }).column, 'bloqueado');
  assert.equal(column().reason, 'tela');
  assert.equal(column({ pr: undefined }).reason, 'tela');
  assert.equal(column({ pr: open }).column, 'agente', 'com o PR aberto, o piloto mergeia');
  assert.equal(column({ pr: open, autonomy: 'guiado' }).reason, 'merge');
  assert.equal(computeColumn({ card: card({ tags: ['tela'] }), branch: null }).column, 'start');
  assert.equal(computeColumn({ card: { ...tela, coluna: 'ideias' }, branch: null }).column, 'ideias');
});

test('sem branch: coluna desconhecida vira ideias com aviso', () => {
  const result = computeColumn({ card: card({ coluna: 'fazendo' }), branch: null });
  assert.equal(result.column, 'ideias');
  assert.match(result.warning, /fazendo/);
});

test('linha 1: PR mergeado é feito, mesmo com pendência aberta', () => {
  const result = withBranch({ pr: { state: 'MERGED' }, slice: slice({ pendencias: { owner: 1, agent: 0 } }) });
  assert.equal(result.column, 'feito');
});

test('linha 2: PR fechado sem merge é decisão do dono', () => {
  const result = withBranch({ pr: { state: 'CLOSED', url: 'u' } });
  assert.equal(result.column, 'dono');
  assert.equal(result.reason, 'decisao');
});

test('linha 3 vem antes da 4: pergunta ao dono ganha de pedido ao agente', () => {
  const result = withBranch({ slice: slice({ pendencias: { owner: 1, agent: 1 } }) });
  assert.equal(result.reason, 'decisao');
  assert.equal(result.file, 'pendencias.md');
});

test('linha 4: pedido do dono em aberto é do agente, mesmo com PR e verificação aprovada', () => {
  const result = withBranch({ pr: open, slice: slice({ pendencias: { owner: 0, agent: 1 }, lastVerification: approved(0) }) });
  assert.equal(result.column, 'agente');
});

test('linha 5: emenda sem aprovação é do dono', () => {
  const result = withBranch({ slice: slice({ planStatus: 'em-implementacao', pendingAmendments: ['E2'] }) });
  assert.deepEqual([result.column, result.reason, result.detail], ['dono', 'emenda', 'E2']);
});

test('linhas 6 e 7: verificação aprovada com PR aberto é merge ou teste pela checklist', () => {
  const merge = withBranch({ pr: open, slice: slice({ planStatus: 'implementado', lastVerification: approved(0) }) });
  const teste = withBranch({ pr: open, slice: slice({ planStatus: 'implementado', lastVerification: approved(2) }) });
  assert.deepEqual([merge.reason, merge.file, merge.link], ['merge', 'verification-r2.md', 'https://pr/1']);
  assert.equal(teste.reason, 'teste');
});

test('verificação aprovada sem PR é do agente (abrir o PR)', () => {
  const result = withBranch({ pr: null, slice: slice({ planStatus: 'implementado', lastVerification: approved(0) }) });
  assert.deepEqual([result.column, result.detail], ['agente', 'verificando ou abrindo o PR']);
});

test('sem gh, a verificação aprovada vai para o dono com aviso', () => {
  const result = withBranch({ pr: undefined, slice: slice({ planStatus: 'implementado', lastVerification: approved(1) }) });
  assert.equal(result.reason, 'teste');
  assert.match(result.warning, /sem gh/);
});

test('linha 9: plano aprovado ou implementando é do agente', () => {
  assert.equal(withBranch({ slice: slice({ planStatus: 'aprovado' }) }).detail, 'esperando trilha');
  assert.equal(withBranch({ slice: slice({ planStatus: 'em-implementacao' }) }).detail, 'implementando');
});

test('linha 8: plano aprovado com dependência aberta (planejado com o épico) fica bloqueado; em implementação, não', () => {
  const waiting = withBranch({ slice: slice({ planStatus: 'aprovado' }), openDependencies: [12, 13] });
  assert.deepEqual([waiting.column, waiting.detail], ['bloqueado', 'plano aprovado; espera #12, #13']);
  // Já implementando, a dependência não muda nada: ela só segura o começo.
  assert.equal(withBranch({ slice: slice({ planStatus: 'em-implementacao' }), openDependencies: [12] }).detail, 'implementando');
  // Ainda planejando, o card planeja: o /plan-epic escreve o plano antes de a dependência entrar.
  assert.equal(withBranch({ slice: slice({ planStatus: 'em-critica' }), openDependencies: [12] }).column, 'agente');
});

test('linha 9 ganha da 10: plano aprovado não volta para o dono pela crítica', () => {
  const result = withBranch({ slice: slice({ planStatus: 'aprovado', lastCritique: { verdict: 'aprovado' } }) });
  assert.equal(result.column, 'agente');
});

test('linha 10: crítica aprovada com plano não aprovado é do dono', () => {
  for (const verdict of ['aprovado', 'aprovado-com-ressalvas']) {
    const result = withBranch({ slice: slice({ lastCritique: { verdict } }) });
    assert.deepEqual([result.reason, result.file], ['plano', 'plan.md']);
  }
});

test('linha 11: crítica pedindo revisão, rascunho ou sem plano é do agente', () => {
  assert.equal(withBranch({ slice: slice({ lastCritique: { verdict: 'precisa-revisao' } }) }).detail, 'revisando o plano');
  assert.equal(withBranch({ slice: slice({ hasPlan: false, planStatus: null }) }).detail, 'planejando');
});

test('correção: PR aberto é merge, senão é do agente', () => {
  const fix = card({ tipo: 'correcao' });
  const base = { card: fix, branch: 'fix/10-x', slice: slice({ hasPlan: false }) };
  assert.equal(computeColumn({ ...base, pr: open }).reason, 'merge');
  assert.equal(computeColumn({ ...base, pr: null }).detail, 'corrigindo');
});

test('release: PR aberto, mergeado e sem PR', () => {
  const release = card({ tipo: 'release' });
  assert.equal(computeColumn({ card: release, releasePr: open }).reason, 'release');
  assert.equal(computeColumn({ card: release, releasePr: { state: 'MERGED' } }).column, 'feito');
  assert.equal(computeColumn({ card: release, releasePr: null }).detail, 'abrir o PR de release');
  assert.equal(computeColumn({ card: card({ tipo: 'release', coluna: 'backlog' }), releasePr: null }).column, 'backlog');
});

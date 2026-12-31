import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { computeColumn } from '../src/column.js';
import { DEFAULT_PARAMS, fromYaml } from '../src/config.js';
import { ciStillMissing, mergeChecks } from '../src/merge-command.js';
import { autonomyOf, autonomyWarnings } from '../src/pilot.js';
import { approvePlan, irreversibleDecisions } from '../src/edits.js';
import { openChecklistItems, pilotDecisions, releaseOpenItems, withReleaseTest } from '../src/release.js';
import { makeTemp } from './temp.js';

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

// --- o teste do release e as decisões irreversíveis ---

test('checklist manual: só os itens abertos, com as linhas de baixo e o ambiente do título', () => {
  const text = [
    '- **Resultado:** APROVADO',
    '',
    '## Checklist manual (dono do projeto, Firefox)',
    '',
    '- [x] **M1:** já testado',
    '- [ ] **M2:** abrir o popup',
    '  1. clicar no ícone',
    '- [ ] **E1:** conferir o print',
    '',
    '## git status',
    '- [ ] fora da checklist',
  ].join('\n');
  const items = openChecklistItems(text);
  assert.deepEqual(items.map((item) => [item.environment, item.key, item.body]), [
    ['dono do projeto, Firefox', 'M2', ['  1. clicar no ícone']],
    ['dono do projeto, Firefox', 'E1', []],
  ]);
});

test('decisões: as do piloto vão para o release, e só a irreversível para o plano', () => {
  const plan = (status) => `- **Status:** ${status}\n\n## Decisões para o dono (na aprovação)\n\n- **<decisão>:** modelo.\n- **Ordenar por data:** porque sim.\n- **Apagar o cache antigo** (irreversível)**:** some o que o usuário salvou.\n`;
  assert.deepEqual(pilotDecisions(plan('Aprovado pelo piloto (2026-12-19)')).length, 2);
  assert.deepEqual(pilotDecisions(plan('Aprovado (2026-12-19)')), []);
  assert.equal(irreversibleDecisions(plan('Em crítica')).length, 1);
  assert.match(approvePlan(plan('Em crítica'), '2026-12-19', { pilot: true }), /^- \*\*Status:\*\* Aprovado pelo piloto \(2026-12-19\)$/m);
  const column = computeColumn({ card: card(), branch: 'slice/10-x', pr: null, slice: slice({ planStatus: 'em-critica', lastVerification: null, irreversible: [] }), autonomy: 'piloto' });
  assert.equal(column.detail, 'aprovar o plano pelo piloto (harness approve --auto)');
  const held = computeColumn({ card: card(), branch: 'slice/10-x', pr: null, slice: slice({ planStatus: 'em-critica', lastVerification: null, irreversible: ['x'] }), autonomy: 'piloto' });
  assert.equal(held.reason, 'plano');
});

test('teste do release: gravar de novo guarda o que o dono marcou, e o release espera o teste', () => {
  const test1 = {
    items: [{ card: 5, environment: 'Firefox', key: 'M2', text: '**M2:** abrir o popup', body: ['  1. clicar'] }],
    decisions: [{ card: 5, text: '**Ordenar por data:** porque sim.' }],
  };
  const first = withReleaseTest('---\nid: 9\ntipo: release\n---\n\n# 9: release\n', test1);
  assert.match(first, /### Firefox\n\n- \[ \] \*\*#5 M2:\*\* abrir o popup\n {2}1\. clicar/);
  assert.equal(releaseOpenItems(first), 2);
  const marked = first.replace('- [ ] **#5 M2:**', '- [x] **#5 M2:**');
  const again = withReleaseTest(marked, test1);
  assert.equal(releaseOpenItems(again), 1);
  assert.equal(again.match(/## Teste do release/g).length, 1, 'a seção é trocada, não repetida');
  const release = card({ tipo: 'release', coluna: 'start', releaseOpen: 1 });
  assert.equal(computeColumn({ card: release, releasePr: { state: 'OPEN', url: 'u' } }).reason, 'teste-release');
  assert.equal(computeColumn({ card: { ...release, releaseOpen: 0 }, releasePr: { state: 'OPEN', url: 'u' } }).reason, 'release');
});

// --- de ponta a ponta, com git e a CLI ---

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));
const harness = (repo, ...args) => execFileSync('node', [BIN, ...args, '--repo', repo], { encoding: 'utf8', stdio: 'pipe' });

function pilotProject(t) {
  const root = makeTemp('harness-piloto-');
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-C', root, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8', stdio: 'pipe' });
  const write = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const cardText = (id, slug, fields) => `---\nid: ${id}\ntitulo: Card ${id}\ntipo: ${fields.tipo ?? 'fatia'}\nepico: ${fields.epico ?? ''}\ncoluna: ${fields.coluna}\ndepende: []\n---\n\n# ${id}\n`;
  git('init', '-q', '-b', 'main');
  write('.harness/harness.yml', 'integration_branch: dev\nstable_branch: main\nautonomy: piloto\nowner: dono\n');
  write('.harness/board/cards/5-pronto.md', cardText(5, 'pronto', { coluna: 'backlog' }));
  write('.harness/board/epics/e1.md', '---\ntitulo: Épico 1\nstatus: quebrado\n---\n\n# Épico 1\n');
  git('add', '.');
  git('commit', '-q', '-m', 'inicio');
  git('switch', '-q', '-c', 'dev');
  write('.harness/board/cards/5-pronto.md', cardText(5, 'pronto', { coluna: 'feito' }));
  write('.harness/plans/5-pronto/plan.md', '- **Status:** Aprovado pelo piloto (2026-12-19)\n\n## Decisões para o dono (na aprovação)\n\n- **Ordenar por data:** porque sim.\n');
  write('.harness/plans/5-pronto/verification-r1.md', '- **Resultado:** APROVADO\n\n## Checklist manual (dono, Firefox)\n\n- [ ] **M1:** abrir o popup\n');
  write('.harness/board/cards/1-um.md', cardText(1, 'um', { coluna: 'backlog', epico: 'e1' }));
  write('.harness/board/cards/2-dois.md', cardText(2, 'dois', { coluna: 'ideias', epico: 'e1' }));
  write('.harness/board/cards/4-plano.md', cardText(4, 'plano', { coluna: 'start' }));
  write('.harness/board/cards/9-release.md', cardText(9, 'release', { coluna: 'start', tipo: 'release' }));
  git('add', '.');
  git('commit', '-q', '-m', 'dev');
  git('worktree', 'add', '-q', '-b', 'slice/4-plano', '.worktrees/4-plano');
  const plan = '- **Status:** Em crítica\n\n## Decisões para o dono (na aprovação)\n\n- **Ordenar por data:** porque sim.\n';
  write('.worktrees/4-plano/.harness/plans/4-plano/plan.md', plan);
  write('.worktrees/4-plano/.harness/plans/4-plano/critique-r1.md', '- **Veredito:** APROVADO\n');
  return { root, write };
}

test('piloto de ponta a ponta: liberar o épico, aprovar o plano sem o dono e gravar o teste do release', (t) => {
  const { root, write } = pilotProject(t);
  assert.match(harness(root, 'move', '--epic', 'e1', 'start'), /épico e1 liberado: #1 no Start/);
  assert.match(fs.readFileSync(path.join(root, '.harness/board/cards/2-dois.md'), 'utf8'), /coluna: ideias/, 'o que está em Ideias fica');

  const before = JSON.parse(harness(root, 'status', '--json', '--no-gh')).cards.find((entry) => entry.id === 4);
  assert.equal(before.detail, 'aprovar o plano pelo piloto (harness approve --auto)');
  assert.match(harness(root, 'approve', '4', '--auto'), /aprovado pelo piloto/);
  assert.match(fs.readFileSync(path.join(root, '.worktrees/4-plano/.harness/plans/4-plano/plan.md'), 'utf8'), /Aprovado pelo piloto/);

  write('.worktrees/4-plano/.harness/plans/4-plano/plan.md', '- **Status:** Em crítica\n\n## Decisões para o dono (na aprovação)\n\n- **Apagar o cache** (irreversível)**:** some o salvo.\n');
  assert.throws(() => harness(root, 'approve', '4', '--auto'), (error) => /decisão irreversível/.test(error.stderr));

  assert.match(harness(root, 'release-test', '9', '--write'), /1 item\(ns\) manual\(is\) e 1 decisão/);
  const release = fs.readFileSync(path.join(root, '.harness/board/cards/9-release.md'), 'utf8');
  assert.match(release, /- \[ \] \*\*#5 M1:\*\* abrir o popup/);
  assert.match(release, /- \[ \] \*\*#5:\*\* \*\*Ordenar por data:\*\*/);
  const board = JSON.parse(harness(root, 'status', '--json', '--no-gh'));
  assert.deepEqual(board.releaseTest, { items: 1, tests: 1, decisions: 1, cards: 1 });
});

test('teste do release: compara com a estável do GitHub, não com a cópia local parada', (t) => {
  const { root } = pilotProject(t);
  const git = (...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: 'pipe' });
  const items = () => JSON.parse(harness(root, 'release-test', '--json')).items.length;
  assert.equal(items(), 1);
  // O release foi mergeado no GitHub (squash: outro commit, mesmo conteúdo), e a main local não andou.
  const released = git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit-tree', 'dev^{tree}', '-p', 'main', '-m', 'release').trim();
  git('update-ref', 'refs/remotes/origin/main', released);
  assert.equal(items(), 0, 'o que já foi lançado não volta');
  assert.equal(JSON.parse(harness(root, 'status', '--json', '--no-gh')).releaseTest.items, 0);
  // A local à frente da remota (release feito aqui, sem push) vale.
  git('update-ref', 'refs/remotes/origin/main', 'main');
  git('update-ref', 'refs/heads/main', released);
  assert.equal(items(), 0);
});

test('piloto: no modo guiado, nem a aprovação automática nem o merge', (t) => {
  const { root, write } = pilotProject(t);
  write('.harness/harness.yml', 'integration_branch: dev\nstable_branch: main\nautonomy: guiado\nowner: dono\n');
  assert.throws(() => harness(root, 'approve', '4', '--auto'), (error) => /modo guiado/.test(error.stderr));
  assert.throws(() => harness(root, 'merge', '4', '--dry-run'), (error) => /modo guiado: o merge é do dono/.test(error.stdout));
});

test('todo motivo da coluna Com você tem texto no guia, no quadro em texto e na página', async () => {
  const source = fs.readFileSync(fileURLToPath(new URL('../src/column.js', import.meta.url)), 'utf8');
  const reasons = [...new Set([...source.matchAll(/owner\('([\w-]+)'/g)].map((match) => match[1]))];
  assert.ok(reasons.includes('teste-release'));
  const { OWNER_ACTIONS } = await import('../src/guide.js');
  const { REASONS: TEXT } = await import('../src/format.js');
  const { REASONS: PAGE } = await import('../web/lib.js');
  for (const reason of reasons) {
    assert.equal(typeof OWNER_ACTIONS[reason], 'function', `guia: ${reason}`);
    assert.ok(TEXT[reason], `harness status: ${reason}`);
    assert.ok(PAGE[reason], `página: ${reason}`);
  }
});

test('merge: o CI que ainda não apareceu no PR não vale como projeto sem CI', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  const fresh = pr({ statusCheckRollup: [], updatedAt: '2026-12-29T11:59:30Z' });
  const old = pr({ statusCheckRollup: [], updatedAt: '2026-12-29T11:50:00Z' });
  const workflows = ['on:\n  pull_request:\n'];
  assert.equal(ciStillMissing({ pr: fresh, workflows, now }), true);
  assert.equal(ciStillMissing({ pr: old, workflows, now }), false, 'passado o prazo, o CI não roda neste PR');
  assert.equal(ciStillMissing({ pr: fresh, workflows: [], now }), false, 'projeto sem workflow');
  assert.equal(ciStillMissing({ pr: fresh, workflows: ['on: workflow_dispatch'], now }), false);
  assert.equal(ciStillMissing({ pr: pr({ updatedAt: fresh.updatedAt }), workflows, now }), false, 'o CI já respondeu');

  assert.match(failing({ ...ready, pr: fresh, ciMissing: true }).join(), /ainda não apareceu/);
  const fix = { ...ready, card: card({ tipo: 'correcao' }), pr: fresh, ciMissing: true };
  assert.equal(failing(fix).length, 1, 'na correção também espera, em vez de rodar a Verificação aqui');
});

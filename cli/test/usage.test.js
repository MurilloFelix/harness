import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readRuns, recordRun, runEntry } from '../src/runs.js';
import { agentRun } from '../src/transcript.js';
import { addUsageRow, compareModels, compareUsage, countContinuations, normalizeRole, parseCount, parseDuration, parseUsage, summarizeUsage } from '../src/usage.js';
import { makeTemp } from './temp.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));

test('consumo: números e durações como as pessoas escrevem', () => {
  assert.deepEqual(['48.210', '48,210', '48210', '48k', '1.5k', '—', 'muito'].map(parseCount), [48210, 48210, 48210, 48000, 1500, null, null]);
  assert.deepEqual(['190s', '3m10s', '3min', '1h2m', '190', 'x', ''].map(parseDuration), [190, 190, 180, 3720, 190, null, null]);
});

test('consumo: o arquivo nasce com o cabeçalho, e as linhas se somam por papel', () => {
  let text = addUsageRow(null, { title: '7 Som', date: '2026-11-29', role: 'plan-critic', file: 'critique-r1.md', tokens: 48210, tools: 23, seconds: 190 });
  assert.match(text, /^# Consumo: 7 Som\n/);
  assert.match(text, /\| 2026-11-29 \| plan-critic \| critique-r1\.md \| 48210 \| 23 \| 3m10s \| — \| — \| — \|\n$/);
  text = addUsageRow(text, { title: 'x', date: '2026-11-29', role: 'plan-critic', tokens: 30000 });
  text = addUsageRow(text, { title: 'x', date: '2026-11-30', role: 'slice-implementer', tokens: 120000, seconds: 900 });
  const rows = parseUsage(text);
  assert.deepEqual(rows.map((row) => [row.role, row.file, row.tokens, row.seconds]), [
    ['plan-critic', 'critique-r1.md', 48210, 190],
    ['plan-critic', null, 30000, null],
    ['slice-implementer', null, 120000, 900],
  ]);
  const summary = summarizeUsage(rows);
  assert.deepEqual([summary.calls, summary.tokens, summary.seconds], [3, 198210, 1090]);
  assert.deepEqual(summary.byRole['plan-critic'], { calls: 2, tokens: 78210, seconds: 190 });
  assert.throws(() => addUsageRow(null, { title: 'x', date: 'd', role: 'plan-critic', tokens: 0 }), /inteiro positivo/);
});

test('consumo: a média por fatia ignora as que não têm nada', () => {
  const slice = (byRole) => ({ summary: summarizeUsage(Object.entries(byRole).map(([role, tokens]) => ({ role, tokens, seconds: null }))) });
  const comparison = compareUsage([slice({ 'plan-critic': 100, 'plan-verifier': 50 }), slice({ 'plan-critic': 300 }), slice({})]);
  assert.deepEqual(comparison, {
    slices: 2,
    averageTokens: 225,
    byRole: {
      'plan-critic': { slices: 2, averageTokens: 200, averageCalls: 1, tokensPerCall: 200 },
      'plan-verifier': { slices: 1, averageTokens: 50, averageCalls: 1, tokensPerCall: 50 },
    },
  });
});

test('consumo: o papel anotado de qualquer jeito soma no papel certo, com o modelo quando ele aparece', () => {
  const noted = {
    critic: 'plan-critic',
    'plan-critic (emenda E1, r2)': 'plan-critic',
    verifier: 'plan-verifier',
    implementer: 'slice-implementer',
    'slice-implementer (haiku)': 'slice-implementer (haiku)',
    'slice-implementer (E2)': 'slice-implementer',
    'general-purpose (revisão 3)': 'plano',
    'tech lead (plano, general-purpose)': 'plano',
    'revisão (general-purpose)': 'plano',
    'general-purpose (emenda E1)': 'plano',
    'plan-author': 'plano',
    'orquestrador': 'orquestrador',
  };
  assert.deepEqual(Object.fromEntries(Object.keys(noted).map((role) => [role, normalizeRole(role)])), noted);

  const text = addUsageRow(null, { title: 'x', date: 'd', role: 'general-purpose (revisão 2)', tokens: 250000 });
  assert.match(text, /| d | plano | — | 250000 |/, 'o --add já grava o papel padronizado');
  const rows = parseUsage(`${text}| d | critic | critique-r1.md | 100 | — | — |
| d | plan-critic (emenda E1) | critique-e1-r1.md | 300 | — | — |
`);
  assert.deepEqual(rows.map((row) => [row.role, row.noted]), [['plano', 'plano'], ['plan-critic', 'critic'], ['plan-critic', 'plan-critic (emenda E1)']]);
  const comparison = compareUsage([{ summary: summarizeUsage(rows) }]);
  assert.deepEqual(comparison.byRole['plan-critic'], { slices: 1, averageTokens: 400, averageCalls: 2, tokensPerCall: 200 });
});

test('consumo: um agente continuado conta só o que o contexto cresceu, em qualquer fatia', () => {
  // Um arquivo de antes da coluna Agente ganha as colunas novas no cabeçalho, e a linha antiga continua lida.
  const old = '# Consumo: 3 X\n\n| Data | Papel | Arquivo | Tokens | Ferramentas | Duração |\n|---|---|---|---|---|---|\n| d | plan-critic | critique-r1.md | 100 | — | — |\n';
  const text = addUsageRow(old, { title: 'x', date: 'd', role: 'plano', file: 'plan.md', tokens: 161000, agent: 'a1' });
  assert.match(text, /\| Data \| Papel \| Arquivo \| Tokens \| Ferramentas \| Duração \| Agente \| Modelo \| Esforço \|\n\|(---\|){9}\n/);
  assert.match(text, /\| d \| plano \| plan\.md \| 161000 \| — \| — \| a1 \| — \| — \|\n$/);
  assert.deepEqual(parseUsage(text).map((row) => [row.role, row.tokens, row.agent]), [['plan-critic', 100, null], ['plano', 161000, 'a1']]);

  // As chamadas do autor a1 em duas fatias, fora de ordem; o b2 foi chamado uma vez só e conta inteiro.
  const cardA = [{ role: 'plano', tokens: 161000, agent: 'a1' }, { role: 'plano', tokens: 185000, agent: 'a1' }, { role: 'plan-critic', tokens: 90000, agent: null }];
  const cardB = [{ role: 'plano', tokens: 353000, agent: 'a1' }, { role: 'plano', tokens: 225000, agent: 'a1' }, { role: 'plano', tokens: 170000, agent: 'b2' }];
  countContinuations([...cardB, ...cardA]);
  assert.deepEqual(cardA.map((row) => [row.tokens, row.context]), [[161000, 161000], [24000, 185000], [90000, undefined]]);
  assert.deepEqual(cardB.map((row) => [row.tokens, row.context]), [[128000, 353000], [40000, 225000], [170000, undefined]]);
  // O total do autor a1 é o maior contexto que ele teve, não a soma das quatro chamadas.
  assert.equal([...cardA, ...cardB].filter((row) => row.agent === 'a1').reduce((sum, row) => sum + row.tokens, 0), 353000);
});

let repo;
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
// A casa do Harness e a do Claude Code, longe das de verdade.
let home;
const harness = (...args) => execFileSync('node', [BIN, ...args, '--repo', repo], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, HARNESS_HOME: home, CLAUDE_CONFIG_DIR: path.join(home, 'claude') } });
const transcript = (id, lines) => {
  const dir = path.join(home, 'claude', 'projects', 'p', 's', 'subagents');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `agent-${id}.jsonl`), lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n'));
};
const answer = (model, effort) => ({ type: 'assistant', message: { model }, effort });

before(() => {
  repo = makeTemp('harness-usage-');
  home = makeTemp('harness-usage-home-');
  git('init', '-q', '-b', 'dev');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  write('docs/board/cards/1-som.md', '---\nid: 1\ntitulo: Som\ncoluna: start\n---\n# 1: Som\n');
  write('docs/board/cards/3-mudo.md', '---\nid: 3\ntitulo: Mudo\ncoluna: start\n---\n# 3: Mudo\n');
  write('docs/board/cards/2-volume.md', '---\nid: 2\ntitulo: Volume\ncoluna: feito\n---\n# 2: Volume\n');
  // O card 2 já foi mergeado: a pasta da fatia está na integração.
  write('docs/plans/2-volume/usage.md', '# Consumo: 2 Volume\n\n| Data | Papel | Arquivo | Tokens | Ferramentas | Duração |\n|---|---|---|---|---|---|\n| 2026-11-20 | plan-critic | critique-r1.md | 60.000 | 20 | 2m |\n| 2026-11-21 | slice-implementer | — | 140.000 | 80 | 20m |\n');
  git('add', '.');
  git('commit', '-q', '-m', 'quadro');
  git('worktree', 'add', '-q', '-b', 'slice/1-som', path.join(repo, '.worktrees', '1-som'));
  git('worktree', 'add', '-q', '-b', 'slice/3-mudo', path.join(repo, '.worktrees', '3-mudo'));
});

after(() => [repo, home].forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

test('harness usage: anota no worktree, mostra a fatia e compara com a já mergeada', () => {
  assert.match(harness('usage', '1', '--add', 'plan-critic', '--tokens', '40k', '--tools', '18', '--duration', '2m30s', '--file', 'critique-r1.md'), /plan-critic, 40\.000 tokens/);
  const file = path.join(repo, '.worktrees/1-som/docs/plans/1-som/usage.md');
  assert.match(fs.readFileSync(file, 'utf8'), /\| plan-critic \| critique-r1\.md \| 40000 \| 18 \| 2m30s \|/);
  const one = JSON.parse(harness('usage', '1', '--json'));
  assert.equal(one.summary.tokens, 40000);
  const all = JSON.parse(harness('usage', '--json'));
  assert.deepEqual(all.slices.map((slice) => [slice.id, slice.summary.tokens]), [[1, 40000], [2, 200000]]);
  assert.equal(all.comparison.averageTokens, 120000);
  assert.match(harness('usage'), /Média por fatia: 120\.000 tokens \(2 fatia\(s\)\)/);
  assert.throws(() => harness('usage', '2', '--add', 'plan-critic', '--tokens', '1'), (error) => /não tem branch/.test(error.stderr));
  assert.throws(() => harness('usage', '1', '--add', 'plan-critic'), (error) => /diga os tokens/.test(error.stderr));
});

test('harness usage: o autor continuado em dois cards conta o contexto dele uma vez só', () => {
  assert.match(harness('usage', '1', '--add', 'plano', '--tokens', '160000', '--file', 'plan.md', '--agent', 'a1'), /do agente a1/);
  harness('usage', '1', '--add', 'plano', '--tokens', '185000', '--file', 'plan.md', '--agent', 'a1');
  harness('usage', '3', '--add', 'plano', '--tokens', '225000', '--file', 'plan.md', '--agent', 'a1');
  assert.match(fs.readFileSync(path.join(repo, '.worktrees/3-mudo/docs/plans/3-mudo/usage.md'), 'utf8'), /\| plano \| plan\.md \| 225000 \| — \| — \| a1 \|/);
  const all = JSON.parse(harness('usage', '--json'));
  const plano = Object.fromEntries(all.slices.map((slice) => [slice.id, slice.summary.byRole.plano?.tokens]));
  assert.deepEqual(plano, { 1: 185000, 2: undefined, 3: 40000 });
  // A fatia 3 sozinha também desconta: a chamada anterior do autor está na pasta do card 1.
  assert.equal(JSON.parse(harness('usage', '3', '--json')).summary.tokens, 40000);
  assert.match(harness('usage', '3'), /40\.000 tokens .*\(continuação; contexto 225\.000\)/);
});

test('consumo: compara cada papel por modelo e esforço, só com as linhas que os dizem', () => {
  const row = (role, tokens, model = null, effort = null, seconds = 60) => ({ role, tokens, model, effort, seconds });
  const groups = compareModels([
    [row('plano', 100, 'claude-opus-5-5', 'high'), row('plano', 300, 'claude-opus-5-5', 'high'), row('plano', 999)],
    [row('plano', 200, 'claude-opus-5-5', 'high'), row('plano (sonnet)', 90, 'claude-sonnet-5-6', 'high'), row('plano', 50, 'claude-opus-5-5', 'medium')],
  ]);
  assert.deepEqual(groups.map((entry) => [entry.role, entry.model, entry.effort, entry.calls, entry.slices, entry.tokensPerCall]), [
    ['plano', 'claude-opus-5-5', 'high', 3, 2, 200],
    ['plano', 'claude-opus-5-5', 'medium', 1, 1, 50],
    ['plano', 'claude-sonnet-5-6', 'high', 1, 1, 90],
  ]);
});

test('transcrição: o último modelo de verdade e o esforço; sem ela, ou com um id estranho, null', () => {
  transcript('t1', [{ type: 'user' }, answer('claude-opus-5-5', 'high'), answer('claude-opus-5-6', 'medium'), answer('<synthetic>'), '{"type":"assistant","mess']);
  const base = path.join(home, 'claude', 'projects');
  assert.deepEqual(agentRun('t1', base), { model: 'claude-opus-5-6', effort: 'medium' });
  assert.equal(agentRun('nada', base), null);
  assert.equal(agentRun('../t1', base), null);
  assert.equal(agentRun('t1', path.join(home, 'não existe')), null);
});

test('harness usage: a versão e o esforço saem da transcrição do agente, e dá para dizê-los à mão', () => {
  transcript('v1', [answer('claude-sonnet-5-6', 'medium')]);
  assert.match(harness('usage', '3', '--add', 'plan-verifier', '--tokens', '70000', '--agent', 'v1'), /claude-sonnet-5-6 em medium/);
  harness('usage', '3', '--add', 'plan-critic', '--tokens', '90000', '--model', 'claude-opus-5-6', '--effort', 'high');
  const text = fs.readFileSync(path.join(repo, '.worktrees/3-mudo/docs/plans/3-mudo/usage.md'), 'utf8');
  assert.match(text, /\| v1 \| claude-sonnet-5-6 \| medium \|\n/);
  assert.match(text, /\| — \| claude-opus-5-6 \| high \|\n/);
  assert.match(harness('usage'), /Por modelo e esforço[^]*plan-critic +claude-opus-5-6\/high +90\.000 tokens/);
  assert.throws(() => harness('usage', '3', '--add', 'plano', '--tokens', '1', '--effort', 'muito'), (error) => /esforço inválido/.test(error.stderr));
});

test('sessões do harness run: gravadas por projeto e card, com os modelos e o custo', () => {
  const file = path.join(home, 'runs.jsonl');
  const result = { num_turns: 12, duration_ms: 90_000, total_cost_usd: 1.5, modelUsage: { 'claude-sonnet-5-6': { inputTokens: 1, cacheReadInputTokens: 20, cacheCreationInputTokens: 300, outputTokens: 4000, costUSD: 1.5 } } };
  const root = JSON.parse(harness('status', '--json', '--no-gh')).root;
  recordRun(runEntry({ project: root, card: 1, effort: 'medium', result }), file);
  recordRun(runEntry({ project: root, card: 1, result }), file);
  recordRun(runEntry({ project: 'outro', card: 1, result }), file);
  fs.appendFileSync(file, 'linha quebrada\n');
  const runs = readRuns(root, file);
  assert.equal(runs.length, 2);
  assert.deepEqual([runs[0].turns, runs[0].seconds, runs[0].effort, runs[0].models['claude-sonnet-5-6'].tokens], [12, 90, 'medium', 4321]);
  assert.match(harness('usage'), /#1 +2 sessão\(ões\) +24 turnos +3m +US\$ 3,00 +claude-sonnet-5-6/);
  assert.deepEqual(readRuns(root, path.join(home, 'nada.jsonl')), []);
});

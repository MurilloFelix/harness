import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { addUsageRow, compareUsage, parseCount, parseDuration, parseUsage, summarizeUsage } from '../src/usage.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));

test('consumo: números e durações como as pessoas escrevem', () => {
  assert.deepEqual(['48.210', '48,210', '48210', '48k', '1.5k', '—', 'muito'].map(parseCount), [48210, 48210, 48210, 48000, 1500, null, null]);
  assert.deepEqual(['190s', '3m10s', '3min', '1h2m', '190', 'x', ''].map(parseDuration), [190, 190, 180, 3720, 190, null, null]);
});

test('consumo: o arquivo nasce com o cabeçalho, e as linhas se somam por papel', () => {
  let text = addUsageRow(null, { title: '7 Som', date: '2026-11-29', role: 'plan-critic', file: 'critique-r1.md', tokens: 48210, tools: 23, seconds: 190 });
  assert.match(text, /^# Consumo: 7 Som\n/);
  assert.match(text, /\| 2026-11-29 \| plan-critic \| critique-r1\.md \| 48210 \| 23 \| 3m10s \|\n$/);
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
  assert.deepEqual(comparison, { slices: 2, averageTokens: 225, byRole: { 'plan-critic': { slices: 2, averageTokens: 200 }, 'plan-verifier': { slices: 1, averageTokens: 50 } } });
});

let repo;
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const harness = (...args) => execFileSync('node', [BIN, ...args, '--repo', repo], { encoding: 'utf8' });

before(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-usage-'));
  git('init', '-q', '-b', 'dev');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  write('docs/board/cards/1-som.md', '---\nid: 1\ntitulo: Som\ncoluna: start\n---\n# 1: Som\n');
  write('docs/board/cards/2-volume.md', '---\nid: 2\ntitulo: Volume\ncoluna: feito\n---\n# 2: Volume\n');
  // O card 2 já foi mergeado: a pasta da fatia está na integração.
  write('docs/plans/2-volume/usage.md', '# Consumo: 2 Volume\n\n| Data | Papel | Arquivo | Tokens | Ferramentas | Duração |\n|---|---|---|---|---|---|\n| 2026-11-20 | plan-critic | critique-r1.md | 60.000 | 20 | 2m |\n| 2026-11-21 | slice-implementer | — | 140.000 | 80 | 20m |\n');
  git('add', '.');
  git('commit', '-q', '-m', 'quadro');
  git('worktree', 'add', '-q', '-b', 'slice/1-som', path.join(repo, '.worktrees', '1-som'));
});

after(() => fs.rmSync(repo, { recursive: true, force: true }));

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

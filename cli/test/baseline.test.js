import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareRuns, formatBaseline, parseBaseline, verificationCommands } from '../src/baseline.js';
import { countTests } from '../src/test-count.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));

test('contagem: o resumo de cada ferramenta', () => {
  const pick = (output) => {
    const found = countTests(output);
    return found && [found.passed, found.failed, found.skipped, found.total, found.runners.join()];
  };
  assert.deepEqual(pick('ℹ tests 160\nℹ pass 158\nℹ fail 1\nℹ skipped 1\nℹ todo 0'), [158, 1, 1, 160, 'node']);
  assert.deepEqual(pick('test result: ok. 12 passed; 0 failed; 1 ignored; 0 measured\n\ntest result: FAILED. 3 passed; 2 failed; 0 ignored;'), [15, 2, 1, 18, 'cargo']);
  assert.deepEqual(pick('Tests:       1 failed, 2 skipped, 40 passed, 43 total'), [40, 1, 2, 43, 'jest']);
  assert.deepEqual(pick('\x1b[32m Tests  1 failed | 40 passed | 2 skipped (43)\x1b[0m'), [40, 1, 2, 43, 'vitest']);
  assert.deepEqual(pick('===== 40 passed, 1 skipped, 2 failed, 1 error in 0.12s ====='), [40, 3, 1, 44, 'pytest']);
  assert.deepEqual(pick('  40 passing (2s)\n  1 pending\n  2 failing'), [40, 2, 1, 43, 'mocha']);
  assert.deepEqual(pick('Failed!  - Failed: 1, Passed: 40, Skipped: 0, Total: 41'), [40, 1, 0, 41, 'dotnet']);
  assert.deepEqual(pick('=== RUN TestA\n--- PASS: TestA (0.00s)\n--- FAIL: TestB (0.00s)\n--- SKIP: TestC'), [1, 1, 1, 3, 'go']);
  assert.equal(countTests('Compiling deckify v0.1.0\n    Finished dev'), null);
});

test('comandos: o bloco da Verificação, sem comentário, marcador do modelo nem linha vazia', () => {
  const agents = [
    '# AGENTS',
    '',
    '## Verificação',
    '',
    'Rode antes.',
    '',
    '```sh',
    '# formatação',
    'cargo fmt --check',
    '<comando de testes>',
    '',
    'RUSTDOCFLAGS="-D warnings" \\',
    '  cargo doc',
    'npm test',
    '```',
    '',
    '## Formatação',
    '```sh',
    'cargo fmt',
    '```',
  ].join('\n');
  assert.deepEqual(verificationCommands(agents), ['cargo fmt --check', 'RUSTDOCFLAGS="-D warnings" cargo doc', 'npm test']);
  assert.deepEqual(verificationCommands('# sem seção'), []);
});

test('baseline: o arquivo volta igual, inclusive comando com barra vertical', () => {
  const text = formatBaseline({
    title: '7 Som',
    date: '2026-11-29',
    commit: 'abc1234',
    results: [
      { command: 'npm test | tee log', exit: 0, tests: { passed: 40, failed: 0, skipped: 1, total: 41 } },
      { command: 'cargo build', exit: 0, tests: null },
    ],
  });
  assert.deepEqual(parseBaseline(text), {
    date: '2026-11-29',
    commit: 'abc1234',
    rows: [
      { command: 'npm test | tee log', exit: 0, tests: { passed: 40, failed: 0, skipped: 1, total: 41 } },
      { command: 'cargo build', exit: 0, tests: null },
    ],
  });
});

test('regressão: só o que piorou conta; o novo e o diferente, não', () => {
  const t = (passed, failed = 0, skipped = 0) => ({ passed, failed, skipped, total: passed + failed + skipped });
  const before = [
    { command: 'npm test', exit: 0, tests: t(40) },
    { command: 'cargo test', exit: 0, tests: t(10) },
    { command: 'cargo build', exit: 0, tests: null },
    { command: 'lint', exit: 1, tests: null },
  ];
  const compared = compareRuns(before, [
    { command: 'npm   test', exit: 0, tests: t(45, 0, 2) },
    { command: 'cargo test', exit: 1, tests: t(8, 2) },
    { command: 'cargo build', exit: 0, tests: null },
    { command: 'lint', exit: 1, tests: null },
    { command: 'npm run e2e', exit: 0, tests: t(3) },
  ]);
  assert.deepEqual(
    compared.map((entry) => [entry.status, entry.problems.length, (entry.warnings ?? []).length]),
    [
      ['ok', 0, 1],
      ['regressao', 3, 0],
      ['ok', 0, 0],
      ['ok', 0, 1],
      ['novo', 0, 0],
    ],
  );
  assert.match(compared[0].warnings[0], /2 teste\(s\) a mais pulado/);
  assert.deepEqual(compared[1].problems, ['passava e agora falha', '2 teste(s) a menos passando (10 → 8)', '2 falha(s) a mais (0 → 2)']);
  assert.match(compared[3].warnings[0], /já falhava no baseline/);
});

let repo;
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: 'pipe' });
const worktree = () => path.join(repo, '.worktrees', '1-som');
const harness = (...args) => execFileSync('node', [BIN, ...args, '--repo', repo], { encoding: 'utf8', stdio: 'pipe' });

// Um "runner" que imprime o resumo do node --test a partir de um arquivo com as contagens.
const RUNNER = [
  "const [pass, fail] = require('fs').readFileSync('counts.txt', 'utf8').trim().split(' ').map(Number);",
  'console.log(`ℹ tests ${pass + fail}\\nℹ pass ${pass}\\nℹ fail ${fail}`);',
  'process.exit(fail ? 1 : 0);',
  '',
].join('\n');

before(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-baseline-'));
  git('init', '-q', '-b', 'dev');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  fs.mkdirSync(path.join(repo, 'docs/board/cards'), { recursive: true });
  fs.writeFileSync(path.join(repo, 'docs/board/cards/1-som.md'), '---\nid: 1\ntitulo: Som\ncoluna: start\n---\n');
  fs.writeFileSync(path.join(repo, 'runner.js'), RUNNER);
  fs.writeFileSync(path.join(repo, 'counts.txt'), '5 0\n');
  fs.writeFileSync(path.join(repo, 'AGENTS.md'), '# A\n\n## Verificação\n\n```sh\nnode runner.js\nnode -e "process.exit(0)"\n```\n');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('worktree', 'add', '-q', '-b', 'slice/1-som', worktree());
});

after(() => fs.rmSync(repo, { recursive: true, force: true }));

test('harness baseline e regression: grava antes, compara no fim e acusa o que piorou', () => {
  assert.throws(() => harness('regression', '1'), (error) => /não tem baseline/.test(error.stderr));
  assert.match(harness('baseline', '1'), /ok {6}node runner\.js {2}\(5 passaram, 0 falharam, 0 pulados\)/);
  const file = path.join(worktree(), 'docs/plans/1-som/baseline.md');
  assert.match(fs.readFileSync(file, 'utf8'), /\| 1 \| `node runner\.js` \| 0 \| 5 \| 0 \| 0 \| 5 \|/);
  assert.throws(() => harness('baseline', '1'), (error) => /já tem baseline/.test(error.stderr), 'grava uma vez só');

  fs.writeFileSync(path.join(worktree(), 'counts.txt'), '7 0\n');
  assert.match(harness('regression', '1'), /Resultado: sem regressão\./);

  fs.writeFileSync(path.join(worktree(), 'counts.txt'), '4 1\n');
  assert.throws(
    () => harness('regression', '1'),
    (error) =>
      error.status === 1 &&
      /PIOROU {2}node runner\.js/.test(error.stdout) &&
      /1 teste\(s\) a menos passando \(5 → 4\)/.test(error.stdout) &&
      /REGRESSÃO em 1 comando/.test(error.stdout),
  );
});

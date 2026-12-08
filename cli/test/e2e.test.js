import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { HARNESS_ROOT } from '../src/install.js';
import { makeTemp } from './temp.js';

// De ponta a ponta, pela CLI e com o template de verdade, nos quatro formatos de projeto:
// normal, silencioso, workspace e o antigo (`docs/`), instalado pelo Harness de antes da
// `.harness/` e levado ao formato novo pelo `harness update`. Em cada um, as partes que já
// divergiram entre si (o quadro, o install, o update, o aviso de core atrás e a trava) têm de
// concordar: instalado agora, nada a fazer, nenhum aviso falso, a trava ligada.

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));
// O último Harness no formato antigo (#23): os projetos instalados por ele têm o `docs/`.
const LEGACY_HARNESS = '136a37c';

function tempDir(t, prefix) {
  const dir = makeTemp(prefix);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(root, file, text) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}

function harnessEnv(t) {
  const home = tempDir(t, 'harness-e2e-home-');
  return { ...process.env, HARNESS_HOME: home, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
}

const run = (env, bin, cwd, ...args) => execFileSync('node', [bin, ...args], { cwd, env, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });

const gitIn = (dir) => (...args) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function repo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const git = gitIn(dir);
  git('init', '-q', '-b', 'main');
  write(dir, 'src/app.js', 'código\n');
  git('add', '.');
  git('commit', '-q', '-m', 'app');
  return git;
}

const card = (fields = {}) =>
  `---\n${Object.entries({ id: 1, titulo: 'Login', tipo: 'fatia', coluna: 'start', depende: '[]', ...fields })
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n')}\n---\n\n# Login\n`;

function guard(env, cwd, command) {
  const output = execFileSync('node', [BIN, 'guard'], { cwd, env: { ...env, CLAUDE_PROJECT_DIR: cwd }, input: JSON.stringify({ tool_name: 'Bash', cwd, tool_input: { command } }), encoding: 'utf8' });
  return output ? JSON.parse(output).hookSpecificOutput : null;
}

// O que vale em todo formato, logo depois de instalar (ou migrar).
function checkInstalled(env, root, { mode, settings, code }) {
  assert.equal(JSON.parse(run(env, BIN, root, 'config', '--json')).mode, mode);

  const board = JSON.parse(run(env, BIN, root, 'status', '--json', '--no-gh'));
  assert.equal(board.layout.legacy, false);
  assert.equal(board.cards.find((entry) => entry.id === 1)?.column, 'start', 'o card aparece no quadro');
  assert.deepEqual(
    board.warnings.filter((warning) => /core estão atrás|repos:|diga em que repositório|gh indisponível/.test(warning)),
    [],
    'nenhum aviso falso',
  );

  const update = run(env, BIN, root, 'update', '--dry-run');
  assert.doesNotMatch(update, /^\s+(core|projeto)\s+(criar|atualizar|acrescentar|remover|mover)\b/m, 'instalado agora: o update não tem o que fazer');
  assert.match(update, /\d+ igual/);

  const hooks = JSON.parse(fs.readFileSync(path.join(root, settings), 'utf8')).hooks.PreToolUse;
  assert.ok(hooks.some((group) => group.hooks.some((hook) => hook.command === 'harness guard')), `a trava está no ${settings}`);
  assert.equal(guard(env, code, 'git push --force origin main')?.permissionDecision, 'deny', 'a trava recusa o push forçado');
  assert.equal(guard(env, code, 'git push -u origin feature/x'), null, 'e deixa o push normal');

  run(env, BIN, root, 'next');
}

test('ponta a ponta, formato normal: o Harness entra no git do projeto, com a trava', (t) => {
  const env = harnessEnv(t);
  const root = tempDir(t, 'harness-e2e-normal-');
  repo(root);
  run(env, BIN, root, 'install', '.');
  write(root, '.harness/board/cards/1-login.md', card());
  checkInstalled(env, root, { mode: 'normal', settings: '.claude/settings.json', code: root });
  gitIn(root)('add', '-A');
  assert.equal(guard(env, root, 'git commit -m "Harness"'), null, 'no formato normal, o Harness é do projeto: o commit segue');
});

test('ponta a ponta, modo silencioso: nada no git do time, e a trava segura o commit do Harness', (t) => {
  const env = harnessEnv(t);
  const root = tempDir(t, 'harness-e2e-silent-');
  const git = repo(root);
  run(env, BIN, root, 'install', '.', '--silent');
  write(root, '.harness/board/cards/1-login.md', card({ branch: 'feature/APP-1-login', ticket: 'APP-1' }));
  assert.equal(git('status', '--porcelain'), '', 'o git do time não vê nada');
  checkInstalled(env, root, { mode: 'silent', settings: '.claude/settings.local.json', code: root });
  assert.equal(guard(env, root, 'git add -f .harness')?.permissionDecision, 'deny');
  git('add', '-f', '.harness', 'CLAUDE.local.md');
  assert.equal(guard(env, root, 'git commit -m "app"')?.permissionDecision, 'deny', 'o commit levaria o Harness para o git do time');
  git('reset', '-q');
  assert.equal(git('status', '--porcelain'), '');
});

test('ponta a ponta, workspace: o quadro acima dos repositórios, que continuam limpos', (t) => {
  const env = harnessEnv(t);
  const root = tempDir(t, 'harness-e2e-ws-');
  const app = repo(path.join(root, 'app'));
  const pipeline = repo(path.join(root, 'pipeline'));
  run(env, BIN, root, 'install', '.', '--workspace');
  write(root, '.harness/board/cards/1-login.md', card({ repo: 'app', branch: 'feature/APP-1-login' }));
  assert.equal(app('status', '--porcelain'), '');
  assert.equal(pipeline('status', '--porcelain'), '');
  checkInstalled(env, root, { mode: 'workspace', settings: '.claude/settings.json', code: path.join(root, 'app') });
  assert.deepEqual(JSON.parse(run(env, BIN, path.join(root, 'app'), 'status', '--json', '--no-gh')).layout.repos, ['app', 'pipeline'], 'de dentro de um repositório, o quadro é o do workspace');
});

test('ponta a ponta, formato antigo: o projeto do Harness de antes da .harness/ vai para o formato novo pelo update', (t) => {
  // O Harness antigo sai do histórico do git deste repositório (o CI clona com o histórico).
  let archive;
  try {
    archive = execFileSync('git', ['-C', HARNESS_ROOT, 'archive', LEGACY_HARNESS, 'cli', 'template'], { maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    t.skip(`o commit ${LEGACY_HARNESS} não está no clone (raso?)`);
    return;
  }
  const old = tempDir(t, 'harness-e2e-old-harness-');
  execFileSync('tar', ['-x', '-C', old], { input: archive });
  const oldBin = path.join(old, 'cli', 'bin', 'harness.js');

  const env = harnessEnv(t);
  const root = tempDir(t, 'harness-e2e-legacy-');
  const git = repo(root);
  run(env, oldBin, root, 'install', '.');
  assert.ok(fs.existsSync(path.join(root, 'docs', 'workflow.md')) && fs.existsSync(path.join(root, 'harness.yml')), 'o Harness antigo instala em docs/');
  write(root, 'docs/board/cards/1-login.md', card());
  git('add', '-A');
  git('commit', '-q', '-m', 'Harness antigo');

  const before = JSON.parse(run(env, BIN, root, 'status', '--json', '--no-gh'));
  assert.equal(before.layout.legacy, true);
  assert.equal(before.cards.find((entry) => entry.id === 1)?.column, 'start', 'o Harness novo lê o quadro antigo');
  assert.ok(before.warnings.some((warning) => /core estão atrás/.test(warning)), 'e acusa o core atrás, que é de verdade');

  run(env, BIN, root, 'update', '.');
  git('add', '-A');
  git('commit', '-q', '-m', 'migra');
  assert.ok(!fs.existsSync(path.join(root, 'docs', 'workflow.md')) && !fs.existsSync(path.join(root, 'harness.yml')), 'o docs/ e o harness.yml da raiz saíram');
  assert.ok(fs.existsSync(path.join(root, '.harness', 'board', 'cards', '1-login.md')), 'o card foi junto');
  checkInstalled(env, root, { mode: 'normal', settings: '.claude/settings.json', code: root });
});

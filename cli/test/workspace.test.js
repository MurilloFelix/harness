import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { verificationCommands } from '../src/baseline.js';
import { loadBoard, locateSlice, openProject } from '../src/board.js';
import { coreDrift, mainCheckout, readRegistry, register } from '../src/install.js';
import { projectList } from '../src/web/server.js';
import { planPrune } from '../src/prune.js';
import { layoutOf, projectDir } from '../src/layout.js';
import { makeTemp } from './temp.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };

function tempDir(t, prefix) {
  const dir = makeTemp(prefix);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(root, file, text) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}

const gitIn = (dir) => (...args) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const cli = (...args) => execFileSync('node', [BIN, ...args], { encoding: 'utf8', env: { ...ENV, HARNESS_HOME: os.tmpdir() }, stdio: 'pipe' });

const card = (id, slug, fields) =>
  `---\n${Object.entries({ id, titulo: `Card ${id}`, tipo: 'fatia', depende: '[]', ...fields })
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n')}\n---\n\n# ${id}\n`;

// Uma pasta com dois repositórios do time, como a RD/CI-CD, e o Harness instalado acima deles.
function workspace(t) {
  const root = tempDir(t, 'harness-ws-');
  for (const name of ['app', 'pipeline']) {
    const git = gitIn(path.join(root, name));
    fs.mkdirSync(path.join(root, name));
    git('init', '-q', '-b', 'main');
    write(root, `${name}/README.md`, `${name}\n`);
    git('add', '.');
    git('commit', '-q', '-m', name);
  }
  write(root, 'notas/leia.txt', 'não é repositório\n');
  const output = cli('install', root, '--workspace');
  return { root, output };
}

test('workspace: a instalação fica acima dos repositórios, que não mudam nada', (t) => {
  const { root, output } = workspace(t);
  assert.match(output, /\(workspace\)/);
  assert.match(output, /workspace com 2 repositório\(s\): app, pipeline/);
  for (const name of ['app', 'pipeline']) assert.equal(gitIn(path.join(root, name))('status', '--porcelain'), '', `${name} intocado`);
  assert.ok(fs.existsSync(path.join(root, '.harness/.git')), 'a .harness/ tem git próprio');
  assert.match(fs.readFileSync(path.join(root, '.harness/harness.yml'), 'utf8'), /^repos: \[app, pipeline\]$/m);
  assert.match(fs.readFileSync(path.join(root, 'CLAUDE.md'), 'utf8'), /@\.harness\/guide\.md/);
  assert.ok(!fs.existsSync(path.join(root, '.github')), 'sem PR template');
  assert.ok(!fs.existsSync(path.join(root, '.gitignore')));
  const layout = layoutOf(root);
  assert.equal(layout.workspace, true);
  assert.deepEqual(layout.repos, ['app', 'pipeline']);
  assert.match(cli('update', root), /Já está em dia com o Harness/);
});

test('workspace: recusa uma pasta que é repositório, ou sem repositório dentro', (t) => {
  const repo = tempDir(t, 'harness-ws-');
  gitIn(repo)('init', '-q');
  assert.throws(() => cli('install', repo, '--workspace'), (error) => /use --silent/.test(error.stdout));
  const empty = tempDir(t, 'harness-ws-');
  assert.throws(() => cli('install', empty, '--workspace'), (error) => /Nenhuma subpasta/.test(error.stdout));
});

test('sem --workspace, o install recusa uma pasta que não é repositório, e aponta o workspace se ela tiver repositórios', (t) => {
  const empty = tempDir(t, 'harness-ws-');
  assert.throws(() => cli('install', empty), (error) => error.status === 1 && /não é um repositório git\. Rode `git init`/.test(error.stdout));
  assert.ok(!fs.existsSync(path.join(empty, '.harness')), 'nada instalado');

  const projects = tempDir(t, 'harness-ws-');
  fs.mkdirSync(path.join(projects, 'deckify'));
  gitIn(path.join(projects, 'deckify'))('init', '-q');
  assert.throws(() => cli('install', projects), (error) => /tem repositórios dentro \(deckify\).*--workspace/.test(error.stdout));
  assert.ok(!fs.existsSync(path.join(projects, 'CLAUDE.md')), 'nada instalado');

  cli('install', empty, '--force');
  assert.ok(fs.existsSync(path.join(empty, '.harness/manifest.json')), 'com --force, instala mesmo assim');
});

test('workspace: o card diz o repositório, e a mesma branch em dois repositórios são duas fatias', (t) => {
  const { root } = workspace(t);
  write(root, '.harness/board/cards/1-cache.md', card(1, 'cache', { coluna: 'start', repo: 'pipeline', branch: 'feature/APP-1-cache' }));
  write(root, '.harness/board/cards/2-tela.md', card(2, 'tela', { coluna: 'start', repo: 'app', branch: 'feature/APP-1-cache' }));
  write(root, '.harness/board/cards/3-sem-repo.md', card(3, 'sem-repo', { coluna: 'start' }));
  write(root, '.harness/board/cards/4-errado.md', card(4, 'errado', { coluna: 'start', repo: 'outro' }));
  gitIn(path.join(root, 'pipeline'))('worktree', 'add', '-q', '-b', 'feature/APP-1-cache', path.join(root, '.worktrees', 'pipeline', 'APP-1-cache'));
  write(root, '.harness/plans/1-cache/plan.md', '- **Status:** Em crítica\n');

  const prs = { [path.join(root, 'pipeline')]: [{ number: 9, state: 'MERGED', headRefName: 'feature/APP-1-cache', baseRefName: 'main', title: 'x', url: 'u' }], [path.join(root, 'app')]: [] };
  const board = loadBoard(root, { pullRequestsFor: (dir) => prs[dir] ?? [] });
  const byId = (id) => board.cards.find((entry) => entry.id === id);
  assert.equal(byId(1).repo, 'pipeline');
  assert.equal(byId(1).branch, 'feature/APP-1-cache');
  assert.equal(byId(1).worktree, path.join(root, '.worktrees', 'pipeline', 'APP-1-cache'));
  assert.equal(byId(1).pr.number, 9, 'o PR vem do repositório do card');
  assert.equal(byId(2).branch, null, 'no app a branch não existe: o PR do pipeline não vale para ele');
  assert.equal(byId(2).pr, null);
  assert.ok(board.warnings.some((warning) => /#3: diga em que repositório/.test(warning)));
  assert.ok(board.warnings.some((warning) => /#4: repo "outro" não está no repos/.test(warning)));

  const project = openProject(path.join(root, 'pipeline'));
  assert.equal(project.root, path.resolve(root), 'de dentro de um repositório, o projeto é o workspace');
  assert.equal(locateSlice(project, project.cards.find((entry) => entry.id === 1)).dir, path.join(root, '.harness', 'plans', '1-cache'));
  assert.equal(projectDir(path.join(root, '.worktrees', 'pipeline', 'APP-1-cache')), path.resolve(root));

  const pruned = planPrune(root, { pullRequestsFor: (dir) => prs[dir] ?? [] });
  assert.deepEqual(pruned.merged.map((entry) => [entry.id, entry.repoDir]), [[1, path.join(root, 'pipeline')]]);
});

test('workspace: com um repositório só, o card não precisa dizer qual', (t) => {
  const root = tempDir(t, 'harness-ws-');
  fs.mkdirSync(path.join(root, 'app'));
  gitIn(path.join(root, 'app'))('init', '-q', '-b', 'main');
  gitIn(path.join(root, 'app'))('commit', '-q', '--allow-empty', '-m', 'app');
  cli('install', root, '--workspace');
  write(root, '.harness/board/cards/1-tela.md', card(1, 'tela', { coluna: 'start' }));
  gitIn(path.join(root, 'app'))('branch', 'slice/1-tela');
  const board = loadBoard(root, { useGitHub: false });
  assert.equal(board.cards[0].branch, 'slice/1-tela');
  assert.equal(board.cards[0].repo, 'app');
  assert.deepEqual(board.warnings.filter((warning) => /repo/.test(warning)), []);
});

test('workspace: harness next e harness status rodam da pasta do workspace e de dentro de um repositório', (t) => {
  const { root } = workspace(t);
  assert.match(cli('next', '--repo', root, '--no-gh'), /adaptado|\/adopt/);
  assert.doesNotMatch(cli('next', '--repo', path.join(root, 'app'), '--no-gh'), /não é um repositório git/);
  assert.match(cli('status', '--repo', path.join(root, 'app'), '--no-gh'), /Trilhas/);
});

test('Verificação por repositório: a subseção do repositório vale; sem ela, o primeiro bloco', () => {
  const text = [
    '## Verificação', '',
    '```sh', 'npm test', '```', '',
    '### app', '', '```sh', 'yarn lint', 'yarn test', '```', '',
    '### `pipeline`', '', '```sh', 'make test', '```', '',
    '## Formatação', '', '```sh', 'npm run fmt', '```',
  ].join('\n');
  assert.deepEqual(verificationCommands(text, 'app'), ['yarn lint', 'yarn test']);
  assert.deepEqual(verificationCommands(text, 'pipeline'), ['make test']);
  assert.deepEqual(verificationCommands(text, 'outro'), ['npm test']);
  assert.deepEqual(verificationCommands(text), ['npm test']);
});

test('o registro de projetos só lista os que ainda têm o Harness', (t) => {
  const home = tempDir(t, 'harness-home-');
  const installed = tempDir(t, 'harness-ws-');
  write(installed, '.harness/manifest.json', '{"files":{}}');
  const legacy = tempDir(t, 'harness-ws-');
  write(legacy, 'docs/workflow.md', '# fluxo\n');
  const removed = tempDir(t, 'harness-ws-');
  write(home, 'projects.json', JSON.stringify([installed, removed, legacy, path.join(home, 'apagada')]));
  const before = process.env.HARNESS_HOME;
  process.env.HARNESS_HOME = home;
  t.after(() => (before === undefined ? delete process.env.HARNESS_HOME : (process.env.HARNESS_HOME = before)));
  assert.deepEqual(readRegistry(), [installed, legacy]);
});

test('o registro troca um worktree pelo checkout principal: o mesmo projeto não aparece duas vezes', (t) => {
  const home = tempDir(t, 'harness-home-');
  const main = tempDir(t, 'harness-ws-');
  const git = gitIn(main);
  git('init', '-q', '-b', 'main');
  write(main, '.harness/manifest.json', '{"files":{}}');
  git('add', '.');
  git('commit', '-q', '-m', 'inicio');
  const worktree = path.join(main, '.worktrees', 'harness-update');
  git('worktree', 'add', '-q', '-b', 'chore/harness-update', worktree);
  const before = process.env.HARNESS_HOME;
  process.env.HARNESS_HOME = home;
  t.after(() => (before === undefined ? delete process.env.HARNESS_HOME : (process.env.HARNESS_HOME = before)));

  assert.equal(mainCheckout(worktree), main);
  assert.equal(mainCheckout(main), main);
  write(home, 'projects.json', JSON.stringify([main, worktree]));
  assert.deepEqual(readRegistry(), [main]);
  write(home, 'projects.json', '[]');
  register(worktree);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'projects.json'), 'utf8')), [main]);
  assert.deepEqual(projectList(worktree), [main]);
});

test('workspace: o core atrás não acusa o PR template, que o workspace não instala', (t) => {
  const { root } = workspace(t);
  assert.deepEqual(coreDrift(root), []);
  assert.ok(!loadBoard(root, { useGitHub: false }).warnings.some((warning) => /core estão atrás/.test(warning)));
});

test('workspace: card em dois repositórios tem uma branch e um PR em cada, e só fica feito com os dois mergeados', (t) => {
  const { root } = workspace(t);
  write(root, '.harness/board/cards/5-junto.md', card(5, 'junto', { coluna: 'start', repo: '[app, pipeline]' }));
  write(root, '.harness/board/cards/6-meio-errado.md', card(6, 'meio-errado', { coluna: 'start', repo: '[app, outro]' }));
  const worktree = (name) => path.join(root, '.worktrees', name, '5-junto');
  for (const name of ['app', 'pipeline']) gitIn(path.join(root, name))('worktree', 'add', '-q', '-b', 'slice/5-junto', worktree(name));
  write(root, '.harness/plans/5-junto/plan.md', '- **Status:** Implementado (aprovado em 2026-12-09)\n');
  write(root, '.harness/plans/5-junto/verification-r1.md', '- **Resultado:** APROVADO\n');

  const pr = (number, state) => [{ number, state, headRefName: 'slice/5-junto', baseRefName: 'main', title: 'x', url: `u${number}` }];
  const load = (app, pipeline) => {
    const prs = { [path.join(root, 'app')]: app, [path.join(root, 'pipeline')]: pipeline };
    return loadBoard(root, { pullRequestsFor: (dir) => prs[dir] ?? [] }).cards.find((entry) => entry.id === 5);
  };

  const open = load(pr(1, 'MERGED'), pr(2, 'OPEN'));
  assert.equal(open.repo, 'app, pipeline');
  assert.deepEqual(open.prs.map((item) => [item.repo, item.number, item.state]), [['app', 1, 'MERGED'], ['pipeline', 2, 'OPEN']]);
  assert.equal(open.pr.number, 2, 'o estado do card é o do PR que falta mergear');
  assert.notEqual(open.column, 'feito');
  assert.equal(load(pr(1, 'OPEN'), []).pr, null, 'um repositório ainda sem PR: o agente precisa abrir');
  assert.equal(load(pr(1, 'MERGED'), pr(2, 'MERGED')).column, 'feito');
  assert.equal(load(pr(1, 'CLOSED'), pr(2, 'OPEN')).pr.state, 'CLOSED', 'fechado sem merge num deles é decisão do dono');

  const board = loadBoard(root, { useGitHub: false });
  assert.ok(board.warnings.some((warning) => /#6: repo "outro" não está no repos/.test(warning)));
  assert.ok(!board.warnings.some((warning) => /#6: repo "app"/.test(warning)));

  const prs = { [path.join(root, 'app')]: pr(1, 'MERGED'), [path.join(root, 'pipeline')]: pr(2, 'OPEN') };
  const pruned = planPrune(root, { pullRequestsFor: (dir) => prs[dir] ?? [] });
  assert.deepEqual(pruned.merged.map((entry) => [entry.id, entry.repoName]), [[5, 'app']], 'cada repositório é limpo quando o PR dele é mergeado');

  // O baseline roda a Verificação de cada repositório no worktree dele, num arquivo por repositório.
  write(root, '.harness/project.md', ['## Verificação', '', '### app', '', '```sh', 'echo app-ok', '```', '', '### pipeline', '', '```sh', 'echo pipeline-ok', '```', ''].join('\n'));
  const report = JSON.parse(cli('baseline', '5', '--json', '--repo', root));
  assert.deepEqual(report.repos.map((entry) => [entry.repo, entry.results.map((result) => result.command)]), [['app', ['echo app-ok']], ['pipeline', ['echo pipeline-ok']]]);
  for (const name of ['app', 'pipeline']) assert.ok(fs.existsSync(path.join(root, '.harness', 'plans', '5-junto', `baseline-${name}.md`)));
  assert.equal(JSON.parse(cli('regression', '5', '--json', '--repo', root)).repos.every((entry) => entry.regression === false), true);
});

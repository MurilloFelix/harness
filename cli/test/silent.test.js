import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadBoard } from '../src/board.js';
import { applyInstall, coreDrift, planInstall } from '../src/install.js';
import { layoutOf, projectDir } from '../src/layout.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));

function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(root, file, text) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}

const gitIn = (dir) => (...args) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

const card = (id, slug, fields) =>
  `---\n${Object.entries({ id, titulo: `Card ${id}`, tipo: 'fatia', depende: '[]', ...fields })
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n')}\n---\n\n# ${id}\n`;

// Um repositório "do time" com o Harness no modo silencioso, um card com a branch no padrão
// do time (o campo `branch`) e o plano na `.harness/`, fora do worktree.
function silentProject(t) {
  const root = tempDir(t, 'harness-silent-');
  const git = gitIn(root);
  git('init', '-q', '-b', 'main');
  write(root, 'src/app.js', 'código\n');
  git('add', '.');
  git('commit', '-q', '-m', 'app');
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const previous = { ...process.env };
  Object.assign(process.env, env);
  try {
    applyInstall(planInstall(root, { silent: true }), { harness: { commit: 'teste' } });
  } finally {
    for (const key of Object.keys(env)) if (previous[key] === undefined) delete process.env[key];
  }
  write(root, '.harness/board/cards/1-login.md', card(1, 'login', { coluna: 'start', ticket: 'APP-123', branch: 'feature/APP-123-login' }));
  write(root, '.harness/board/cards/2-ideia.md', card(2, 'ideia', { coluna: 'ideias' }));
  git('worktree', 'add', '-q', '-b', 'feature/APP-123-login', path.join(root, '.worktrees', 'APP-123-login'));
  write(root, '.harness/plans/1-login/plan.md', '- **Status:** Em crítica\n');
  write(root, '.harness/plans/1-login/critique-r1.md', '- **Veredito:** Aprovado\n');
  return { root, git };
}

test('modo silencioso: o card acha a branch pelo campo branch e lê o plano na .harness/', (t) => {
  const { root, git } = silentProject(t);
  assert.equal(git('status', '--porcelain'), '', 'nem o worktree nem o quadro aparecem no git do projeto');
  const board = loadBoard(root, { useGitHub: false });
  const login = board.cards.find((entry) => entry.id === 1);
  assert.equal(login.branch, 'feature/APP-123-login');
  assert.equal(login.ticket, 'APP-123');
  assert.equal(login.planStatus, 'em-critica');
  assert.equal(login.column, 'dono', 'crítica aprovada: o plano vai para o dono');
  assert.equal(login.file, path.join(root, '.harness', 'plans', '1-login', 'plan.md'), 'o dono abre o plano, na .harness/');
  assert.equal(board.cards.find((entry) => entry.id === 2).branch, null);
});

test('modo silencioso: a raiz do projeto é achada de dentro da .harness/, que tem o próprio git', (t) => {
  const { root } = silentProject(t);
  assert.equal(projectDir(path.join(root, '.harness', 'board')), path.resolve(root));
  assert.equal(layoutOf(root).silent, true);
  const output = execFileSync('node', [BIN, 'status', '--repo', path.join(root, '.harness'), '--no-gh'], { encoding: 'utf8' });
  assert.match(output, /Card 1/);
});

test('modo silencioso: o check-epic --edit compara com o último commit da .harness/', (t) => {
  const { root } = silentProject(t);
  const harness = gitIn(path.join(root, '.harness'));
  const epic = [
    '---', 'titulo: Login', 'status: quebrado', '---', '', '# Login', '',
    '## Objetivo', '', 'x', '', '## Contexto', '', 'x', '', '## Escopo', '', 'x', '',
    '## Requisitos', '', '- **R1:** entrar.', '', '## Pronto quando', '', 'x', '', '## Riscos', '', 'x', '',
    '## Inferências', '', 'x', '', '## Decisões do dono', '', 'x', '', '## Em aberto', '', 'x', '', '## Cards', '', '- #1', '',
  ].join('\n');
  write(root, '.harness/board/epics/login.md', epic);
  write(root, '.harness/board/cards/1-login.md', card(1, 'login', { coluna: 'start', branch: 'feature/APP-123-login', epico: 'login', cobre: '[R1]' }));
  harness('add', '-A');
  harness('commit', '-q', '-m', 'quadro');
  write(root, '.harness/board/epics/login.md', epic.replace('- **R1:** entrar.', 'x'));
  const run = () => execFileSync('node', [BIN, 'check-epic', 'login', '--edit', '--repo', root], { encoding: 'utf8', stdio: 'pipe' });
  assert.throws(run, (error) => /R1/.test(error.stdout), 'tirar um requisito coberto por card que começou é erro');
});

test('modo silencioso: o core atrás não acusa o que o install deixa de fora, e acusa o resto', (t) => {
  const root = tempDir(t, 'harness-silent-');
  const git = gitIn(root);
  git('init', '-q', '-b', 'main');
  // O time tem o próprio plan-critic: o modo silencioso não mexe nele, e ele não entra no manifesto.
  write(root, '.claude/agents/plan-critic.md', 'o crítico do time\n');
  git('add', '.');
  git('commit', '-q', '-m', 'time');
  const env = { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  try {
    applyInstall(planInstall(root, { silent: true }), { harness: { commit: 'teste' } });
  } finally {
    for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : (process.env[key] = value);
  }
  assert.deepEqual(coreDrift(root), [], 'nem o PR template, nem o arquivo do time');

  const manifestFile = path.join(root, '.harness/manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8'));
  manifest.files['.harness/workflow.md'] = 'antigo';
  fs.writeFileSync(manifestFile, JSON.stringify(manifest));
  assert.deepEqual(coreDrift(root), ['.harness/workflow.md']);
});

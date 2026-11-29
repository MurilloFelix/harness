import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { formatPrune, prune } from '../src/prune.js';

let base;
let repo;
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: 'pipe' });
const write = (file, text) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
const card = (id, slug) => write(`docs/board/cards/${id}-${slug}.md`, `---\nid: ${id}\ntitulo: Card ${id}\ncoluna: start\n---\n`);
const pr = (number, branch, state) => ({ number, headRefName: branch, state, url: `https://x/pull/${number}` });
const PRS = [pr(10, 'slice/1-som', 'MERGED'), pr(11, 'slice/2-volume', 'MERGED'), pr(12, 'slice/3-icone', 'CLOSED'), pr(13, 'fix/4-erro', 'OPEN')];

before(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-prune-'));
  execFileSync('git', ['init', '-q', '--bare', '-b', 'dev', path.join(base, 'origin.git')]);
  repo = path.join(base, 'repo');
  fs.mkdirSync(repo);
  git('init', '-q', '-b', 'dev');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  git('remote', 'add', 'origin', path.join(base, 'origin.git'));
  card(1, 'som');
  card(2, 'volume');
  card(3, 'icone');
  write('docs/board/cards/4-erro.md', '---\nid: 4\ntitulo: Card 4\ncoluna: start\ntipo: correcao\n---\n');
  git('add', '.');
  git('commit', '-q', '-m', 'quadro');
  for (const branch of ['slice/1-som', 'slice/2-volume', 'slice/3-icone', 'fix/4-erro']) {
    git('worktree', 'add', '-q', '-b', branch, path.join(repo, '.worktrees', branch.split('/')[1]));
    git('push', '-q', 'origin', branch);
  }
  // O card 2 foi mergeado, mas alguém deixou uma mudança no worktree.
  fs.writeFileSync(path.join(repo, '.worktrees', '2-volume', 'rascunho.txt'), 'não apague');
});

after(() => fs.rmSync(base, { recursive: true, force: true }));

test('prune: sem o gh não apaga nada', () => {
  assert.throws(() => prune(repo, { pullRequestsFor: () => null }), /não dá para confirmar o merge/);
});

test('prune --dry-run: mostra o que faria e não mexe em nada', () => {
  const result = prune(repo, { dryRun: true, pullRequestsFor: () => PRS });
  assert.match(formatPrune(result), /#1 Card 1 \(PR 10 mergeado\)\n {2}seria: worktree removido/);
  assert.ok(fs.existsSync(path.join(repo, '.worktrees', '1-som')));
  assert.match(git('branch', '--list', 'slice/1-som'), /slice\/1-som/);
});

test('prune: limpa o mergeado, guarda o worktree sujo e só lista o fechado', () => {
  const result = prune(repo, { pullRequestsFor: () => PRS });
  const [som, volume] = result.results;
  assert.deepEqual(som.steps, [`worktree removido (${path.join(repo, '.worktrees', '1-som')})`, 'branch slice/1-som apagada', 'branch remota apagada']);
  assert.ok(!fs.existsSync(path.join(repo, '.worktrees', '1-som')));
  assert.equal(git('branch', '--list', 'slice/1-som').trim(), '');
  assert.equal(git('ls-remote', '--heads', 'origin', 'slice/1-som').trim(), '');
  assert.match(volume.kept, /mudanças sem commit/);
  assert.ok(fs.existsSync(path.join(repo, '.worktrees', '2-volume', 'rascunho.txt')));
  assert.match(git('branch', '--list', 'slice/2-volume'), /slice\/2-volume/);
  assert.deepEqual(result.closed.map((entry) => entry.id), [3]);
  assert.match(git('branch', '--list', 'slice/3-icone'), /slice\/3-icone/, 'PR fechado: a branch fica');
  assert.match(git('branch', '--list', 'fix/4-erro'), /fix\/4-erro/, 'PR aberto: nada muda');
  assert.match(formatPrune(result), /PR fechado sem merge \(não apaguei/);
});

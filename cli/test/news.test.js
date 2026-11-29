import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { formatNews, harnessChanges, parseLog, updateHints } from '../src/news.js';

test('o que mudou: o tipo e o escopo do Conventional Commits, e o resto em Outros', () => {
  const commits = parseLog(['abc1234\t2026-11-29\tfeat(web): tela nova (#14)', 'def5678\t2026-11-28\tfix: conserto', 'aaa0000\t2026-11-27\tMerge sem tipo', 'bbb1111\t2026-11-26\ttest(cli): mais testes'].join('\n'));
  assert.deepEqual(
    commits.map(({ type, scope, title }) => [type, scope, title]),
    [
      ['feat', 'web', 'tela nova (#14)'],
      ['fix', null, 'conserto'],
      ['other', null, 'Merge sem tipo'],
      ['other', 'cli', 'mais testes'],
    ],
  );
  const text = formatNews({ from: 'cf54f3f', commits }, { since: '2026-11-28' });
  assert.match(text, /^ {2}O que mudou no Harness desde cf54f3f \(2026-11-28\): 4 mudança\(s\)\n {4}Novidades\n {6}- web: tela nova \(#14\)\n {4}Correções\n {6}- conserto\n {4}Outros\n/);
  assert.match(formatNews({ from: 'x', commits }, { limit: 2 }), /\(\+2; o resto no histórico do Harness: git log x\.\.HEAD\)/);
  assert.equal(formatNews({ from: 'x', commits: [] }), null);
  assert.match(formatNews(null), /Não achei a versão instalada/);
});

test('o que fazer depois: sessão nova, chaves novas e o core mantido', () => {
  const hints = updateHints([
    { layer: 'core', file: '.claude/agents/plan-critic.md', action: 'atualizar' },
    { layer: 'project', file: 'harness.yml', action: 'acrescentar', note: 'chaves novas: fix_model' },
    { layer: 'core', file: 'docs/workflow.md', action: 'manter' },
    { layer: 'project', file: 'AGENTS.md', action: 'manter' },
  ]);
  assert.equal(hints.length, 3);
  assert.match(hints[0], /sessão nova/);
  assert.match(hints[1], /chaves novas \(fix_model\)/);
  assert.match(hints[2], /: docs\/workflow\.md\. A mudança/);
  assert.deepEqual(updateHints([{ layer: 'core', file: 'docs/plans/README.md', action: 'atualizar' }]), [], 'doc que o agente lê quando precisa não pede sessão nova');
});

const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-news-'));
after(() => fs.rmSync(repo, { recursive: true, force: true }));
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', stdio: 'pipe' });
function commit(file, message) {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.appendFileSync(path.join(repo, file), `${message}\n`);
  git('add', '.');
  git('commit', '-q', '-m', message);
  return git('rev-parse', '--short', 'HEAD').trim();
}

test('o que mudou: os commits depois do instalado, sem as notas do Harness', () => {
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  const installed = commit('template/a.md', 'feat: primeira versão');
  commit('notas/ideias.md', 'docs(notas): ideia solta');
  commit('cli/src/x.js', 'feat(cli): comando novo');
  commit('template/a.md', 'fix(template): texto');
  const news = harnessChanges(installed, repo);
  assert.deepEqual(news.commits.map((entry) => entry.title), ['texto', 'comando novo']);
  assert.equal(harnessChanges('fffffff', repo), null, 'commit que não existe');
  assert.equal(harnessChanges('desconhecido', repo), null);
});

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { approvePlan } from '../src/edits.js';
import { checkCommand, checkPlanChange, checkToolCall, guardCommand, segments } from '../src/guard.js';
import { applyInstall, planInstall } from '../src/install.js';
import { withGitIdentity } from './git-identity.js';
import { makeTemp } from './temp.js';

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

const here = { cwd: process.cwd(), project: process.cwd() };
const blocked = (command, where = here) => checkCommand(command, where) !== null;

test('guard: separa o comando em comandos simples, respeitando as aspas', () => {
  assert.deepEqual(segments('cd "a b" && git push -f; echo "x && y" | cat'), [['cd', 'a b'], ['git', 'push', '-f'], ['echo', 'x && y'], ['cat']]);
  assert.deepEqual(segments("git commit -m 'gh pr merge'"), [['git', 'commit', '-m', 'gh pr merge']]);
  assert.deepEqual(segments('a\nb'), [['a'], ['b']]);
});

test('guard: o merge do PR é do dono', () => {
  assert.ok(blocked('gh pr merge 31 --squash'));
  assert.ok(blocked('cd cli && gh pr merge'));
  assert.ok(blocked('bash -c "gh pr merge 3"'));
  assert.ok(blocked('gh api -X PUT repos/o/r/pulls/3/merge'));
  assert.ok(!blocked('gh pr view 31'));
  assert.ok(!blocked('gh pr create --title "não faça gh pr merge"'));
  assert.ok(!blocked('echo gh pr merge'));
});

test('guard: push forçado e rebase reescrevem a branch publicada', () => {
  for (const command of ['git push -f', 'git push --force origin x', 'git push --force-with-lease', 'git push -uf origin x', 'git push origin +main', 'FOO=1 git push --force', 'git -C ../repo push -f']) {
    assert.ok(blocked(command), command);
  }
  for (const command of ['git push', 'git push -u origin slice/1-a', 'git push --follow-tags', 'git push origin --delete slice/1-a']) {
    assert.ok(!blocked(command), command);
  }
  assert.ok(blocked('git rebase main'));
  assert.ok(blocked('git -C repo rebase -i HEAD~2'));
  assert.ok(blocked('git pull --rebase'));
  assert.ok(!blocked('git pull --rebase=false'));
  assert.ok(!blocked('git rebase --abort'), 'terminar um rebase em andamento continua valendo');
  assert.ok(!blocked('git merge origin/dev'));
  assert.ok(!blocked('git commit -m "evitar rebase e push -f"'));
});

const PLAN = '# Plano: 1 login\n\n- **Status:** Em crítica (revisão 2)\n\n## Requisitos\n\n- **A1:** entrar.\n\n## Emendas\n';

test('guard: o plano aprovado só muda nas Emendas, e aprovar é do dono', () => {
  const approved = approvePlan(PLAN, '2026-12-08');
  assert.equal(checkPlanChange(PLAN, PLAN.replace('entrar.', 'entrar e sair.')), null, 'antes da aprovação, o plano muda à vontade');
  assert.ok(checkPlanChange(PLAN, PLAN.replace('Em crítica (revisão 2)', 'Aprovado (2026-12-08)')), 'o status Aprovado é do harness approve');
  assert.ok(checkPlanChange(approved, approved.replace('entrar.', 'entrar e sair.')), 'o texto congelado não muda');
  assert.equal(checkPlanChange(approved, approved.replace(/Aprovado \(2026-12-08\)/, 'Em implementação')), null, 'o status anda');
  const amended = `${approved}\n- **E1:** sair também.\n`;
  assert.equal(checkPlanChange(approved, amended), null, 'a emenda entra');
  assert.ok(checkPlanChange(amended, amended.replace('sair também.', 'sair também. aprovado por dono (2026-12-08)')), 'aprovar a emenda é do dono');
  assert.ok(checkPlanChange(approved, approved.replace(/hash [0-9a-f]+/, 'hash 000000000000')), 'a linha Aprovação não muda à mão');
});

test('guard: as edições do plano passam pela trava, no arquivo de verdade', (t) => {
  const root = tempDir(t, 'harness-guard-');
  const file = path.join(root, '.harness', 'plans', '1-login', 'plan.md');
  write(root, '.harness/plans/1-login/plan.md', approvePlan(PLAN, '2026-12-08'));
  const edit = (old_string, new_string) => checkToolCall({ tool_name: 'Edit', cwd: root, tool_input: { file_path: file, old_string, new_string } });
  assert.ok(edit('entrar.', 'entrar e sair.'));
  assert.equal(edit('## Emendas\n', '## Emendas\n\n- **E1:** sair.\n'), null);
  assert.equal(edit('não existe', 'x'), null, 'edição que não se aplica: a ferramenta recusa sozinha');
  assert.ok(checkToolCall({ tool_name: 'Write', cwd: root, tool_input: { file_path: file, content: PLAN } }), 'reescrever o plano tira a aprovação');
  write(root, 'docs/plan.md', 'qualquer\n');
  assert.equal(checkToolCall({ tool_name: 'Write', cwd: root, tool_input: { file_path: path.join(root, 'docs', 'plan.md'), content: 'x' } }), null, 'só o plan.md de uma fatia');
});

test('guard: no modo silencioso, nada do Harness entra no git do time', (t) => {
  const root = tempDir(t, 'harness-guard-silent-');
  const git = gitIn(root);
  git('init', '-q', '-b', 'main');
  write(root, 'src/app.js', 'código\n');
  git('add', '.');
  git('commit', '-q', '-m', 'app');
  withGitIdentity(() => applyInstall(planInstall(root, { silent: true }), { harness: { commit: 'teste' } }));
  const where = { cwd: root, project: root };

  assert.ok(blocked('git add -f .harness/board', where));
  assert.ok(!blocked('git add src/app.js', where));
  write(root, 'src/app.js', 'código novo\n');
  git('add', 'src/app.js');
  assert.ok(!blocked('git commit -m "app"', where), 'só código: passa');
  git('add', '-f', '.harness', '.claude/agents/plan-critic.md');
  const verdict = checkCommand('git commit -m "app"', where);
  assert.match(verdict.reason, /[ ,]\.harness[,.] /, 'a .harness/ tem git próprio: entra como uma entrada só');
  assert.match(verdict.reason, /plan-critic\.md/);
  assert.ok(blocked(`cd ${JSON.stringify(path.join(root, 'src'))} && git commit -m x`, where), 'de uma subpasta, o repositório é o mesmo');
});

test('guard: fora do modo silencioso, o git add --force e o commit seguem', (t) => {
  const root = tempDir(t, 'harness-guard-normal-');
  const git = gitIn(root);
  git('init', '-q', '-b', 'main');
  withGitIdentity(() => applyInstall(planInstall(root), { harness: { commit: 'teste' } }));
  git('add', '-A');
  const where = { cwd: root, project: root };
  assert.ok(!blocked('git add -f build/out.txt', where));
  assert.ok(!blocked('git commit -m "Harness"', where), 'no modo normal o Harness é do projeto');
});

test('harness guard: responde a recusa no formato do Claude Code, e erro não bloqueia', () => {
  const run = (stdin) => {
    let output = '';
    const code = guardCommand([], { stdin: () => stdin, out: (text) => (output += text) });
    return { code, output };
  };
  const denied = run(JSON.stringify({ tool_name: 'Bash', cwd: process.cwd(), tool_input: { command: 'gh pr merge 1' } }));
  assert.equal(denied.code, 0);
  const decision = JSON.parse(denied.output).hookSpecificOutput;
  assert.equal(decision.hookEventName, 'PreToolUse');
  assert.equal(decision.permissionDecision, 'deny');
  assert.match(decision.permissionDecisionReason, /^Trava do Harness: o gh pr merge direto não passa..*harness merge <card>/);
  assert.deepEqual(run(JSON.stringify({ tool_name: 'Bash', cwd: process.cwd(), tool_input: { command: 'git status' } })), { code: 0, output: '' });
  assert.deepEqual(run('não é json'), { code: 0, output: '' });
  assert.deepEqual(run(JSON.stringify({ tool_name: 'Read', tool_input: { file_path: 'x' } })), { code: 0, output: '' });
});

test('guard: a trava vale com o repositório na frente e dentro de outro programa', () => {
  for (const command of [
    'gh -R o/r pr merge 5',
    'gh pr --repo o/r merge 5',
    'gh.cmd pr merge 5',
    'env GH_TOKEN=x gh pr merge 5',
    'timeout -k 5 60 gh pr merge 5',
    'echo 5 | xargs -n 1 gh pr merge',
    'pwsh -NoProfile -Command "gh pr merge 5"',
    'powershell -c git push -f',
    'cmd /c gh pr merge 5',
    'eval "gh pr merge 5"',
    'echo "$(gh pr merge 5)"',
    'echo `gh pr merge 5`',
    'git --git-dir .git push -f',
    'git push --mirror',
    'git \\\n  push -f',
  ]) {
    assert.ok(blocked(command), command);
  }
  for (const command of [
    'gh -R o/r pr view 5',
    'timeout 60 npm test',
    'env',
    'cmd /c gh pr create --title "x; gh pr merge 3"',
    "echo '$(gh pr merge 5)'",
    'git commit -m "$(cat <<\'EOF\'\nfix: trava\n\ngit push --force\ngh pr merge (não)\nEOF\n)"',
  ]) {
    assert.ok(!blocked(command), command);
  }
});

test('guard: no PowerShell, a barra invertida é caminho e a crase é o escape', () => {
  assert.deepEqual(segments('git -C C:\\repo push', true), [['git', '-C', 'C:\\repo', 'push']]);
  const call = (command) => checkToolCall({ tool_name: 'PowerShell', cwd: process.cwd(), tool_input: { command } });
  assert.ok(call('& gh pr merge 5'));
  assert.ok(call('git `\n push -f'));
  assert.equal(call('git status'), null);
});

test('guard: a estável não recebe push direto, só onde ela é separada da integração', (t) => {
  const root = tempDir(t, 'harness-guard-stable-');
  const git = gitIn(root);
  git('init', '-q', '-b', 'dev');
  write(root, '.harness/harness.yml', 'integration_branch: dev\nstable_branch: main\n');
  const where = { cwd: root, project: root };
  for (const command of ['git push origin main', 'git push origin dev:main', 'git push origin HEAD:refs/heads/main', 'git push -o ci.skip origin main', 'git push origin --delete main', 'git push --all', 'git checkout main && git merge dev && git push', 'git switch main; git push origin HEAD']) {
    assert.ok(blocked(command, where), command);
  }
  for (const command of ['git push', 'git push origin dev', 'git push -u origin slice/1-main', 'git push origin main:slice/1-a', 'git push --tags', 'git checkout -b slice/1-a main && git push -u origin HEAD', 'git fetch origin main']) {
    assert.ok(!blocked(command, where), command);
  }
  git('symbolic-ref', 'HEAD', 'refs/heads/main');
  assert.ok(blocked('git push', where), 'sem dizer a branch, vale a atual');
  write(root, '.harness/harness.yml', 'integration_branch: main\nstable_branch: main\n');
  assert.ok(!blocked('git push', where), 'uma branch só: o quadro é commitado nela');
});

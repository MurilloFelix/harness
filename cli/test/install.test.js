import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyInstall, coreDrift, dirtyTouched, planInstall, readManifest } from '../src/install.js';
import { loadBoard } from '../src/board.js';
import { layoutOf } from '../src/layout.js';
import { withGitIdentity } from './git-identity.js';
import { makeTemp } from './temp.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));
const HARNESS = { commit: 'teste', dirty: false };

function tempDir(t, prefix) {
  const dir = makeTemp(prefix);
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(root, file, text) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}

const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');
const exists = (root, file) => fs.existsSync(path.join(root, file));

const gitIn = (dir) => (...args) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

function fakeTemplate(t) {
  const root = tempDir(t, 'harness-template-');
  write(root, 'core/.harness/workflow.md', 'fluxo v1\n');
  write(root, 'core/.harness/board/README.md', 'quadro v1\n');
  write(root, 'core/.claude/agents/critic.md', 'crítico v1\n');
  write(root, 'core/.github/pull_request_template.md', 'pr v1\n');
  write(root, 'project/.harness/project.md', '# Projeto <nome>\n');
  write(root, 'project/.harness/harness.yml', 'tracks: 1             # trilhas\nworktrees_dir: .worktrees  # pasta\nfirst_card_id: 1      # primeiro\n');
  write(root, 'project/AGENTS.md', 'Leia .harness/project.md\n');
  write(root, 'project/CLAUDE.md', '@.harness/project.md\n@.harness/guide.md\n');
  write(root, 'project/.claude/settings.json', '{ "attribution": { "commit": "" } }\n');
  return root;
}

const install = (target, templateRoot, options = {}) => {
  const plan = planInstall(target, { templateRoot, ...options });
  withGitIdentity(() => applyInstall(plan, { harness: HARNESS }));
  return plan;
};
const actionOf = (plan, file) => plan.actions.find((item) => item.file === file)?.action;

test('instalação nova cria tudo na .harness/, o roteamento na raiz, o .gitignore e o manifesto', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  install(target, template);
  assert.equal(read(target, '.harness/workflow.md'), 'fluxo v1\n');
  assert.equal(read(target, '.harness/project.md'), '# Projeto <nome>\n');
  assert.match(read(target, '.harness/harness.yml'), /^tracks: 1/);
  assert.equal(read(target, 'AGENTS.md'), 'Leia .harness/project.md\n');
  assert.equal(read(target, 'CLAUDE.md'), '@.harness/project.md\n@.harness/guide.md\n');
  assert.ok(exists(target, '.github/pull_request_template.md'));
  assert.match(read(target, '.gitignore'), /^\/\.worktrees\/$/m);
  assert.ok(!exists(target, 'docs'));
  const manifest = readManifest(target);
  assert.equal(manifest.harness, 'teste');
  assert.deepEqual(Object.keys(manifest.files), [
    '.claude/agents/critic.md',
    '.github/pull_request_template.md',
    '.harness/board/README.md',
    '.harness/workflow.md',
  ]);
  const layout = layoutOf(target);
  assert.equal(layout.legacy, false);
  assert.equal(layout.silent, false);
  const again = planInstall(target, { templateRoot: template });
  assert.ok(again.actions.every((item) => item.action === 'igual'), 'a segunda vez não muda nada');
});

test('update atualiza o core intocado, mantém o alterado no projeto e o --force sobrescreve', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  install(target, template);
  write(template, 'core/.harness/workflow.md', 'fluxo v2\n');
  write(template, 'core/.claude/agents/critic.md', 'crítico v2\n');
  write(target, '.claude/agents/critic.md', 'crítico editado no projeto\n');

  const plan = install(target, template);
  assert.equal(actionOf(plan, '.harness/workflow.md'), 'atualizar');
  assert.equal(actionOf(plan, '.claude/agents/critic.md'), 'manter');
  assert.equal(read(target, '.harness/workflow.md'), 'fluxo v2\n');
  assert.equal(read(target, '.claude/agents/critic.md'), 'crítico editado no projeto\n');
  assert.equal(actionOf(planInstall(target, { templateRoot: template }), '.claude/agents/critic.md'), 'manter', 'continua protegido');

  install(target, template, { force: true });
  assert.equal(read(target, '.claude/agents/critic.md'), 'crítico v2\n');
});

test('arquivo que saiu do Harness é removido só se o projeto não o alterou', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  write(template, 'core/.harness/old.md', 'antigo\n');
  write(template, 'core/.harness/edited.md', 'antigo\n');
  install(target, template);
  fs.rmSync(path.join(template, 'core/.harness/old.md'));
  fs.rmSync(path.join(template, 'core/.harness/edited.md'));
  write(target, '.harness/edited.md', 'mexido\n');

  const plan = install(target, template);
  assert.equal(actionOf(plan, '.harness/old.md'), 'remover');
  assert.equal(actionOf(plan, '.harness/edited.md'), 'manter');
  assert.ok(!exists(target, '.harness/old.md'));
  assert.ok(exists(target, '.harness/edited.md'));
});

test('o arquivo do projeto nunca é sobrescrito e o harness.yml só ganha as chaves novas', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  install(target, template);
  write(target, '.harness/project.md', '# Projeto de verdade\n');
  write(target, '.harness/harness.yml', 'tracks: 3   # meu valor\n');
  write(template, 'project/.harness/project.md', '# Projeto v2\n');

  const plan = install(target, template);
  assert.equal(actionOf(plan, '.harness/project.md'), 'manter');
  assert.equal(read(target, '.harness/project.md'), '# Projeto de verdade\n');
  assert.equal(actionOf(plan, '.harness/harness.yml'), 'acrescentar');
  const yaml = read(target, '.harness/harness.yml');
  assert.match(yaml, /^tracks: 3 {3}# meu valor$/m);
  assert.match(yaml, /# Chaves novas do Harness \(\d{4}-\d{2}-\d{2}\)\nworktrees_dir: \.worktrees {2}# pasta\nfirst_card_id: 1/);
  assert.equal(yaml.match(/^tracks:/gm).length, 1);
});

test('formato antigo: o update leva o projeto para a .harness/ e o harness.yml nasce da tabela do AGENTS.md', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  const agents = '## Parâmetros do fluxo\n\n| Parâmetro | Valor |\n|---|---|\n| Trilhas | 2 |\n| Pasta dos worktrees | `.wt/` |\n';
  write(target, 'AGENTS.md', agents);
  write(target, 'docs/workflow.md', 'fluxo antigo\n');
  write(target, 'docs/board/cards/100-a.md', '---\nid: 100\n---\n');
  write(target, 'docs/board/cards/104-b.md', '---\nid: 104\n---\n');
  write(target, 'docs/plans/100-a/plan.md', 'plano\n');
  write(target, 'docs/architecture.md', 'arquitetura\n');
  write(target, 'docs/outro.md', 'não é do Harness\n');
  write(target, '.gitignore', 'node_modules/\n');
  write(target, 'CLAUDE.md', '# Projeto\n\n@AGENTS.md\n@docs/guide.md\n');
  assert.equal(layoutOf(target).legacy, true);

  const plan = install(target, template);
  assert.equal(actionOf(plan, '.harness/project.md'), 'mover');
  assert.equal(read(target, '.harness/project.md'), agents);
  assert.equal(read(target, 'AGENTS.md'), 'Leia .harness/project.md\n', 'a raiz ganha o AGENTS.md de roteamento');
  assert.equal(read(target, '.harness/board/cards/100-a.md'), '---\nid: 100\n---\n');
  assert.equal(read(target, '.harness/plans/100-a/plan.md'), 'plano\n');
  assert.equal(read(target, '.harness/architecture.md'), 'arquitetura\n');
  assert.equal(read(target, 'docs/outro.md'), 'não é do Harness\n', 'o resto do docs/ fica');
  assert.ok(!exists(target, 'docs/board'), 'pasta antiga vazia sai');
  assert.equal(read(target, 'CLAUDE.md'), '# Projeto\n\n@.harness/project.md\n@.harness/guide.md\n');

  assert.match(plan.actions.find((item) => item.file === '.harness/harness.yml').note, /tabela Parâmetros do fluxo/);
  const yaml = read(target, '.harness/harness.yml');
  assert.match(yaml, /^tracks: 2 {13}# trilhas$/m);
  assert.match(yaml, /^worktrees_dir: \.wt {9}# pasta$/m);
  assert.match(yaml, /^first_card_id: 100 {4}# primeiro$/m);
  assert.equal(read(target, '.gitignore'), 'node_modules/\n\n# Worktrees das fatias (.harness/workflow.md)\n/.wt/\n');
  assert.equal(layoutOf(target).legacy, false);
});

test('formato antigo com manifesto: o core antigo intocado sai e o alterado fica', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  write(target, 'harness.yml', 'tracks: 1\n');
  write(target, 'docs/workflow.md', 'fluxo antigo\n');
  write(target, 'docs/board/README.md', 'quadro mexido\n');
  write(target, '.harness/manifest.json', JSON.stringify({
    harness: 'velho',
    files: { 'docs/workflow.md': hashOf('fluxo antigo\n'), 'docs/board/README.md': hashOf('quadro antigo\n') },
  }));

  const plan = install(target, template);
  assert.equal(actionOf(plan, 'docs/workflow.md'), 'remover');
  assert.equal(actionOf(plan, 'docs/board/README.md'), 'manter');
  assert.equal(actionOf(plan, '.harness/harness.yml'), 'mover');
  assert.ok(!exists(target, 'harness.yml'));
  assert.equal(read(target, '.harness/workflow.md'), 'fluxo v1\n');
});

test('migração com fatia aberta: depois de trazer a integração, o quadro acha o plano em docs/plans/ até o git mv', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  const git = gitIn(target);
  git('init', '-q', '-b', 'dev');
  write(target, 'harness.yml', 'tracks: 1\n');
  write(target, 'docs/board/cards/7-aberta.md', '---\nid: 7\ntitulo: Aberta\ntipo: fatia\ncoluna: start\ndepende: []\n---\n');
  git('add', '.');
  git('commit', '-q', '-m', 'quadro');
  const worktree = path.join(target, '.worktrees', '7-aberta');
  git('worktree', 'add', '-q', '-b', 'slice/7-aberta', worktree);
  write(worktree, 'docs/plans/7-aberta/plan.md', '- **Status:** Em crítica\n');
  gitIn(worktree)('add', '.');
  gitIn(worktree)('commit', '-q', '-m', 'plano');

  install(target, template);
  git('add', '-A');
  git('commit', '-q', '-m', 'migra');
  gitIn(worktree)('merge', '-q', 'dev', '-m', 'traz a integração');
  assert.equal(layoutOf(worktree).legacy, false, 'o worktree já tem a .harness/');
  const planStatus = () => loadBoard(target, { useGitHub: false }).cards.find((card) => card.id === 7).planStatus;
  assert.equal(planStatus(), 'em-critica', 'o plano ainda em docs/plans/ é achado');

  fs.mkdirSync(path.join(worktree, '.harness', 'plans'), { recursive: true });
  gitIn(worktree)('mv', 'docs/plans/7-aberta', '.harness/plans/7-aberta');
  assert.equal(planStatus(), 'em-critica', 'e continua achado depois do git mv');
});

test('sem manifesto, o histórico do git do Harness diz o que saiu do core', (t) => {
  // O template fica numa subpasta do repositório, como no Harness de verdade.
  const repo = tempDir(t, 'harness-repo-');
  fs.cpSync(fakeTemplate(t), path.join(repo, 'template'), { recursive: true });
  const template = path.join(repo, 'template');
  const git = gitIn(repo);
  git('init', '-q');
  write(template, 'core/.claude/commands/ciclo.md', 'ciclo v1\n');
  git('add', '.');
  git('commit', '-q', '-m', 'v1');
  write(template, 'core/.claude/commands/ciclo.md', 'ciclo v2\n');
  git('commit', '-q', '-am', 'v2');
  fs.rmSync(path.join(template, 'core/.claude/commands/ciclo.md'));
  git('commit', '-q', '-am', 'renomeia');

  const old = tempDir(t, 'harness-target-');
  write(old, '.claude/commands/ciclo.md', 'ciclo v1\n');
  assert.equal(actionOf(planInstall(old, { templateRoot: template }), '.claude/commands/ciclo.md'), 'remover');

  const edited = tempDir(t, 'harness-target-');
  write(edited, '.claude/commands/ciclo.md', 'ciclo do projeto\n');
  assert.equal(actionOf(planInstall(edited, { templateRoot: template }), '.claude/commands/ciclo.md'), 'manter');
});

test('dirtyTouched aponta só os arquivos mexidos que têm mudança sem commit', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  const git = gitIn(target);
  git('init', '-q');
  install(target, template);
  git('add', '.');
  git('commit', '-q', '-m', 'harness');
  write(template, 'core/.harness/workflow.md', 'fluxo v2\n');
  write(target, '.harness/workflow.md', 'fluxo v1\nlinha nova sem commit\n');
  write(target, 'README.md', 'não é do Harness\n');
  const plan = planInstall(target, { templateRoot: template, force: true });
  assert.deepEqual(dirtyTouched(plan), ['.harness/workflow.md']);
});

test('coreDrift lista o core que mudou no Harness depois da instalação', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  assert.equal(coreDrift(target, template), null, 'sem manifesto não dá para saber');
  install(target, template);
  assert.deepEqual(coreDrift(target, template), []);
  write(template, 'core/.harness/workflow.md', 'fluxo v2\n');
  assert.deepEqual(coreDrift(target, template), ['.harness/workflow.md']);
});

test('modo silencioso: nada aparece no git do projeto, e a .harness/ tem o próprio git', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  const git = gitIn(target);
  git('init', '-q', '-b', 'main');
  write(target, 'CLAUDE.md', '# Regras do time\n');
  write(target, '.claude/settings.json', '{ "time": true }\n');
  write(target, '.claude/agents/do-time.md', 'agente do time\n');
  write(target, 'src/app.js', 'código\n');
  git('add', '.');
  git('commit', '-q', '-m', 'projeto do time');

  const plan = install(target, template, { silent: true });
  assert.equal(git('status', '--porcelain'), '', 'o git do projeto não vê nada');
  assert.equal(read(target, 'CLAUDE.md'), '# Regras do time\n', 'o CLAUDE.md do time fica intocado');
  assert.equal(read(target, 'CLAUDE.local.md'), '@.harness/project.md\n@.harness/guide.md\n');
  assert.equal(read(target, '.claude/settings.json'), '{ "time": true }\n');
  assert.ok(exists(target, '.claude/settings.local.json'));
  assert.ok(exists(target, '.claude/agents/critic.md'));
  assert.ok(!exists(target, 'AGENTS.md'), 'sem AGENTS.md de roteamento');
  assert.ok(!exists(target, '.github'), 'sem PR template');
  assert.ok(!exists(target, '.gitignore'), 'o .gitignore do time não muda');

  const exclude = read(target, '.git/info/exclude');
  for (const line of ['/.harness/', '/.worktrees/', '/CLAUDE.local.md', '/.claude/agents/critic.md', '/.claude/settings.local.json']) {
    assert.ok(exclude.split('\n').includes(line), `exclude tem ${line}`);
  }
  assert.ok(!exclude.includes('do-time.md'), 'o que é do time não é escondido');

  assert.ok(exists(target, '.harness/.git'), 'a .harness/ é um repositório próprio');
  assert.match(gitIn(path.join(target, '.harness'))('log', '--oneline'), /Harness instalado/);
  assert.equal(plan.silent, true);
  assert.equal(layoutOf(target).silent, true);

  const again = planInstall(target, { templateRoot: template });
  assert.equal(again.silent, true, 'o update reconhece o modo pela .harness/ com git próprio');
  assert.ok(again.actions.every((item) => item.action === 'igual'), 'a segunda vez não muda nada');
  assert.equal(actionOf(again, '.github/pull_request_template.md'), undefined);
});

test('modo silencioso: o exclude guarda o que já havia e refaz só o bloco do Harness', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  gitIn(target)('init', '-q');
  write(target, '.git/info/exclude', '# meu\n*.log\n');
  install(target, template, { silent: true });
  write(template, 'core/.claude/commands/novo.md', 'novo\n');
  install(target, template);
  const exclude = read(target, '.git/info/exclude');
  assert.match(exclude, /^# meu\n\*\.log\n\n# Harness/);
  assert.equal(exclude.match(/# Harness/g).length, 1);
  assert.ok(exclude.includes('/.claude/commands/novo.md\n'));
});

test('modo silencioso: arquivo que o git do projeto acompanha não é mexido', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  const git = gitIn(target);
  git('init', '-q');
  write(target, '.claude/agents/critic.md', 'o time também tem um critic\n');
  git('add', '.');
  git('commit', '-q', '-m', 'time');
  const plan = install(target, template, { silent: true });
  assert.equal(actionOf(plan, '.claude/agents/critic.md'), 'manter');
  assert.equal(read(target, '.claude/agents/critic.md'), 'o time também tem um critic\n');
  assert.ok(!read(target, '.git/info/exclude').includes('/.claude/agents/critic.md'));
});

test('a CLI instala com o template real, registra o projeto e recusa instalar de novo', (t) => {
  const target = tempDir(t, 'harness-target-');
  const home = tempDir(t, 'harness-home-');
  execFileSync('git', ['-C', target, 'init', '-q', '-b', 'dev']);
  const env = { ...process.env, HARNESS_HOME: home };
  const cli = (...args) => execFileSync('node', [BIN, ...args], { encoding: 'utf8', env, stdio: 'pipe' });

  assert.match(cli('install', target, '--dry-run'), /Nada foi alterado/);
  assert.ok(!exists(target, '.harness/workflow.md'));

  const output = cli('install', target);
  assert.match(output, /Próximo passo: abra uma sessão do agente/);
  assert.ok(exists(target, '.harness/workflow.md'));
  assert.ok(exists(target, '.harness/manifest.json'));
  assert.ok(exists(target, '.harness/project.md'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'projects.json'), 'utf8')), [path.resolve(target)]);

  assert.throws(() => cli('install', target), (error) => error.status === 1 && /já está instalado/.test(error.stdout));
  assert.match(cli('update', '--all'), /Já está em dia com o Harness/);
});

test('a CLI instala no modo silencioso com o template real sem nada no git status', (t) => {
  const target = tempDir(t, 'harness-target-');
  const home = tempDir(t, 'harness-home-');
  const git = gitIn(target);
  git('init', '-q', '-b', 'main');
  write(target, 'README.md', 'app do time\n');
  git('add', '.');
  git('commit', '-q', '-m', 'app');
  const env = { ...process.env, HARNESS_HOME: home, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const cli = (...args) => execFileSync('node', [BIN, ...args], { encoding: 'utf8', env, stdio: 'pipe' });

  const output = cli('install', target, '--silent');
  assert.match(output, /modo silencioso/);
  assert.equal(git('status', '--porcelain'), '');
  assert.ok(exists(target, '.harness/guide.md'));
  assert.match(cli('config', '--repo', target), /Modo: silencioso/);
  assert.match(cli('update', target), /Já está em dia com o Harness/);
});

test('a CLI recusa update onde o Harness não está instalado', (t) => {
  const target = tempDir(t, 'harness-target-');
  assert.throws(
    () => execFileSync('node', [BIN, 'update', target], { encoding: 'utf8', stdio: 'pipe' }),
    (error) => error.status === 1 && /não está instalado aqui/.test(error.stdout),
  );
});

const guardOf = (settings) => settings.hooks?.PreToolUse?.filter((group) => group.hooks.some((hook) => hook.command === 'harness guard')) ?? [];

test('a trava: o install grava o hook harness guard no settings, e o update acrescenta sem mexer no resto', (t) => {
  const template = fakeTemplate(t);
  const fresh = tempDir(t, 'harness-target-');
  install(fresh, template);
  const settings = JSON.parse(read(fresh, '.claude/settings.json'));
  assert.deepEqual(settings.attribution, { commit: '' }, 'o modelo continua lá');
  assert.equal(guardOf(settings).length, 1);
  assert.equal(guardOf(settings)[0].matcher, 'Bash|PowerShell|Edit|Write');

  // Um projeto de antes da trava, com o settings do dono: o update só acrescenta o hook.
  const old = tempDir(t, 'harness-target-');
  install(old, template);
  const own = { permissions: { allow: ['Bash(npm test)'] }, hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'meu-hook' }] }] } };
  write(old, '.claude/settings.json', `${JSON.stringify(own, null, 2)}\n`);
  const plan = install(old, template);
  assert.equal(actionOf(plan, '.claude/settings.json'), 'acrescentar');
  const updated = JSON.parse(read(old, '.claude/settings.json'));
  assert.deepEqual(updated.permissions, own.permissions);
  assert.equal(updated.hooks.PreToolUse[0].hooks[0].command, 'meu-hook', 'o hook do dono fica, e primeiro');
  assert.equal(guardOf(updated).length, 1);
  assert.equal(actionOf(planInstall(old, { templateRoot: template }), '.claude/settings.json'), 'manter', 'com a trava, nada a acrescentar');

  write(old, '.claude/settings.json', '{ isto não é json');
  const broken = planInstall(old, { templateRoot: template }).actions.find((item) => item.file === '.claude/settings.json');
  assert.equal(broken.action, 'manter');
  assert.match(broken.note, /não é um JSON válido/);
});

test('a trava no modo silencioso: vai para o settings.local.json, e o settings do time fica intocado', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  const git = gitIn(target);
  git('init', '-q', '-b', 'main');
  write(target, '.claude/settings.json', '{ "time": true }\n');
  git('add', '.');
  git('commit', '-q', '-m', 'time');
  install(target, template, { silent: true });
  assert.equal(read(target, '.claude/settings.json'), '{ "time": true }\n');
  assert.equal(guardOf(JSON.parse(read(target, '.claude/settings.local.json'))).length, 1);
  assert.equal(git('status', '--porcelain'), '');
});

function hashOf(text) {
  return execFileSync('node', ['-e', `process.stdout.write(require('crypto').createHash('sha256').update(${JSON.stringify(text)}).digest('hex').slice(0, 16))`], { encoding: 'utf8' });
}

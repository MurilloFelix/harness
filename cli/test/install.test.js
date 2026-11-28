import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { applyInstall, coreDrift, dirtyTouched, planInstall, readManifest } from '../src/install.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));
const HARNESS = { commit: 'teste', dirty: false };

function tempDir(t, prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function write(root, file, text) {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
}

const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8');

function fakeTemplate(t) {
  const root = tempDir(t, 'harness-template-');
  write(root, 'core/docs/workflow.md', 'fluxo v1\n');
  write(root, 'core/.claude/agents/critic.md', 'crítico v1\n');
  write(root, 'project/AGENTS.md', '# AGENTS <nome>\n');
  write(root, 'project/harness.yml', 'tracks: 1             # trilhas\nworktrees_dir: .worktrees  # pasta\nfirst_card_id: 1      # primeiro\n');
  return root;
}

const install = (target, templateRoot, options = {}) => {
  const plan = planInstall(target, { templateRoot, ...options });
  applyInstall(plan, { harness: HARNESS });
  return plan;
};
const actionOf = (plan, file) => plan.actions.find((item) => item.file === file)?.action;

test('instalação nova cria core, projeto, harness.yml, .gitignore e o manifesto', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  install(target, template);
  assert.equal(read(target, 'docs/workflow.md'), 'fluxo v1\n');
  assert.equal(read(target, 'AGENTS.md'), '# AGENTS <nome>\n');
  assert.match(read(target, 'harness.yml'), /^tracks: 1/);
  assert.match(read(target, '.gitignore'), /^\/\.worktrees\/$/m);
  const manifest = readManifest(target);
  assert.equal(manifest.harness, 'teste');
  assert.deepEqual(Object.keys(manifest.files), ['.claude/agents/critic.md', 'docs/workflow.md']);
  const again = planInstall(target, { templateRoot: template });
  assert.ok(again.actions.every((item) => item.action === 'igual'), 'a segunda vez não muda nada');
});

test('update atualiza o core intocado, mantém o alterado no projeto e o --force sobrescreve', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  install(target, template);
  write(template, 'core/docs/workflow.md', 'fluxo v2\n');
  write(template, 'core/.claude/agents/critic.md', 'crítico v2\n');
  write(target, '.claude/agents/critic.md', 'crítico editado no projeto\n');

  const plan = install(target, template);
  assert.equal(actionOf(plan, 'docs/workflow.md'), 'atualizar');
  assert.equal(actionOf(plan, '.claude/agents/critic.md'), 'manter');
  assert.equal(read(target, 'docs/workflow.md'), 'fluxo v2\n');
  assert.equal(read(target, '.claude/agents/critic.md'), 'crítico editado no projeto\n');
  assert.equal(actionOf(planInstall(target, { templateRoot: template }), '.claude/agents/critic.md'), 'manter', 'continua protegido');

  install(target, template, { force: true });
  assert.equal(read(target, '.claude/agents/critic.md'), 'crítico v2\n');
});

test('arquivo que saiu do Harness é removido só se o projeto não o alterou', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  write(template, 'core/docs/old.md', 'antigo\n');
  write(template, 'core/docs/edited.md', 'antigo\n');
  install(target, template);
  fs.rmSync(path.join(template, 'core/docs/old.md'));
  fs.rmSync(path.join(template, 'core/docs/edited.md'));
  write(target, 'docs/edited.md', 'mexido\n');

  const plan = install(target, template);
  assert.equal(actionOf(plan, 'docs/old.md'), 'remover');
  assert.equal(actionOf(plan, 'docs/edited.md'), 'manter');
  assert.ok(!fs.existsSync(path.join(target, 'docs/old.md')));
  assert.ok(fs.existsSync(path.join(target, 'docs/edited.md')));
});

test('o arquivo do projeto nunca é sobrescrito e o harness.yml só ganha as chaves novas', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  install(target, template);
  write(target, 'AGENTS.md', '# AGENTS do projeto\n');
  write(target, 'harness.yml', 'tracks: 3   # meu valor\n');
  write(template, 'project/AGENTS.md', '# AGENTS v2\n');

  const plan = install(target, template);
  assert.equal(actionOf(plan, 'AGENTS.md'), 'manter');
  assert.equal(read(target, 'AGENTS.md'), '# AGENTS do projeto\n');
  assert.equal(actionOf(plan, 'harness.yml'), 'acrescentar');
  const yaml = read(target, 'harness.yml');
  assert.match(yaml, /^tracks: 3 {3}# meu valor$/m);
  assert.match(yaml, /# Chaves novas do Harness \(\d{4}-\d{2}-\d{2}\)\nworktrees_dir: \.worktrees {2}# pasta\nfirst_card_id: 1/);
  assert.equal(yaml.match(/^tracks:/gm).length, 1);
});

test('projeto antigo: o harness.yml nasce da tabela do AGENTS.md e do menor id do quadro', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  write(target, 'AGENTS.md', '## Parâmetros do fluxo\n\n| Parâmetro | Valor |\n|---|---|\n| Trilhas | 2 |\n| Pasta dos worktrees | `.wt/` |\n');
  write(target, 'docs/board/cards/100-a.md', '---\nid: 100\n---\n');
  write(target, 'docs/board/cards/104-b.md', '---\nid: 104\n---\n');
  write(target, '.gitignore', 'node_modules/\n');

  const plan = install(target, template);
  assert.match(plan.actions.find((item) => item.file === 'harness.yml').note, /tabela Parâmetros do fluxo/);
  const yaml = read(target, 'harness.yml');
  assert.match(yaml, /^tracks: 2 {13}# trilhas$/m);
  assert.match(yaml, /^worktrees_dir: \.wt {9}# pasta$/m);
  assert.match(yaml, /^first_card_id: 100 {4}# primeiro$/m);
  assert.equal(read(target, '.gitignore'), 'node_modules/\n\n# Worktrees das fatias (docs/workflow.md)\n/.wt/\n');
});

test('sem manifesto, o histórico do git do Harness diz o que saiu do core', (t) => {
  // O template fica numa subpasta do repositório, como no Harness de verdade.
  const repo = tempDir(t, 'harness-repo-');
  fs.cpSync(fakeTemplate(t), path.join(repo, 'template'), { recursive: true });
  const template = path.join(repo, 'template');
  const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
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
  const git = (...args) => execFileSync('git', ['-C', target, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  git('init', '-q');
  install(target, template);
  git('add', '.');
  git('commit', '-q', '-m', 'harness');
  write(template, 'core/docs/workflow.md', 'fluxo v2\n');
  write(target, 'docs/workflow.md', 'fluxo v1\nlinha nova sem commit\n');
  write(target, 'README.md', 'não é do Harness\n');
  const plan = planInstall(target, { templateRoot: template, force: true });
  assert.deepEqual(dirtyTouched(plan), ['docs/workflow.md']);
});

test('coreDrift lista o core que mudou no Harness depois da instalação', (t) => {
  const template = fakeTemplate(t);
  const target = tempDir(t, 'harness-target-');
  assert.equal(coreDrift(target, template), null, 'sem manifesto não dá para saber');
  install(target, template);
  assert.deepEqual(coreDrift(target, template), []);
  write(template, 'core/docs/workflow.md', 'fluxo v2\n');
  assert.deepEqual(coreDrift(target, template), ['docs/workflow.md']);
});

test('a CLI instala com o template real, registra o projeto e recusa instalar de novo', (t) => {
  const target = tempDir(t, 'harness-target-');
  const home = tempDir(t, 'harness-home-');
  execFileSync('git', ['-C', target, 'init', '-q', '-b', 'dev']);
  const env = { ...process.env, HARNESS_HOME: home };
  const cli = (...args) => execFileSync('node', [BIN, ...args], { encoding: 'utf8', env, stdio: 'pipe' });

  assert.match(cli('install', target, '--dry-run'), /Nada foi alterado/);
  assert.ok(!fs.existsSync(path.join(target, 'docs/workflow.md')));

  const output = cli('install', target);
  assert.match(output, /Próximo passo: abra uma sessão do agente/);
  assert.ok(fs.existsSync(path.join(target, 'docs/workflow.md')));
  assert.ok(fs.existsSync(path.join(target, '.harness/manifest.json')));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(home, 'projects.json'), 'utf8')), [path.resolve(target)]);

  assert.throws(() => cli('install', target), (error) => error.status === 1 && /já está instalado/.test(error.stdout));
  assert.match(cli('update', '--all'), /Já está em dia com o Harness/);
});

test('a CLI recusa update onde o Harness não está instalado', (t) => {
  const target = tempDir(t, 'harness-target-');
  assert.throws(
    () => execFileSync('node', [BIN, 'update', target], { encoding: 'utf8', stdio: 'pipe' }),
    (error) => error.status === 1 && /não está instalado aqui/.test(error.stdout),
  );
});

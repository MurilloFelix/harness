import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { configKeys, loadConfig } from './config.js';
import { parseFlatYaml } from './frontmatter.js';
import { HARNESS_DIR, LEGACY_DIR, layoutOf } from './layout.js';

export const HARNESS_ROOT = path.normalize(fileURLToPath(new URL('../../', import.meta.url)));
export const MANIFEST = '.harness/manifest.json';
const CONFIG_FILE = `${HARNESS_DIR}/harness.yml`;
const CLAUDE_FILE = 'CLAUDE.md';
const CLAUDE_LOCAL_FILE = 'CLAUDE.local.md';
const SETTINGS_FILE = '.claude/settings.json';
const SETTINGS_LOCAL_FILE = '.claude/settings.local.json';
const AGENTS_FILE = 'AGENTS.md';
// Imports do CLAUDE.md de antes da `.harness/` e o que entra no lugar de cada um.
const LEGACY_IMPORTS = { '@AGENTS.md': '@.harness/project.md', '@docs/guide.md': '@.harness/guide.md' };

// Instala ou atualiza o Harness num projeto.
//
// - core: genérico. Criado se falta; atualizado se o projeto não o alterou desde a última
//   instalação (o manifesto guarda o hash de cada arquivo); mantido, com aviso, se foi
//   alterado no projeto (`force` sobrescreve). Arquivo que saiu do Harness é removido do
//   projeto, se não foi alterado.
// - project: do projeto. Só é criado quando falta; nunca é sobrescrito. O harness.yml só
//   ganha as chaves novas, e num projeto antigo nasce dos valores da tabela do AGENTS.md.
// - Projeto no formato antigo (`docs/`, harness.yml e AGENTS.md na raiz): os arquivos do
//   projeto são movidos para a `.harness/` (o AGENTS.md vira o `.harness/project.md`).
// - Modo silencioso (`silent`, ou um projeto cuja `.harness/` tem git próprio): nada do Harness
//   entra no git do projeto. Só instala a `.harness/` e o `.claude/`; os imports vão para o
//   CLAUDE.local.md, a configuração para o settings.local.json, e o `.git/info/exclude` esconde
//   tudo. Arquivo que o git do projeto acompanha nunca é mexido.
// - Workspace (`workspace`, ou um projeto com `repos` no harness.yml): a pasta acima dos
//   repositórios, que não é repositório. A `.harness/` ganha git próprio, e os arquivos da
//   raiz são os normais, porque o time não os vê; o PR template fica de fora. O harness.yml
//   nasce com o `repos` (`repos`, ou as subpastas que são repositórios git).
export function planInstall(target, { force = false, silent, workspace, repos, templateRoot = path.join(HARNESS_ROOT, 'template') } = {}) {
  const manifest = readManifest(target);
  const layout = layoutOf(target);
  const shared = workspace ?? layout.workspace;
  const quiet = !shared && (silent ?? layout.silent);
  const coreDir = path.join(templateRoot, 'core');
  const projectDir = path.join(templateRoot, 'project');
  const coreFiles = listFiles(coreDir).filter((file) => !(quiet || shared) || isSilentFile(file));
  const tracked = quiet ? trackedFiles(target) : new Set();
  const actions = [];
  const nextFiles = {};

  const moves = layout.legacy ? legacyMoves(target, coreFiles, manifest) : [];
  actions.push(...moves);
  const view = diskView(target, moves);

  for (const file of coreFiles) {
    const source = path.join(coreDir, file);
    const sourceHash = hashFile(source);
    const local = hashOrNull(view(file));
    const installed = manifest?.files[file];
    let action;
    if (tracked.has(file)) action = { action: 'manter', note: 'o git do projeto acompanha este arquivo: o modo silencioso não mexe nele' };
    else if (local === null) action = { action: 'criar' };
    else if (local === sourceHash) action = { action: 'igual' };
    else if (!manifest || local === installed) action = { action: 'atualizar', note: manifest ? null : 'sem manifesto: confira o diff' };
    else if (force) action = { action: 'atualizar', note: 'sobrescreve a edição feita no projeto' };
    else action = { action: 'manter', note: 'alterado no projeto; mude no Harness, ou rode com --force' };
    actions.push({ layer: 'core', file, source, ...action });
    nextFiles[file] = action.action === 'manter' ? installed : sourceHash;
  }

  // Arquivo que saiu do core: o manifesto diz que ele foi instalado; sem manifesto, vale o
  // histórico do git do Harness (o arquivo do projeto é igual a alguma versão antiga do core).
  const history = removedFromCore(templateRoot, nextFiles);
  const candidates = new Set([...Object.keys(manifest?.files ?? {}), ...history.keys()]);
  for (const file of candidates) {
    if (file in nextFiles) continue;
    const local = hashOrNull(path.join(target, file));
    if (local === null) continue;
    const known = manifest?.files[file] ? new Set([manifest.files[file]]) : history.get(file) ?? new Set();
    if (known.has(local) || force) actions.push({ layer: 'core', file, action: 'remover', note: 'saiu do Harness' });
    else {
      actions.push({ layer: 'core', file, action: 'manter', note: 'saiu do Harness, mas foi alterado no projeto; apague à mão se não usa' });
      if (manifest?.files[file]) nextFiles[file] = manifest.files[file];
    }
  }

  for (const file of listFiles(projectDir)) {
    if (file === CONFIG_FILE || file === CLAUDE_FILE) continue;
    const silentFile = quiet ? SILENT_PROJECT_FILES[file] : file;
    if (silentFile === null) continue;
    const dest = silentFile ?? file;
    // O que a migração traz do formato antigo já é o arquivo do projeto: o modelo não entra.
    if (moves.some((item) => item.action === 'mover' && item.file === dest)) continue;
    const source = path.join(projectDir, file);
    const local = hashOrNull(view(dest));
    let action = local === null ? 'criar' : local === hashFile(source) ? 'igual' : 'manter';
    const note = tracked.has(dest) ? 'o git do projeto acompanha este arquivo: o modo silencioso não mexe nele' : undefined;
    if (note) action = 'manter';
    actions.push({ layer: 'project', file: dest, source, action, ...(note ? { note } : {}) });
  }
  const settings = actions.find((item) => item.layer === 'project' && (item.file === SETTINGS_FILE || item.file === SETTINGS_LOCAL_FILE));
  if (settings) withGuard(settings, target);
  const config = configAction(target, path.join(projectDir, CONFIG_FILE), view);
  if (shared && config.action === 'criar') {
    const list = repos ?? findRepos(target);
    config.content = `${config.content.replace(/\s*$/, '\n')}\n# Workspace: os repositórios que este quadro gerencia, pastas relativas a esta.\nrepos: [${list.join(', ')}]\n`;
    config.note = `workspace com ${list.length} repositório(s): ${list.join(', ')}`;
  }
  actions.push(config);
  const imports = importsAction(target, path.join(projectDir, CLAUDE_FILE), quiet ? CLAUDE_LOCAL_FILE : CLAUDE_FILE);
  if (imports) actions.push(imports);
  if (quiet) actions.push(excludeAction(target, actions));
  else if (!shared) actions.push(gitignoreAction(target));

  return { target, manifest, silent: quiet, workspace: shared, ownRepo: quiet || shared, actions, files: nextFiles };
}

// As subpastas que são repositórios git, candidatas ao `repos` do workspace.
export function findRepos(target) {
  return fs
    .readdirSync(target, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && fs.existsSync(path.join(target, entry.name, '.git')))
    .map((entry) => entry.name)
    .sort();
}

// No modo silencioso só entram a `.harness/` e os comandos e agentes do `.claude/`: o PR
// template e o resto do core são do repositório, que é do time.
function isSilentFile(file) {
  return file.startsWith(`${HARNESS_DIR}/`) || file.startsWith('.claude/');
}

// Arquivos do projeto no modo silencioso: o que muda de nome, e o que não entra (null).
const SILENT_PROJECT_FILES = { [AGENTS_FILE]: null, [SETTINGS_FILE]: SETTINGS_LOCAL_FILE };

export function applyInstall(plan, { harness = harnessVersion() } = {}) {
  for (const item of plan.actions.filter((entry) => entry.action === 'mover')) {
    const dest = path.join(plan.target, item.file);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(path.join(plan.target, item.from), dest);
  }
  for (const item of plan.actions) {
    const dest = item.dest ?? path.join(plan.target, item.file);
    if (item.action === 'criar' || item.action === 'atualizar' || item.action === 'acrescentar') {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (item.content !== undefined) fs.writeFileSync(dest, item.content);
      else fs.copyFileSync(item.source, dest);
    } else if (item.action === 'remover') {
      fs.rmSync(dest);
    }
  }
  if (plan.actions.some((item) => item.action === 'mover' || item.action === 'remover')) removeEmptyDirs(path.join(plan.target, LEGACY_DIR));
  const manifest = { harness: harness.commit, updated_at: new Date().toISOString().slice(0, 10), files: sorted(plan.files) };
  fs.mkdirSync(path.join(plan.target, path.dirname(MANIFEST)), { recursive: true });
  fs.writeFileSync(path.join(plan.target, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  if (plan.ownRepo) return initHarnessRepo(plan.target, plan.workspace ? 'workspace' : 'modo silencioso');
  return null;
}

// No modo silencioso a `.harness/` tem o próprio git, privado e sem remote: o histórico serve
// à aprovação por hash, ao check-epic e à verificação, como no git do projeto. A instalação
// faz o primeiro commit; as atualizações ficam para o tech lead commitar.
function initHarnessRepo(target, mode) {
  const dir = path.join(target, HARNESS_DIR);
  if (fs.existsSync(path.join(dir, '.git'))) return null;
  const git = (args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git(['init', '-q']);
  git(['add', '-A']);
  try {
    git(['commit', '-q', '-m', `chore: Harness instalado (${mode})`]);
    return 'repositório próprio criado em .harness/, com o primeiro commit';
  } catch {
    return 'repositório próprio criado em .harness/, sem commit (configure o user.name e o user.email do git e commite lá)';
  }
}

// Arquivos que a instalação vai mexer e que têm mudança sem commit no projeto: mexer neles
// misturaria o trabalho do dono com a atualização.
export function dirtyTouched(plan) {
  const touched = plan.actions
    .filter((item) => !['igual', 'manter'].includes(item.action) && !item.dest)
    .flatMap((item) => (item.from ? [item.from, item.file] : [item.file]));
  if (touched.length === 0 || !isGitRepo(plan.target)) return [];
  // Sem os caminhos na linha de comando: uma migração mexe em centenas de arquivos, e o Windows
  // limita o tamanho dela.
  const wanted = new Set(touched);
  const output = execFileSync('git', ['-C', plan.target, 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'], {
    encoding: 'utf8',
    maxBuffer: 256 * 1024 * 1024,
  });
  return output
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(3))
    .filter((file) => wanted.has(file));
}

// Arquivos do core que o projeto tem diferentes do Harness atual (desatualizados ou faltando).
export function coreDrift(target, templateRoot = path.join(HARNESS_ROOT, 'template')) {
  const manifest = readManifest(target);
  if (!manifest) return null;
  const coreDir = path.join(templateRoot, 'core');
  if (!fs.existsSync(coreDir)) return null;
  // Os mesmos arquivos que o install instala: no silencioso e no workspace, só os da `.harness/`
  // e da `.claude/` (o PR template fica de fora), e no silencioso, nada que o git do time acompanhe.
  const layout = layoutOf(target);
  const quiet = !layout.workspace && layout.silent;
  const behind = listFiles(coreDir)
    .filter((file) => !(quiet || layout.workspace) || isSilentFile(file))
    .filter((file) => manifest.files[file] !== hashFile(path.join(coreDir, file)));
  if (!quiet || behind.length === 0) return behind;
  const tracked = trackedFiles(target);
  return behind.filter((file) => !tracked.has(file));
}

export function harnessVersion() {
  const run = (args) => execFileSync('git', ['-C', HARNESS_ROOT, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  try {
    return { commit: run(['rev-parse', '--short', 'HEAD']), dirty: run(['status', '--porcelain', '--', 'template']) !== '' };
  } catch {
    return { commit: 'desconhecido', dirty: false };
  }
}

export function readManifest(target) {
  try {
    return JSON.parse(fs.readFileSync(path.join(target, MANIFEST), 'utf8'));
  } catch {
    return null;
  }
}

// --- registro dos projetos, para o `update --all` ---

export function registryFile() {
  return path.join(process.env.HARNESS_HOME ?? path.join(os.homedir(), '.harness'), 'projects.json');
}

// Só os projetos que ainda têm o Harness: pasta apagada, ou instalação removida à mão, sai da
// lista sozinha (e do arquivo, no próximo install ou update).
export function readRegistry() {
  let projects;
  try {
    projects = JSON.parse(fs.readFileSync(registryFile(), 'utf8'));
  } catch {
    return [];
  }
  return [...new Set(projects.map(mainCheckout))].filter(isInstalled);
}

// O checkout principal de uma pasta que é um worktree do git, ou a própria pasta. Um
// `harness update` rodado num worktree (a branch que leva a atualização ao PR) registrava o
// worktree, e o quadro mostrava o mesmo projeto duas vezes. Só lê arquivos: o `.git` do
// worktree aponta para `.git/worktrees/<nome>`, e o `commondir` de lá, para o `.git` principal.
export function mainCheckout(dir) {
  const resolved = path.resolve(dir);
  try {
    const pointer = fs.readFileSync(path.join(resolved, '.git'), 'utf8').match(/^gitdir:\s*(.+?)\s*$/m);
    if (!pointer) return resolved;
    const gitDir = path.resolve(resolved, pointer[1]);
    const common = path.resolve(gitDir, fs.readFileSync(path.join(gitDir, 'commondir'), 'utf8').trim());
    return path.basename(common) === '.git' ? path.dirname(common) : resolved;
  } catch {
    return resolved;
  }
}

export function isInstalled(dir) {
  return readManifest(dir) !== null || fs.existsSync(path.join(dir, LEGACY_DIR, 'workflow.md'));
}

export function register(target) {
  const projects = [...new Set([...readRegistry(), mainCheckout(target)])].sort();
  fs.mkdirSync(path.dirname(registryFile()), { recursive: true });
  fs.writeFileSync(registryFile(), `${JSON.stringify(projects, null, 2)}\n`);
}

// --- migração do formato antigo ---

// Os arquivos do projeto que saem de `docs/` e da raiz para a `.harness/`. Os do core não
// mudam de lugar: os novos são criados e os antigos saem como qualquer arquivo que deixou o
// Harness. Destino que já existe fica como está, com aviso.
function legacyMoves(target, coreFiles, manifest) {
  const legacyCore = new Set([
    ...Object.keys(manifest?.files ?? {}),
    ...coreFiles.filter((file) => file.startsWith(`${HARNESS_DIR}/`)).map((file) => `${LEGACY_DIR}/${file.slice(HARNESS_DIR.length + 1)}`),
  ]);
  const pairs = [
    ['harness.yml', CONFIG_FILE],
    [AGENTS_FILE, `${HARNESS_DIR}/project.md`],
    [`${LEGACY_DIR}/architecture.md`, `${HARNESS_DIR}/architecture.md`],
    [`${LEGACY_DIR}/vision.md`, `${HARNESS_DIR}/vision.md`],
  ];
  for (const folder of ['board', 'plans', 'adr']) {
    const dir = path.join(target, LEGACY_DIR, folder);
    if (!fs.existsSync(dir)) continue;
    for (const file of listFiles(dir)) pairs.push([`${LEGACY_DIR}/${folder}/${file}`, `${HARNESS_DIR}/${folder}/${file}`]);
  }
  return pairs
    .filter(([from]) => !legacyCore.has(from) && fs.existsSync(path.join(target, from)))
    .map(([from, to]) =>
      fs.existsSync(path.join(target, to))
        ? { layer: 'project', file: from, action: 'manter', note: `já existe ${to}: junte os dois à mão` }
        : { layer: 'project', file: to, from, action: 'mover', note: `de ${from}` },
    );
}

// Onde está, antes de aplicar, o conteúdo que vai ficar em cada caminho: o que vai ser movido
// para lá vem da origem, e a origem de uma mudança passa a não existir.
function diskView(target, moves) {
  const into = new Map(moves.filter((item) => item.action === 'mover').map((item) => [item.file, item.from]));
  const out = new Set(into.values());
  return (file) => {
    if (into.has(file)) return path.join(target, into.get(file));
    if (out.has(file)) return null;
    return path.join(target, file);
  };
}

function removeEmptyDirs(dir) {
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) removeEmptyDirs(path.join(dir, entry.name));
  }
  if (fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
}

// --- harness.yml, CLAUDE.md, .gitignore e exclude ---

function configAction(target, templateFile, view) {
  const dest = view(CONFIG_FILE);
  const template = fs.readFileSync(templateFile, 'utf8');
  if (dest === null || !fs.existsSync(dest)) {
    const legacy = fs.existsSync(path.join(target, 'AGENTS.md')) ? loadConfig(target) : null;
    const migrated = configKeys().filter(({ name }) => legacy?.sources[name] === 'AGENTS.md');
    const firstId = lowestCardId(target);
    let content = firstId === null ? template : setValue(template, 'first_card_id', firstId);
    if (migrated.length === 0) return { layer: 'project', file: CONFIG_FILE, action: 'criar', content };
    for (const { key, name } of migrated) content = setValue(content, key, legacy.params[name]);
    return {
      layer: 'project',
      file: CONFIG_FILE,
      action: 'criar',
      content,
      note: 'com os valores da tabela Parâmetros do fluxo do AGENTS.md; apague a tabela do .harness/project.md',
    };
  }
  const current = fs.readFileSync(dest, 'utf8');
  const existing = new Set(Object.keys(parseFlatYaml(current)));
  const missing = template.split(/\r?\n/).filter((line) => {
    const key = /^(\w+):/.exec(line)?.[1];
    return key && !existing.has(key);
  });
  if (missing.length === 0) return { layer: 'project', file: CONFIG_FILE, action: 'igual' };
  const today = new Date().toISOString().slice(0, 10);
  const block = `\n# Chaves novas do Harness (${today})\n${missing.join('\n')}\n`;
  return {
    layer: 'project',
    file: CONFIG_FILE,
    action: 'acrescentar',
    content: `${current.replace(/\s*$/, '\n')}${block}`,
    note: `chaves novas: ${missing.map((line) => line.split(':')[0]).join(', ')}`,
  };
}

// As travas do Harness (`harness guard`, em guard.js) entram como um hook PreToolUse no
// settings do Claude Code: o settings.json ou, no modo silencioso, o settings.local.json. O
// arquivo é do projeto, então a trava é acrescentada nele, sem mexer no resto, quando falta.
export const GUARD_HOOK = { matcher: 'Bash|PowerShell|Edit|Write', hooks: [{ type: 'command', command: 'harness guard', timeout: 30 }] };

function withGuard(item, target) {
  if (item.note) return; // o git do time acompanha o arquivo: o modo silencioso não mexe nele
  const creating = item.action === 'criar';
  const current = item.content ?? fs.readFileSync(creating ? item.source : path.join(target, item.file), 'utf8');
  const result = addGuardHook(current);
  if (result === null) {
    // O modelo com a trava, como o install grava: é o mesmo arquivo, não um alterado.
    if (item.action === 'manter' && addGuardHook(fs.readFileSync(item.source, 'utf8'))?.content === current) item.action = 'igual';
    return;
  }
  if (result.error) {
    item.note = `não é um JSON válido: a trava do Harness (o hook harness guard) não foi gravada`;
    return;
  }
  item.content = result.content;
  if (!creating) {
    item.action = 'acrescentar';
    item.note = 'a trava do Harness: o hook harness guard';
  }
}

// O settings com o hook da trava, ou null se ele já está lá.
export function addGuardHook(text) {
  let settings;
  try {
    settings = JSON.parse(text);
  } catch {
    return { error: true };
  }
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) return { error: true };
  settings.hooks ??= {};
  settings.hooks.PreToolUse ??= [];
  const present = settings.hooks.PreToolUse.some((group) => group?.hooks?.some((hook) => /\bharness guard\b/.test(hook?.command ?? '')));
  if (present) return null;
  settings.hooks.PreToolUse.push(GUARD_HOOK);
  return { content: `${JSON.stringify(settings, null, 2)}\n` };
}

// Troca o valor de uma chave mantendo o comentário na mesma coluna.
function setValue(yaml, key, value) {
  return yaml.replace(new RegExp(`^(${key}:\\s*)(.*?)(\\s{2,}#.*)?$`, 'm'), (_, head, old, comment) => {
    const text = `${key}: ${value}`;
    if (!comment) return text;
    const column = head.length + old.length + /^\s*/.exec(comment)[0].length;
    const note = comment.trimStart();
    return text.length + 2 <= column ? `${text.padEnd(column)}${note}` : `${text}  ${note}`;
  });
}

// O CLAUDE.md é do projeto, mas precisa importar o que o Harness carrega em toda sessão (o
// guia): as linhas `@...` do modelo que faltarem são acrescentadas no fim, e os imports do
// formato antigo saem. No modo silencioso o arquivo é o CLAUDE.local.md, que o Claude Code
// carrega junto com o CLAUDE.md do repositório, e que o exclude esconde.
function importsAction(target, templateFile, file) {
  if (!fs.existsSync(templateFile)) return null;
  const template = fs.readFileSync(templateFile, 'utf8');
  const dest = path.join(target, file);
  if (!fs.existsSync(dest)) return { layer: 'project', file, action: 'criar', content: template };
  const current = fs.readFileSync(dest, 'utf8');
  const lines = new Set(current.split(/\r?\n/).map((line) => line.trim()));
  const missing = template.split(/\r?\n/).filter((line) => line.startsWith('@') && !lines.has(line.trim()));
  if (missing.length === 0) return { layer: 'project', file, action: 'igual' };
  // O import antigo vira o novo no mesmo lugar; os que sobrarem vão para o fim.
  const pending = [...missing];
  let replaced = 0;
  const updated = current.split(/\r?\n/).map((line) => {
    const legacy = LEGACY_IMPORTS[line.trim()];
    if (legacy === undefined) return line;
    replaced += 1;
    const index = pending.indexOf(legacy);
    if (index < 0) return null;
    pending.splice(index, 1);
    return legacy;
  });
  const body = updated.filter((line) => line !== null).join('\n').replace(/\s*$/, '\n');
  return {
    layer: 'project',
    file,
    action: 'acrescentar',
    content: pending.length > 0 ? `${body}${pending.join('\n')}\n` : body,
    note: `importa ${missing.map((line) => line.slice(1)).join(', ')}${replaced > 0 ? ' no lugar dos imports do formato antigo' : ''}`,
  };
}

// Num quadro que já existe, o primeiro id é o menor que está lá.
function lowestCardId(target) {
  const dir = path.join(target, layoutOf(target).cards);
  if (!fs.existsSync(dir)) return null;
  const ids = fs
    .readdirSync(dir)
    .map((name) => /^(\d+)-.+\.md$/.exec(name)?.[1])
    .filter(Boolean)
    .map(Number);
  return ids.length > 0 ? Math.min(...ids) : null;
}

// O `.git/info/exclude` é o .gitignore que não vai para o commit, e vale para todos os
// worktrees. O Harness guarda nele um bloco seu, refeito a cada atualização: a `.harness/`, a
// pasta dos worktrees e cada arquivo dele fora da `.harness/` (o `.claude/` pode ter arquivos do time).
const EXCLUDE_START = '# Harness (modo silencioso): não edite este bloco, o `harness update` o refaz.';
const EXCLUDE_END = '# fim do Harness';

function excludeAction(target, actions) {
  const worktrees = loadConfig(target).params.worktreesDir.replace(/^\/|\/$/g, '');
  const outside = actions
    .filter((item) => item.action !== 'remover' && !item.file.startsWith(`${HARNESS_DIR}/`) && !item.note?.startsWith('o git do projeto'))
    .map((item) => `/${item.file}`);
  const lines = [EXCLUDE_START, `/${HARNESS_DIR}/`, `/${worktrees}/`, ...[...new Set(outside)].sort(), EXCLUDE_END];
  const dest = excludeFile(target);
  const file = '.git/info/exclude';
  if (!dest) return { layer: 'project', file, action: 'manter', note: 'não é um repositório git: nada para esconder' };
  const current = fs.existsSync(dest) ? fs.readFileSync(dest, 'utf8') : '';
  const block = new RegExp(`${escapeRegExp(EXCLUDE_START)}[\\s\\S]*?${escapeRegExp(EXCLUDE_END)}\\n?`);
  const base = current.replace(block, '').replace(/\s*$/, '');
  const content = `${base ? `${base}\n\n` : ''}${lines.join('\n')}\n`;
  if (content === current) return { layer: 'project', file, dest, action: 'igual' };
  return { layer: 'project', file, dest, action: current ? 'acrescentar' : 'criar', content, note: 'esconde do git do projeto o que é do Harness' };
}

function excludeFile(target) {
  try {
    const common = execFileSync('git', ['-C', target, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return path.join(path.resolve(target, common), 'info', 'exclude');
  } catch {
    return null;
  }
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Os arquivos que o git do projeto acompanha: o modo silencioso nunca mexe neles.
function trackedFiles(target) {
  try {
    const output = execFileSync('git', ['-C', target, 'ls-files'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
    return new Set(output.split(/\r?\n/).filter(Boolean));
  } catch {
    return new Set();
  }
}

function gitignoreAction(target) {
  const worktrees = loadConfig(target).params.worktreesDir.replace(/^\/|\/$/g, '');
  const line = `/${worktrees}/`;
  const file = path.join(target, '.gitignore');
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const listed = current?.split(/\r?\n/).some((entry) => [line, `${worktrees}/`, `/${worktrees}`, worktrees].includes(entry.trim()));
  if (listed) return { layer: 'project', file: '.gitignore', action: 'igual' };
  const block = `# Worktrees das fatias (.harness/workflow.md)\n${line}\n`;
  return {
    layer: 'project',
    file: '.gitignore',
    action: current === null ? 'criar' : 'acrescentar',
    content: current === null ? block : `${current.replace(/\s*$/, '\n')}\n${block}`,
    note: `ignora ${line}`,
  };
}

// Os arquivos que já estiveram no core e saíram, com o hash de cada versão que tiveram, pelo
// histórico do git do Harness. Template fora de um repositório git: nenhum.
function removedFromCore(templateRoot, current) {
  const result = new Map();
  const git = (args) => execFileSync('git', ['-C', templateRoot, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  let prefix;
  try {
    prefix = git(['rev-parse', '--show-prefix']).trim();
  } catch {
    return result;
  }
  const coreRef = `${prefix}core/`;
  const deleted = git(['log', '--format=', '--name-only', '--no-renames', '--diff-filter=D', '--', `:(top)${coreRef}`])
    .split(/\r?\n/)
    .filter(Boolean)
    .map((name) => name.slice(coreRef.length))
    .filter((name) => !(name in current));
  for (const file of new Set(deleted)) {
    const hashes = new Set();
    for (const commit of git(['log', '--format=%H', '--', `:(top)${coreRef}${file}`]).split(/\r?\n/).filter(Boolean)) {
      try {
        hashes.add(hashText(git(['show', `${commit}:${coreRef}${file}`])));
      } catch {
        // No commit que apagou o arquivo ele não existe: só as versões anteriores contam.
      }
    }
    result.set(file, hashes);
  }
  return result;
}

// --- arquivos ---

function listFiles(dir, base = dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full, base));
    else files.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return files.sort();
}

// Hash do conteúdo com fim de linha LF, para o CRLF do Windows não parecer edição.
function hashFile(file) {
  return hashText(fs.readFileSync(file).toString('utf8'));
}

function hashText(text) {
  return crypto.createHash('sha256').update(text.replace(/\r\n/g, '\n')).digest('hex').slice(0, 16);
}

function hashOrNull(file) {
  return file !== null && fs.existsSync(file) ? hashFile(file) : null;
}

function isGitRepo(dir) {
  try {
    execFileSync('git', ['-C', dir, 'rev-parse', '--git-dir'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function sorted(object) {
  return Object.fromEntries(Object.entries(object).filter(([, hash]) => hash).sort(([a], [b]) => a.localeCompare(b)));
}

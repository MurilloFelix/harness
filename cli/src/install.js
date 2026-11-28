import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG_FILE, configKeys, loadConfig } from './config.js';
import { parseFlatYaml } from './frontmatter.js';

export const HARNESS_ROOT = path.normalize(fileURLToPath(new URL('../../', import.meta.url)));
export const MANIFEST = '.harness/manifest.json';
const CLAUDE_FILE = 'CLAUDE.md';

// Instala ou atualiza o Harness num projeto.
//
// - core: genérico. Criado se falta; atualizado se o projeto não o alterou desde a última
//   instalação (o manifesto guarda o hash de cada arquivo); mantido, com aviso, se foi
//   alterado no projeto (`force` sobrescreve). Arquivo que saiu do Harness é removido do
//   projeto, se não foi alterado.
// - project: do projeto. Só é criado quando falta; nunca é sobrescrito. O harness.yml só
//   ganha as chaves novas, e num projeto antigo nasce dos valores da tabela do AGENTS.md.
export function planInstall(target, { force = false, templateRoot = path.join(HARNESS_ROOT, 'template') } = {}) {
  const manifest = readManifest(target);
  const coreDir = path.join(templateRoot, 'core');
  const projectDir = path.join(templateRoot, 'project');
  const actions = [];
  const nextFiles = {};

  for (const file of listFiles(coreDir)) {
    const source = path.join(coreDir, file);
    const sourceHash = hashFile(source);
    const local = hashOrNull(path.join(target, file));
    const installed = manifest?.files[file];
    let action;
    if (local === null) action = { action: 'criar' };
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
    const source = path.join(projectDir, file);
    const local = hashOrNull(path.join(target, file));
    const action = local === null ? 'criar' : local === hashFile(source) ? 'igual' : 'manter';
    actions.push({ layer: 'project', file, source, action });
  }
  actions.push(configAction(target, path.join(projectDir, CONFIG_FILE)));
  const imports = importsAction(target, path.join(projectDir, CLAUDE_FILE));
  if (imports) actions.push(imports);
  actions.push(gitignoreAction(target));

  return { target, manifest, actions, files: nextFiles };
}

export function applyInstall(plan, { harness = harnessVersion() } = {}) {
  for (const item of plan.actions) {
    const dest = path.join(plan.target, item.file);
    if (item.action === 'criar' || item.action === 'atualizar' || item.action === 'acrescentar') {
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      if (item.content !== undefined) fs.writeFileSync(dest, item.content);
      else fs.copyFileSync(item.source, dest);
    } else if (item.action === 'remover') {
      fs.rmSync(dest);
    }
  }
  const manifest = { harness: harness.commit, updated_at: new Date().toISOString().slice(0, 10), files: sorted(plan.files) };
  fs.mkdirSync(path.join(plan.target, path.dirname(MANIFEST)), { recursive: true });
  fs.writeFileSync(path.join(plan.target, MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
}

// Arquivos que a instalação vai mexer e que têm mudança sem commit no projeto: mexer neles
// misturaria o trabalho do dono com a atualização.
export function dirtyTouched(plan) {
  const touched = plan.actions.filter((item) => !['igual', 'manter'].includes(item.action)).map((item) => item.file);
  if (touched.length === 0 || !isGitRepo(plan.target)) return [];
  const output = execFileSync('git', ['-C', plan.target, 'status', '--porcelain', '--', ...touched], { encoding: 'utf8' });
  return output
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => line.slice(3).replace(/^"|"$/g, ''));
}

// Arquivos do core que o projeto tem diferentes do Harness atual (desatualizados ou faltando).
export function coreDrift(target, templateRoot = path.join(HARNESS_ROOT, 'template')) {
  const manifest = readManifest(target);
  if (!manifest) return null;
  const coreDir = path.join(templateRoot, 'core');
  if (!fs.existsSync(coreDir)) return null;
  return listFiles(coreDir).filter((file) => manifest.files[file] !== hashFile(path.join(coreDir, file)));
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

export function readRegistry() {
  try {
    return JSON.parse(fs.readFileSync(registryFile(), 'utf8'));
  } catch {
    return [];
  }
}

export function register(target) {
  const projects = [...new Set([...readRegistry(), path.resolve(target)])].sort();
  fs.mkdirSync(path.dirname(registryFile()), { recursive: true });
  fs.writeFileSync(registryFile(), `${JSON.stringify(projects, null, 2)}\n`);
}

// --- harness.yml e .gitignore ---

function configAction(target, templateFile) {
  const dest = path.join(target, CONFIG_FILE);
  const template = fs.readFileSync(templateFile, 'utf8');
  if (!fs.existsSync(dest)) {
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
      note: 'com os valores da tabela Parâmetros do fluxo do AGENTS.md; apague a tabela de lá',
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
// guia): as linhas `@...` do modelo que faltarem são acrescentadas no fim, e nada mais muda.
function importsAction(target, templateFile) {
  if (!fs.existsSync(templateFile)) return null;
  const template = fs.readFileSync(templateFile, 'utf8');
  const dest = path.join(target, CLAUDE_FILE);
  if (!fs.existsSync(dest)) return { layer: 'project', file: CLAUDE_FILE, action: 'criar', content: template };
  const current = fs.readFileSync(dest, 'utf8');
  const lines = new Set(current.split(/\r?\n/).map((line) => line.trim()));
  const missing = template.split(/\r?\n/).filter((line) => line.startsWith('@') && !lines.has(line.trim()));
  if (missing.length === 0) return { layer: 'project', file: CLAUDE_FILE, action: 'igual' };
  return {
    layer: 'project',
    file: CLAUDE_FILE,
    action: 'acrescentar',
    content: `${current.replace(/\s*$/, '\n')}${missing.join('\n')}\n`,
    note: `importa ${missing.map((line) => line.slice(1)).join(', ')}`,
  };
}

// Num quadro que já existe, o primeiro id é o menor que está lá.
function lowestCardId(target) {
  const dir = path.join(target, 'docs', 'board', 'cards');
  if (!fs.existsSync(dir)) return null;
  const ids = fs
    .readdirSync(dir)
    .map((name) => /^(\d+)-.+\.md$/.exec(name)?.[1])
    .filter(Boolean)
    .map(Number);
  return ids.length > 0 ? Math.min(...ids) : null;
}

function gitignoreAction(target) {
  const worktrees = loadConfig(target).params.worktreesDir.replace(/^\/|\/$/g, '');
  const line = `/${worktrees}/`;
  const file = path.join(target, '.gitignore');
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const listed = current?.split(/\r?\n/).some((entry) => [line, `${worktrees}/`, `/${worktrees}`, worktrees].includes(entry.trim()));
  if (listed) return { layer: 'project', file: '.gitignore', action: 'igual' };
  const block = `# Worktrees das fatias (docs/workflow.md)\n${line}\n`;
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
  const deleted = git(['log', '--format=', '--name-only', '--diff-filter=D', '--', `:(top)${coreRef}`])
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
  return fs.existsSync(file) ? hashFile(file) : null;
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

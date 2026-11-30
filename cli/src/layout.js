import fs from 'node:fs';
import path from 'node:path';
import { createGit } from './git.js';

// Onde moram os arquivos do Harness num projeto.
//
// - Hoje: tudo em `.harness/` (o harness.yml, o project.md, o quadro, os planos, o fluxo).
// - Formato antigo, de antes da `.harness/`: o fluxo e o quadro em `docs/`, o harness.yml e o
//   AGENTS.md na raiz. Continua lido até o `harness update` migrar o projeto.
// - Modo silencioso: a `.harness/` é um repositório git próprio, fora do git do projeto
//   (o `.git/info/exclude` a esconde). O plano mora nela, e não na branch da fatia.
export const HARNESS_DIR = '.harness';
export const LEGACY_DIR = 'docs';

export function layoutOf(root) {
  const legacy = isLegacy(root);
  const base = legacy ? LEGACY_DIR : HARNESS_DIR;
  return {
    root,
    legacy,
    silent: !legacy && fs.existsSync(path.join(root, HARNESS_DIR, '.git')),
    base,
    config: legacy ? 'harness.yml' : `${HARNESS_DIR}/harness.yml`,
    project: legacy ? 'AGENTS.md' : `${HARNESS_DIR}/project.md`,
    cards: `${base}/board/cards`,
    epics: `${base}/board/epics`,
    plans: `${base}/plans`,
    vision: `${base}/vision.md`,
    visionTemplate: `${base}/_vision.md`,
    workflow: `${base}/workflow.md`,
  };
}

// Formato antigo: sem `.harness/` com o quadro ou a configuração, e com algo do Harness em `docs/`
// ou o harness.yml na raiz. Um projeto vazio já nasce no formato novo.
function isLegacy(root) {
  const has = (file) => fs.existsSync(path.join(root, file));
  if (has(`${HARNESS_DIR}/harness.yml`) || has(`${HARNESS_DIR}/board`) || has(`${HARNESS_DIR}/project.md`)) return false;
  return has('harness.yml') || has(`${LEGACY_DIR}/workflow.md`) || has(`${LEGACY_DIR}/board`);
}

// A raiz do projeto a partir de qualquer pasta dele. No modo silencioso a `.harness/` tem o
// próprio git: rodar de dentro dela acharia o repositório errado, então a raiz é a pasta acima.
export function projectDir(dir) {
  let current = path.resolve(dir);
  for (;;) {
    if (path.basename(current) === HARNESS_DIR && fs.existsSync(path.join(current, '.git'))) return path.dirname(current);
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(dir);
    current = parent;
  }
}

// O histórico dos arquivos do Harness no último commit: no git do projeto ou, no modo
// silencioso, no git da `.harness/`. Os caminhos são sempre relativos à raiz do projeto.
export function harnessHistory(layout) {
  if (!layout.silent) {
    const git = createGit(layout.root);
    return { readFile: (file) => git.readFile('HEAD', file), listFiles: (folder) => git.listFiles('HEAD', folder) };
  }
  const git = createGit(path.join(layout.root, HARNESS_DIR));
  const inner = (file) => file.slice(HARNESS_DIR.length + 1);
  return { readFile: (file) => git.readFile('HEAD', inner(file)), listFiles: (folder) => git.listFiles('HEAD', inner(folder)) };
}

// A pasta da fatia no disco, onde o dono e os agentes escrevem: no modo silencioso, na
// `.harness/` do checkout principal; senão, no worktree (no formato que a branch dele tiver).
// Fatia aberta antes da migração, que já trouxe a integração migrada: o worktree tem a
// `.harness/`, mas o plano continua em `docs/plans/` até alguém movê-lo.
export function sliceDirOnDisk(layout, worktree, base) {
  if (layout.silent) return path.join(layout.root, layout.plans, base);
  if (!worktree) return null;
  const current = path.join(worktree, layoutOf(worktree).plans, base);
  const legacy = path.join(worktree, LEGACY_DIR, 'plans', base);
  return !fs.existsSync(current) && fs.existsSync(legacy) ? legacy : current;
}

// O project.md (ou o AGENTS.md antigo) que vale para a fatia: o do worktree, que pode ter
// mudado na branch; no modo silencioso, o do checkout principal, porque o worktree não o tem.
export function projectFileFor(layout, worktree) {
  if (layout.silent || !worktree) return path.join(layout.root, layout.project);
  return path.join(worktree, layoutOf(worktree).project);
}

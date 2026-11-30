import fs from 'node:fs';
import path from 'node:path';
import { computeColumn } from './column.js';
import { loadConfig } from './config.js';
import { parseFrontMatter } from './frontmatter.js';
import { createGit } from './git.js';
import { readEpics } from './epics.js';
import { coreDrift } from './install.js';
import { latestByBranch, listPullRequests, prSummary } from './github.js';
import { HARNESS_DIR, LEGACY_DIR, layoutOf, projectDir, sliceDirOnDisk } from './layout.js';
import { readSlice } from './slice.js';

// O projeto visto pelo Harness: o checkout principal (a integração, inclusive o que o dono
// editou sem commitar), os parâmetros do fluxo, os cards, as branches e os worktrees.
export function openProject(dir) {
  const git = createGit(projectDir(dir));
  const root = git.mainWorktree();
  const layout = layoutOf(root);
  const config = loadConfig(root);
  const { params } = config;
  return {
    git,
    root,
    layout,
    params,
    config,
    cards: readCards(root, layout),
    branches: git.localBranches(),
    worktrees: git.worktreesByBranch(),
  };
}

// Onde estão os arquivos da fatia de um card: no worktree, se houver; senão, na branch.
// Sem branch, `source` é null.
export function locateSlice(project, card) {
  const branch = findBranch(card, project.branches, project.params);
  const worktree = branch ? project.worktrees.get(branch) ?? null : null;
  const dir = branch ? sliceDirOnDisk(project.layout, worktree, card.base) : null;
  const folder = branch && !dir ? branchFolder(project.git, branch, card.base) : null;
  return {
    branch,
    worktree,
    dir,
    source: branch ? sliceSource(project.git, branch, dir, folder) : null,
    pathOf: (file) => locate(file, dir, branch, folder ?? `${project.layout.plans}/${card.base}`),
  };
}

export function findCard(project, id) {
  const card = project.cards.find((candidate) => candidate.id === id);
  if (!card) throw new Error(`o card #${id} não existe em ${project.layout.cards}`);
  return card;
}

// Junta o quadro inteiro: cada card com a coluna calculada.
// `pullRequestsFor` troca a consulta ao gh (a página do quadro usa uma com cache).
export function loadBoard(dir, { useGitHub = true, pullRequestsFor = listPullRequests } = {}) {
  const project = openProject(dir);
  const { root, params, cards, config } = project;
  const pullRequests = useGitHub ? pullRequestsFor(root) : null;
  const prByBranch = pullRequests ? latestByBranch(pullRequests) : null;
  const doneIds = new Set(cards.filter((card) => card.coluna === 'feito').map((card) => card.id));

  const entries = cards.map((card) => {
    const { branch, worktree, source, pathOf } = locateSlice(project, card);
    const slice = source ? readSlice(source) : null;
    const pr = prFor(prByBranch, branch);
    const result = computeColumn({
      card,
      branch,
      pr,
      slice,
      openDependencies: card.depende.filter((id) => !doneIds.has(id)),
      releasePr: card.tipo === 'release' ? releasePrFor(pullRequests, card, params) : undefined,
    });
    return {
      ...card,
      branch,
      worktree,
      planStatus: slice?.planStatus ?? null,
      pr: prSummary(pr),
      ...result,
      file: pathOf(result.file),
    };
  });

  const warnings = entries.filter((entry) => entry.warning).map((entry) => `#${entry.id}: ${entry.warning}`);
  if (pullRequests === null && useGitHub) warnings.unshift('gh indisponível: o estado dos PRs não foi conferido');
  warnings.unshift(...config.warnings);
  const drift = coreDrift(root);
  if (drift?.length > 0) {
    warnings.push(`${drift.length} arquivo(s) do core estão atrás do Harness: peça "atualiza o Harness" no chat ou rode harness update`);
  }
  warnings.push(...brokenDependencies(entries));
  return { root, layout: project.layout, params, cards: entries, epics: readEpics(root), capacity: capacity(entries, params), warnings };
}

// Os limites do harness.yml: trilha é card implementando até o merge; plano aberto
// é fatia com branch e plano ainda não aprovado.
function capacity(entries, params) {
  const active = entries.filter((entry) => entry.branch && entry.column !== 'feito');
  const implementing = ['em-implementacao', 'implementado'];
  return {
    tracks: {
      used: active.filter((entry) => entry.tipo === 'correcao' || implementing.includes(entry.planStatus)).length,
      limit: params.tracks,
    },
    openPlans: {
      used: active.filter((entry) => entry.tipo === 'fatia' && !['aprovado', ...implementing].includes(entry.planStatus)).length,
      limit: params.openPlans,
    },
  };
}

function readCards(root, layout) {
  const dir = path.join(root, layout.cards);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => /^\d+-.+\.md$/.test(name))
    .map((name) => {
      const { data } = parseFrontMatter(fs.readFileSync(path.join(dir, name), 'utf8'));
      const base = name.slice(0, -'.md'.length);
      return {
        id: typeof data.id === 'number' ? data.id : Number(base.split('-')[0]),
        base,
        titulo: data.titulo ?? base,
        epico: data.epico ?? null,
        coluna: data.coluna ?? null,
        tipo: data.tipo ?? 'fatia',
        depende: (data.depende ?? []).filter((id) => typeof id === 'number'),
        tags: data.tags ?? [],
        cobre: (data.cobre ?? []).map(String),
        prioridade: typeof data.prioridade === 'number' ? data.prioridade : null,
        ticket: data.ticket ?? null,
        branch: typeof data.branch === 'string' && data.branch ? data.branch : null,
        cardFile: `${layout.cards}/${name}`,
      };
    })
    .sort((a, b) => a.id - b.id);
}

// A branch é a do campo `branch` do card (no modo silencioso, no padrão do projeto) ou
// `<prefixo><id>-<slug>`; aceita também um slug diferente, se o id bater.
function findBranch(card, branches, params) {
  if (card.tipo === 'release') return null;
  if (card.branch) return branches.includes(card.branch) ? card.branch : null;
  const prefix = card.tipo === 'correcao' ? params.fixPrefix : params.slicePrefix;
  const exact = `${prefix}${card.base}`;
  if (branches.includes(exact)) return exact;
  return branches.find((branch) => branch.startsWith(`${prefix}${card.id}-`)) ?? null;
}

// A pasta da fatia numa branch sem worktree: na `.harness/` ou, numa branch de antes da
// migração, em `docs/`.
function branchFolder(git, branch, base) {
  const current = `${HARNESS_DIR}/plans/${base}`;
  const legacy = `${LEGACY_DIR}/plans/${base}`;
  return git.listFiles(branch, current).length === 0 && git.listFiles(branch, legacy).length > 0 ? legacy : current;
}

function sliceSource(git, branch, dir, folder) {
  if (dir) {
    return {
      list: () => (fs.existsSync(dir) ? fs.readdirSync(dir) : []),
      read: (name) => readText(path.join(dir, name)),
    };
  }
  return {
    list: () => git.listFiles(branch, folder),
    read: (name) => git.readFile(branch, `${folder}/${name}`),
  };
}

function prFor(prByBranch, branch) {
  if (!branch) return null;
  if (prByBranch === null) return undefined;
  return prByBranch.get(branch) ?? null;
}

function releasePrFor(pullRequests, card, params) {
  if (pullRequests === null) return undefined;
  const candidates = pullRequests
    .filter((pr) => pr.baseRefName === params.stable && pr.headRefName === params.integration)
    .filter((pr) => pr.title.includes(`[${card.id}]`))
    .sort((a, b) => b.number - a.number);
  return candidates[0] ?? null;
}

// O caminho que o dono abre: no disco, se houver; senão, `branch:caminho`.
function locate(file, dir, branch, folder) {
  if (!file) return null;
  if (dir) return path.join(dir, file);
  const relative = `${folder}/${file}`;
  return branch ? `${branch}:${relative}` : relative;
}

function brokenDependencies(entries) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const warnings = [];
  for (const entry of entries) {
    for (const id of entry.depende) {
      const dependency = byId.get(id);
      if (!dependency) warnings.push(`#${entry.id} depende de #${id}, que não existe`);
      else if (dependency.coluna === 'descartado') warnings.push(`#${entry.id} depende de #${id}, que foi descartado: bloqueia para sempre`);
    }
  }
  return warnings;
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

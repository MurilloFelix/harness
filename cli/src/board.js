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
// editou sem commitar), os parâmetros do fluxo, os cards e os repositórios, cada um com as
// branches e os worktrees. Fora do workspace há um repositório só, o do projeto.
export function openProject(dir) {
  const start = projectDir(dir);
  const workspace = layoutOf(start).workspace;
  const root = workspace ? start : createGit(start).mainWorktree();
  const layout = layoutOf(root);
  const config = loadConfig(root);
  const { params } = config;
  const repos = workspace ? layout.repos.map((name) => openRepo(root, name)) : [openRepo(root, null)];
  return {
    git: repos[0]?.git ?? null,
    root,
    layout,
    params,
    config,
    cards: readCards(root, layout),
    repos,
    branches: repos[0]?.branches ?? [],
    worktrees: repos[0]?.worktrees ?? new Map(),
  };
}

// Um repositório do projeto. No workspace, uma pasta que falta ou não é repositório vira aviso,
// e não erro: o resto do quadro continua.
function openRepo(root, name) {
  const dir = name === null ? root : path.join(root, name);
  try {
    const git = createGit(dir);
    return { name, dir, git, branches: git.localBranches(), worktrees: git.worktreesByBranch() };
  } catch {
    return { name, dir, git: null, branches: [], worktrees: new Map(), missing: true };
  }
}

// O repositório de um card: fora do workspace, o do projeto; no workspace, o do campo `repo`
// (com um repositório só na lista, ele é o padrão).
export function repoOf(project, card) {
  if (!project.layout.workspace) return project.repos[0];
  if (card.repo) return project.repos.find((repo) => repo.name === card.repo) ?? null;
  return project.repos.length === 1 ? project.repos[0] : null;
}

// Onde estão os arquivos da fatia de um card: no worktree, se houver; senão, na branch.
// Sem branch, `source` é null.
export function locateSlice(project, card) {
  const repo = repoOf(project, card);
  const branch = repo?.git ? findBranch(card, repo.branches, project.params) : null;
  const worktree = branch ? repo.worktrees.get(branch) ?? null : null;
  const dir = branch ? sliceDirOnDisk(project.layout, worktree, card.base) : null;
  const folder = branch && !dir ? branchFolder(repo.git, branch, card.base) : null;
  return {
    repo,
    branch,
    worktree,
    dir,
    source: branch ? sliceSource(repo.git, branch, dir, folder) : null,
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
  const { root, params, cards, config, layout } = project;
  // Os PRs de cada repositório: o mesmo nome de branch em dois repositórios são duas fatias.
  const pullRequests = new Map(project.repos.map((repo) => [repo.dir, useGitHub && repo.git ? pullRequestsFor(repo.dir) : null]));
  const prsByRepo = new Map([...pullRequests].map(([repoDir, list]) => [repoDir, list ? latestByBranch(list) : null]));
  const located = cards.map((card) => {
    const { repo, branch, worktree, source, pathOf } = locateSlice(project, card);
    const slice = source ? readSlice(source) : null;
    const pr = repo ? prFor(prsByRepo.get(repo.dir), branch) : null;
    return { card, repo, branch, worktree, slice, pr, pathOf };
  });
  const columnOf = ({ card, branch, pr, slice }, doneIds) =>
    computeColumn({
      card,
      branch,
      pr,
      slice,
      openDependencies: card.depende.filter((id) => !doneIds.has(id)),
      releasePr: card.tipo === 'release' && !layout.workspace ? releasePrFor(pullRequests.get(root), card, params) : undefined,
    });
  // Dependência cumprida é a que está em Feito no quadro: `coluna: feito` no card, ou o PR já
  // mergeado, antes de o `harness prune` gravar o feito. A coluna de um card com branch não
  // depende das dependências, então ela sai primeiro.
  const withBranch = new Map(located.filter((item) => item.branch).map((item) => [item.card.id, columnOf(item, new Set())]));
  const doneIds = new Set(
    located
      .filter(({ card }) => card.coluna === 'feito' || withBranch.get(card.id)?.column === 'feito')
      .map(({ card }) => card.id),
  );

  const entries = located.map((item) => {
    const { card, repo, branch, worktree, slice, pr, pathOf } = item;
    const result = withBranch.get(card.id) ?? columnOf(item, doneIds);
    return {
      ...card,
      repo: layout.workspace ? repo?.name ?? card.repo : null,
      branch,
      worktree,
      planStatus: slice?.planStatus ?? null,
      pr: prSummary(pr),
      ...result,
      file: pathOf(result.file),
    };
  });

  const warnings = entries.filter((entry) => entry.warning).map((entry) => `#${entry.id}: ${entry.warning}`);
  // `undefined` é a primeira consulta ainda a caminho (a página do quadro): não é falta do gh.
  if (useGitHub && project.repos.some((repo) => repo.git && pullRequests.get(repo.dir) === null)) {
    warnings.unshift('gh indisponível: o estado dos PRs não foi conferido');
  }
  warnings.unshift(...config.warnings, ...workspaceWarnings(project));
  const drift = coreDrift(root);
  if (drift?.length > 0) {
    warnings.push(`${drift.length} arquivo(s) do core estão atrás do Harness: peça "atualiza o Harness" no chat ou rode harness update`);
  }
  warnings.push(...brokenDependencies(entries));
  return { root, layout: project.layout, params, cards: entries, epics: readEpics(root), capacity: capacity(entries, params), warnings };
}

// No workspace: repositório da lista que não existe, e card que não diz o repositório (ou
// diz um fora da lista) quando já precisaria de um.
function workspaceWarnings(project) {
  if (!project.layout.workspace) return [];
  const warnings = project.repos.filter((repo) => repo.missing).map((repo) => `repos: "${repo.name}" não é um repositório git em ${repo.dir}`);
  const names = project.repos.map((repo) => repo.name).join(', ');
  for (const card of project.cards) {
    if (card.repo && !project.repos.some((repo) => repo.name === card.repo)) {
      warnings.push(`#${card.id}: repo "${card.repo}" não está no repos do harness.yml (${names})`);
    } else if (!card.repo && project.repos.length > 1 && ['start', null].includes(card.coluna) && card.tipo !== 'release') {
      warnings.push(`#${card.id}: diga em que repositório o card mexe (repo: ${names})`);
    }
  }
  return warnings;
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
        repo: typeof data.repo === 'string' && data.repo ? data.repo : null,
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
  if (pullRequests == null) return undefined; // sem gh, ou a primeira consulta ainda a caminho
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

const CLOSED = new Set(['feito', 'descartado']);

function brokenDependencies(entries) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  const warnings = [];
  for (const entry of entries) {
    // Card feito ou descartado não espera mais ninguém: a dependência dele não bloqueia nada.
    if (CLOSED.has(entry.column)) continue;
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

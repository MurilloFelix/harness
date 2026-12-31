import fs from 'node:fs';
import path from 'node:path';
import { computeColumn } from './column.js';
import { autonomyOf, autonomyWarnings, pilotBlocked } from './pilot.js';
import { releaseNeedsScript, releaseOpenItems, releaseTest } from './release.js';
import { loadConfig } from './config.js';
import { parseFrontMatter } from './frontmatter.js';
import { byBranch, createGit } from './git.js';
import { readEpics } from './epics.js';
import { ticketId, ticketLink } from './ticket.js';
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
  // Fora do workspace, a lista de worktrees diz a raiz e serve ao repositório: uma chamada só.
  const trees = workspace ? null : createGit(start).worktreeList();
  const root = workspace ? start : trees[0].path;
  const layout = layoutOf(root);
  const config = loadConfig(root);
  const { params } = config;
  const repos = workspace ? layout.repos.map((name) => openRepo(root, name)) : [openRepo(root, null, trees)];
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
function openRepo(root, name, trees = null) {
  const dir = name === null ? root : path.join(root, name);
  try {
    const git = createGit(dir);
    const tips = git.branchTips();
    return { name, dir, git, branches: [...tips.keys()], tips, worktrees: byBranch(trees ?? git.worktreeList()) };
  } catch {
    return { name, dir, git: null, branches: [], tips: new Map(), worktrees: new Map(), missing: true };
  }
}

// O que se lê de uma branch sem worktree (a pasta da fatia e o estado dela) depende só do
// commit da ponta. Guardado por commit, não fica velho, e a próxima carga do quadro (a página
// recarrega a cada mudança) não roda o git de novo para esse card: um commit novo é outra chave.
const branchReads = new Map();
const BRANCH_READS_LIMIT = 500;

function branchRead(repo, branch) {
  const tip = repo.tips?.get(branch);
  if (!tip) return null;
  const key = `${repo.dir}\0${branch}\0${tip}`;
  let entry = branchReads.get(key);
  if (!entry) {
    if (branchReads.size >= BRANCH_READS_LIMIT) branchReads.delete(branchReads.keys().next().value);
    entry = {};
    branchReads.set(key, entry);
  }
  return entry;
}

// O repositório de um card: fora do workspace, o do projeto; no workspace, o primeiro do campo
// `repo` (com um repositório só na lista, ele é o padrão).
export function repoOf(project, card) {
  return reposOf(project, card)[0] ?? null;
}

// Os repositórios de um card. No workspace, um card pode mexer em mais de um
// (`repo: [app, pipeline]`): a mesma branch em cada um, um worktree e um PR por repositório.
export function reposOf(project, card) {
  if (!project.layout.workspace) return [project.repos[0]];
  if (card.repos.length > 0) return card.repos.map((name) => project.repos.find((repo) => repo.name === name)).filter(Boolean);
  return project.repos.length === 1 ? [project.repos[0]] : [];
}

// Onde estão os arquivos da fatia de um card: no worktree, se houver; senão, na branch.
// Sem branch, `source` é null. `parts` é cada repositório do card com a branch e o worktree
// dele; o principal é o primeiro que já tem a branch.
export function locateSlice(project, card) {
  const parts = reposOf(project, card).map((repo) => {
    const branch = repo.git ? findBranch(card, repo.branches, project.params) : null;
    return { repo, branch, worktree: branch ? repo.worktrees.get(branch) ?? null : null };
  });
  const main = parts.find((part) => part.branch) ?? parts[0] ?? { repo: null, branch: null, worktree: null };
  const { repo, branch, worktree } = main;
  const dir = branch ? sliceDirOnDisk(project.layout, worktree, card.base) : null;
  const cache = branch && !dir ? branchRead(repo, branch) : null;
  const folder = branch && !dir ? (cache ? (cache.folder ??= branchFolder(repo.git, branch, card.base)) : branchFolder(repo.git, branch, card.base)) : null;
  return {
    repo,
    branch,
    worktree,
    parts,
    dir,
    cache,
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
    const { repo, branch, worktree, parts, source, cache, pathOf } = locateSlice(project, card);
    const slice = !source ? null : cache ? (cache.slice ??= readSlice(source)) : readSlice(source);
    const prs = parts.filter((part) => part.branch).map((part) => ({ repo: part.repo.name, pr: prFor(prsByRepo.get(part.repo.dir), part.branch) }));
    const pr = prs.length > 1 ? combinedPr(prs.map((item) => item.pr)) : prs.length === 1 ? prs[0].pr : null;
    return { card, repo, branch, worktree, slice, pr, prs, pathOf };
  });
  const columnOf = ({ card, branch, pr, slice }, doneIds) =>
    computeColumn({
      card,
      branch,
      pr,
      slice,
      autonomy: autonomyOf(card, params, layout).mode,
      openDependencies: card.depende.filter((id) => !doneIds.has(id)),
      releasePr: card.tipo === 'release' && !layout.workspace ? releasePrFor(pullRequests.get(root), card, params) : undefined,
    });
  // Dependência cumprida é a que está em Feito no quadro: `coluna: feito` no card, ou o PR já
  // mergeado, antes de o `harness prune` gravar o feito. Se um card com branch está feito não
  // depende das dependências, então isso sai primeiro; a coluna final de cada um, depois.
  const withBranch = new Map(located.filter((item) => item.branch).map((item) => [item.card.id, columnOf(item, new Set())]));
  const doneIds = new Set(
    located
      .filter(({ card }) => card.coluna === 'feito' || withBranch.get(card.id)?.column === 'feito')
      .map(({ card }) => card.id),
  );

  const entries = located.map((item) => {
    const { card, repo, branch, worktree, slice, pr, prs, pathOf } = item;
    const result = columnOf(item, doneIds);
    return {
      ...card,
      ...ticketLink(card.ticket, params),
      repo: !layout.workspace ? null : card.repos.length > 1 ? card.repos.join(', ') : repo?.name ?? card.repo,
      branch,
      worktree,
      planStatus: slice?.planStatus ?? null,
      pr: prSummary(pr),
      // Card em mais de um repositório: o PR de cada um (o `pr` acima é o estado somado).
      prs: prs.length > 1 ? prs.map((item) => ({ repo: item.repo, ...(item.pr === undefined ? { unchecked: true } : prSummary(item.pr)) })) : undefined,
      ...result,
      file: pathOf(result.file),
    };
  });

  const warnings = entries.filter((entry) => entry.warning).map((entry) => `#${entry.id}: ${entry.warning}`);
  // `undefined` é a primeira consulta ainda a caminho (a página do quadro): não é falta do gh.
  if (useGitHub && project.repos.some((repo) => repo.git && pullRequests.get(repo.dir) === null)) {
    warnings.unshift('gh indisponível: o estado dos PRs não foi conferido');
  }
  warnings.unshift(...config.warnings, ...workspaceWarnings(project), ...autonomyWarnings(cards, params, layout));
  const drift = coreDrift(root);
  if (drift?.length > 0) {
    warnings.push(`${drift.length} arquivo(s) do core estão atrás do Harness: peça "atualiza o Harness" no chat ou rode harness update`);
  }
  warnings.push(...brokenDependencies(entries));
  return { root, layout: project.layout, params, releaseTest: releaseSummary(project), cards: entries, epics: readEpics(root).map((epic) => ({ ...epic, ...ticketLink(epic.ticket, params) })), capacity: capacity(entries, params), warnings };
}

// O teste do release que se acumulou: os itens M e as decisões do piloto dos cards feitos na
// integração que a estável ainda não tem. Só onde o piloto pode valer.
function releaseSummary(project) {
  if (pilotBlocked(project.params, project.layout) || !project.git) return null;
  const test = releaseTest(project, project.git.changedFiles(project.git.publishedRef(project.params.stable), project.params.integration));
  // `tests` é o que chega ao dono: acima do limite, os itens viram um roteiro de até `release_tests`.
  return { items: test.items.length, tests: Math.min(test.items.length, project.params.releaseTests), decisions: test.decisions.length, cards: new Set([...test.items, ...test.decisions].map((item) => item.card)).size };
}

// No workspace: repositório da lista que não existe, e card que não diz o repositório (ou
// diz um fora da lista) quando já precisaria de um.
function workspaceWarnings(project) {
  if (!project.layout.workspace) return [];
  const warnings = project.repos.filter((repo) => repo.missing).map((repo) => `repos: "${repo.name}" não é um repositório git em ${repo.dir}`);
  const names = project.repos.map((repo) => repo.name).join(', ');
  for (const card of project.cards) {
    const unknown = card.repos.filter((name) => !project.repos.some((repo) => repo.name === name));
    if (unknown.length > 0) {
      for (const name of unknown) warnings.push(`#${card.id}: repo "${name}" não está no repos do harness.yml (${names})`);
    } else if (!card.repo && project.repos.length > 1 && ['start', null].includes(card.coluna) && card.tipo !== 'release') {
      warnings.push(`#${card.id}: diga em que repositório o card mexe (repo: ${names})`);
    }
  }
  return warnings;
}

// Os limites do harness.yml: trilha é card com o agente implementando ou corrigindo; o que
// passou na verificação e espera o teste ou o merge do dono sai da trilha e entra na fila
// do dono. Plano aberto é fatia com branch e plano ainda não aprovado.
function capacity(entries, params) {
  const active = entries.filter((entry) => entry.branch && entry.column !== 'feito');
  const implementing = ['em-implementacao', 'implementado'];
  const waitingOwner = (entry) => entry.column === 'dono' && (entry.reason === 'teste' || entry.reason === 'merge');
  // Card pequeno sem plano: vai direto para a implementação, como uma correção.
  const small = (entry) => entry.tipo === 'fatia' && entry.tamanho === 'pequeno' && !entry.planStatus;
  return {
    tracks: {
      used: active.filter((entry) => !waitingOwner(entry) && (entry.tipo === 'correcao' || small(entry) || implementing.includes(entry.planStatus))).length,
      limit: params.tracks,
    },
    ownerQueue: {
      used: active.filter(waitingOwner).length,
      limit: params.ownerQueue,
    },
    openPlans: {
      used: active.filter((entry) => entry.tipo === 'fatia' && !small(entry) && !['aprovado', ...implementing].includes(entry.planStatus)).length,
      limit: params.openPlans,
    },
  };
}

// `repo: app` ou `repo: [app, pipeline]`: a lista dos nomes, sem repetir.
function repoNames(value) {
  const list = Array.isArray(value) ? value : [value];
  return [...new Set(list.filter((name) => typeof name === 'string' && name))];
}

function readCards(root, layout) {
  const dir = path.join(root, layout.cards);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => /^\d+-.+\.md$/.test(name))
    .map((name) => {
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      const { data } = parseFrontMatter(text);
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
        ticket: ticketId(data.ticket),
        repo: repoNames(data.repo)[0] ?? null,
        repos: repoNames(data.repo),
        branch: typeof data.branch === 'string' && data.branch ? data.branch : null,
        autonomia: data.autonomia ?? null,
        // Card pequeno (harness risk): sem plano nem crítica. Vazio: a regra decide ao puxar.
        tamanho: data.tamanho ?? null,
        // Card de release: os itens do teste do release e das decisões do piloto ainda abertos.
        releaseOpen: data.tipo === 'release' ? releaseOpenItems(text) : 0,
        releaseNeedsScript: data.tipo === 'release' && releaseNeedsScript(text),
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
      bytes: (file) => (fs.existsSync(path.join(dir, file)) ? fs.readFileSync(path.join(dir, file)) : null),
    };
  }
  return {
    list: () => git.listFiles(branch, folder),
    read: (name) => git.readFile(branch, `${folder}/${name}`),
    bytes: (file) => git.readBytes(branch, `${folder}/${file}`),
  };
}

// O estado de um card com um PR por repositório, para a coluna: feito só com todos mergeados;
// um fechado sem merge é decisão do dono; um repositório ainda sem PR é trabalho do agente;
// senão, o primeiro aberto (o dono revisa e faz o merge de cada um). Sem o gh em algum, não se sabe.
export function combinedPr(prs) {
  if (prs.some((pr) => pr === undefined)) return undefined;
  if (prs.every((pr) => pr?.state === 'MERGED')) return prs[0];
  const closed = prs.find((pr) => pr?.state === 'CLOSED');
  if (closed) return closed;
  if (prs.some((pr) => pr === null)) return null;
  return prs.find((pr) => pr.state === 'OPEN') ?? prs[0];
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

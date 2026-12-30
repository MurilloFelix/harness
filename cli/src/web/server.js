import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findCard, loadBoard, locateSlice, openProject } from '../board.js';
import { releaseItems } from '../release.js';
import { approvalOf, checklistItems, EditError, openQuestions, OWNER_COLUMNS, pendingAmendmentIds, planChangedSinceApproval } from '../edits.js';
import { critiqueVerdict, planStatus, verificationState } from '../slice.js';
import { readEpics } from '../epics.js';
import { startOrder } from '../format.js';
import { watchProject } from './watch.js';
import { listPullRequestsAsync } from '../github.js';
import { fromBoard } from '../guide.js';
import { fileVersion, performAction } from '../owner-actions.js';
import { layoutOf } from '../layout.js';
import { HARNESS_ROOT, mainCheckout, readRegistry } from '../install.js';

const STATIC_DIR = fileURLToPath(new URL('../../web/', import.meta.url));
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const KEEPALIVE_MS = 25_000;
const PR_CACHE_MS = 30_000;
// Na primeira abertura, o quadro espera a primeira resposta do gh até este limite. Sem os PRs, um
// card já mergeado (com a branch ainda por apagar) aparece com o dono: melhor carregar mais um pouco
// do que mostrar o quadro errado. Passado o limite, o quadro sai sem os PRs, com o aviso nos cards.
export const FIRST_PR_WAIT_MS = 20_000;
const MAX_BODY = 64 * 1024;

// A página do quadro. Lê os arquivos do projeto e o git; grava só as decisões do dono
// (POST /api/action), nos mesmos arquivos que ele editaria à mão. Só responde a quem chama
// por 127.0.0.1 ou localhost (contra DNS rebinding) e só serve arquivos da pasta da fatia.
export function createServer({ projects, useGitHub = true, pullRequestsFor }) {
  const listeners = new Map();
  const boards = new Map();
  // PRs novos (ou um CI que terminou): os quadros em cache saem, e as páginas abertas buscam de novo.
  pullRequestsFor ??= cachedPullRequests(() => {
    boards.clear();
    for (const entry of listeners.values()) for (const client of entry.clients) client.write('event: change\ndata: {}\n\n');
  });
  const server = http.createServer((request, response) => {
    try {
      handle(request, response, { projects, useGitHub, pullRequestsFor, listeners, boards, port: server.address()?.port });
    } catch (error) {
      send(response, 500, { error: error.message });
    }
  });
  server.on('close', () => {
    for (const entry of listeners.values()) entry.watcher.close();
    listeners.clear();
  });
  return server;
}

// O projeto atual primeiro, depois os registrados pelo install/update, sem repetir. Aberto
// de dentro de um worktree, o atual é o checkout principal: é o mesmo projeto.
export function projectList(current) {
  const all = [mainCheckout(current), ...readRegistry().map((dir) => path.resolve(dir))];
  return [...new Set(all)].filter((dir) => fs.existsSync(dir));
}

// Só os registrados, na ordem do registro (o app da área de trabalho: a ordem não depende
// da pasta de onde ele foi aberto, e o link de um card continua valendo). Sem nenhum, o atual.
export function registeredProjects(current) {
  const all = [...new Set(readRegistry().map((dir) => path.resolve(dir)))].filter((dir) => fs.existsSync(dir));
  return all.length > 0 ? all : projectList(current);
}

function handle(request, response, context) {
  if (!allowedHost(request.headers.host, context.port)) return send(response, 403, { error: 'host não permitido' });
  const url = new URL(request.url, 'http://localhost');
  if (request.method === 'POST' && url.pathname === '/api/action') return actionRoute(request, response, context);
  if (request.method !== 'GET') return send(response, 405, { error: 'método não permitido' });
  if (url.pathname === '/api/events') return eventsRoute(url.searchParams, request, response, context);
  if (url.pathname === '/api/evidence') return evidenceRoute(url.searchParams, response, context);
  if (!url.pathname.startsWith('/api/')) return sendStatic(response, url.pathname);

  const routes = {
    '/api/projects': projectsRoute,
    '/api/overview': overviewRoute,
    '/api/board': boardRoute,
    '/api/card': cardRoute,
    '/api/file': fileRoute,
    '/api/epic': epicRoute,
    '/api/vision': visionRoute,
  };
  const route = routes[url.pathname];
  if (!route) return send(response, 404, { error: 'não encontrado' });
  const answer = () => {
    const result = route(url.searchParams, context);
    if (result instanceof HttpError) return send(response, result.status, { error: result.message });
    return send(response, 200, result);
  };
  const waiting = firstPullRequests(url, context);
  if (!waiting) return answer();
  waiting.then(() => {
    try {
      answer();
    } catch (error) {
      send(response, 500, { error: error.message });
    }
  });
}

// O que o quadro desta rota ainda espera da primeira consulta ao gh, ou null se nada. Só as rotas
// que montam o quadro esperam, e só a primeira vez de cada repositório: depois vale o cache.
function firstPullRequests(url, context) {
  const ready = context.pullRequestsFor.ready;
  if (!context.useGitHub || !ready || !['/api/overview', '/api/board', '/api/card'].includes(url.pathname)) return null;
  let roots;
  try {
    roots = url.pathname === '/api/overview' ? context.projects : [projectOf(url.searchParams, context)];
  } catch {
    return null;
  }
  const pending = [];
  for (const root of roots) {
    let repos;
    try {
      repos = openProject(root).repos;
    } catch {
      continue;
    }
    for (const repo of repos) if (repo.git) pending.push(ready(repo.dir));
  }
  const open = pending.filter(Boolean);
  if (open.length === 0) return null;
  return Promise.race([Promise.all(open), new Promise((resolve) => setTimeout(resolve, FIRST_PR_WAIT_MS).unref?.())]);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// A visão do projeto, se houver, e o modelo para criar uma (o do projeto, ou o do Harness).
function visionRoute(params, context) {
  const root = projectOf(params, context);
  const layout = layoutOf(root);
  const file = path.join(root, layout.vision);
  const exists = fs.existsSync(file);
  const text = exists ? fs.readFileSync(file, 'utf8') : null;
  const templateFile = [path.join(root, layout.visionTemplate), path.join(HARNESS_ROOT, 'template', 'core', '.harness', '_vision.md')].find((candidate) =>
    fs.existsSync(candidate),
  );
  const template = templateFile
    ? fs.readFileSync(templateFile, 'utf8').replace('<nome do projeto>', path.basename(root)).replace(/<!--[\s\S]*?-->\n*/, '')
    : '';
  return { exists, path: file, text, version: exists ? fileVersion(text) : null, template };
}

function projectsRoute(_, { projects }) {
  return projects.map((dir, index) => ({ index, path: dir, name: path.basename(dir) }));
}

// Todos os projetos registrados de uma vez: o que espera o dono em cada um e as contagens do
// fluxo. Um projeto que não abre (pasta movida, sem git) vem com o erro, sem derrubar os outros.
function overviewRoute(_, context) {
  return context.projects.map((dir, index) => {
    const base = { index, path: dir, name: path.basename(dir) };
    try {
      const board = boardOf(dir, context);
      const count = (column) => board.cards.filter((card) => card.column === column).length;
      return {
        ...base,
        owner: board.cards
          .filter((card) => card.column === 'dono')
          .map(({ id, titulo, reason, epico }) => ({ id, titulo, reason, epico })),
        counts: { agente: count('agente'), bloqueado: count('bloqueado'), start: count('start'), backlog: count('backlog'), ideias: count('ideias'), feito: count('feito') },
        capacity: board.capacity,
        warnings: board.warnings.length,
      };
    } catch (error) {
      return { ...base, error: error.message };
    }
  });
}

function boardRoute(params, context) {
  const root = projectOf(params, context);
  const loaded = boardOf(root, context);
  const board = { ...loaded, startOrder: startOrder(loaded.cards.filter((card) => card.column === 'start')).map((card) => card.id) };
  return { project: { root, name: path.basename(root) }, board, guide: fromBoard(board), coverage: coverage(board) };
}

function cardRoute(params, context) {
  const project = openProject(projectOf(params, context));
  const card = findCard(project, Number(params.get('id')));
  const slice = locateSlice(project, card);
  const body = fs.readFileSync(path.join(project.root, card.cardFile), 'utf8');
  const files = slice.source ? slice.source.list().filter((name) => name.endsWith('.md')).sort(byRound) : [];
  const versions = { card: fileVersion(body) };
  for (const name of files) versions[name] = fileVersion(slice.source.read(name));
  const plan = slice.source?.read('plan.md') ?? null;
  return {
    card,
    body,
    slice: { branch: slice.branch, worktree: slice.worktree, files },
    versions,
    rounds: rounds(files, slice.source),
    plan: plan === null ? null : { status: planStatus(plan), approval: approvalOf(plan), changed: planChangedSinceApproval(plan) },
    actions: availableActions(project, card, slice, context),
  };
}

// Cada rodada de crítica e de verificação, na ordem, com o veredito ou o resultado.
function rounds(files, source) {
  return files
    .map((file) => {
      const critique = /^critique-(?:(e\d+)-)?r(\d+)\.md$/.exec(file);
      if (critique) {
        return { file, kind: 'critique', amendment: critique[1]?.toUpperCase() ?? null, n: Number(critique[2]), outcome: critiqueVerdict(source.read(file) ?? '') };
      }
      const verification = /^verification-r(\d+)\.md$/.exec(file);
      if (verification) return { file, kind: 'verification', amendment: null, n: Number(verification[1]), outcome: verificationState(source.read(file) ?? '').result };
      return null;
    })
    .filter(Boolean);
}

// O que o dono pode fazer neste card agora, pela coluna calculada. Editar a fatia pede o
// worktree nesta máquina, porque é nele que o dono edita e o tech lead commita.
function availableActions(project, card, slice, context) {
  const board = boardOf(project.root, context);
  const entry = board.cards.find((candidate) => candidate.id === card.id);
  const actions = { move: null, approvePlan: false, amendments: [], checklist: null, questions: [], request: false };
  if (!slice.branch && card.tipo !== 'release') actions.move = OWNER_COLUMNS.filter((column) => column !== card.coluna);
  // Pedir mudança, apontar o que falhou, corrigir uma inferência: vale em qualquer fase da fatia.
  actions.request = Boolean(slice.worktree) && entry.column !== 'feito';
  // O release com o teste aberto: as caixas do teste do release, marcadas pelo quadro.
  if (card.tipo === 'release' && entry.column === 'dono') {
    actions.releaseTest = releaseItems(fs.readFileSync(path.join(project.root, card.cardFile), 'utf8')).map(({ key, part, environment, checked, text, details, failed }) => ({ key, part, environment, checked, text, details, failed }));
  }
  if (!slice.worktree || entry.column !== 'dono') return actions;
  const plan = slice.source.read('plan.md');
  if (entry.reason === 'plano') actions.approvePlan = true;
  if (entry.reason === 'emenda' && plan) actions.amendments = pendingAmendmentIds(plan);
  if (entry.reason === 'decisao') actions.questions = openQuestions(slice.source.read('pendencias.md') ?? '').map(({ index, text, line, last }) => ({ index, text, line, last }));
  if (entry.reason === 'teste' || entry.reason === 'merge') {
    const name = entry.file ? path.basename(entry.file) : null;
    if (name) actions.checklist = { file: name, items: checklistItems(slice.source.read(name) ?? '') };
  }
  return actions;
}

// Grava uma decisão do dono. Só com o cabeçalho `x-harness` e a origem da própria página: um
// site qualquer aberto no navegador não consegue mandar os dois.
function actionRoute(request, response, context) {
  const origin = request.headers.origin;
  if (request.headers['x-harness'] !== '1' || (origin && !allowedOrigin(origin, context.port))) {
    return send(response, 403, { error: 'só a página do quadro pode gravar' });
  }
  let raw = '';
  request.on('data', (chunk) => {
    raw += chunk;
    if (raw.length > MAX_BODY) request.destroy();
  });
  request.on('end', () => {
    try {
      const { p, ...action } = JSON.parse(raw || '{}');
      const root = projectOf(new URLSearchParams({ p: String(p ?? 0) }), context);
      const result = performAction(root, action);
      context.boards.delete(root);
      send(response, 200, result);
    } catch (error) {
      send(response, error instanceof EditError ? 409 : 400, { error: error.message });
    }
  });
}

function fileRoute(params, context) {
  const project = openProject(projectOf(params, context));
  const card = findCard(project, Number(params.get('id')));
  const slice = locateSlice(project, card);
  const name = params.get('name') ?? '';
  if (!slice.source || !slice.source.list().includes(name) || /[\\/]/.test(name)) {
    return new HttpError(404, 'arquivo fora da pasta da fatia');
  }
  return { name, path: slice.pathOf(name), text: slice.source.read(name) };
}

// A evidência de um critério E: o print, o log ou o GIF que o verificador gravou em
// `evidence/` na pasta da fatia. Só esses tipos, e nada fora dessa pasta.
const EVIDENCE_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.log': 'text/plain; charset=utf-8',
};

export function evidencePath(value) {
  const file = String(value ?? '');
  if (!/^evidence\/([\w.-]+\/)*[\w.-]+$/.test(file)) return null;
  if (file.split('/').some((part) => part === '..' || part === '.')) return null;
  return EVIDENCE_TYPES[path.extname(file).toLowerCase()] ? file : null;
}

function evidenceRoute(params, response, context) {
  const file = evidencePath(params.get('path'));
  if (!file) return send(response, 404, { error: 'evidência fora da pasta evidence/ da fatia' });
  const project = openProject(projectOf(params, context));
  const card = findCard(project, Number(params.get('id')));
  const bytes = locateSlice(project, card).source?.bytes(file) ?? null;
  if (!bytes) return send(response, 404, { error: 'evidência não encontrada' });
  response.writeHead(200, {
    'content-type': EVIDENCE_TYPES[path.extname(file).toLowerCase()],
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  response.end(bytes);
}

function epicRoute(params, context) {
  const epic = readEpics(projectOf(params, context)).find((candidate) => candidate.slug === params.get('slug'));
  if (!epic) return new HttpError(404, 'épico não encontrado');
  return { slug: epic.slug, status: epic.status, path: epic.file, relativePath: epic.relativePath, text: epic.text };
}

// Para cada épico, que card cobre cada requisito.
function coverage(board) {
  return Object.fromEntries(
    board.epics.map((epic) => [
      epic.slug,
      Object.fromEntries(
        epic.requirements.map((id) => [
          id,
          board.cards.filter((card) => card.epico === epic.slug && card.cobre.includes(id) && card.coluna !== 'descartado').map((card) => card.id),
        ]),
      ),
    ]),
  );
}

// O quadro calculado vale por um instante: abrir um card pede o quadro de novo (para saber de
// quem é a vez), e montar tudo duas vezes seguidas deixava a abertura lenta. Gravar uma decisão
// ou um arquivo mudar no disco joga o quadro guardado fora. Por isso ele só é guardado enquanto
// há um vigia de arquivos no projeto (uma página aberta): sem vigia, nada avisaria a mudança.
const BOARD_CACHE_MS = 2000;

function boardOf(root, context) {
  const cached = context.boards.get(root);
  const watched = context.listeners.has(root);
  if (watched && cached && Date.now() - cached.at < BOARD_CACHE_MS) return cached.value;
  const value = loadBoard(root, { useGitHub: context.useGitHub, pullRequestsFor: context.pullRequestsFor });
  context.boards.set(root, { at: Date.now(), value });
  return value;
}

function projectOf(params, { projects }) {
  const index = Number(params.get('p') ?? 0);
  const root = projects[index];
  if (!root) throw new Error(`projeto ${index} não existe`);
  return root;
}

// A ordem em que o dono lê a fatia: plano, pendências, críticas, verificações, o resto.
const FILE_GROUPS = [/^plan\.md$/, /^pendencias\.md$/, /^spike\.md$/, /^critique-r\d+\.md$/, /^critique-e\d+-r\d+\.md$/, /^verification-r\d+\.md$/];

export function byRound(a, b) {
  const group = (name) => {
    const index = FILE_GROUPS.findIndex((pattern) => pattern.test(name));
    return index < 0 ? FILE_GROUPS.length : index;
  };
  const numbers = (name) => (name.match(/\d+/g) ?? []).map(Number);
  const byNumbers = () => {
    const [x, y] = [numbers(a), numbers(b)];
    const index = x.findIndex((value, i) => value !== y[i]);
    return index < 0 ? 0 : x[index] - (y[index] ?? 0);
  };
  return group(a) - group(b) || byNumbers() || a.localeCompare(b);
}

function allowedOrigin(origin, port) {
  return [`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin);
}

function allowedHost(host, port) {
  return [`127.0.0.1:${port}`, `localhost:${port}`].includes(host ?? '');
}

// Os arquivos da página, só de dentro de `web/` e só dos tipos conhecidos.
function sendStatic(response, pathname) {
  const file = path.resolve(STATIC_DIR, `.${pathname === '/' ? '/index.html' : pathname}`);
  const type = TYPES[path.extname(file)];
  if (!file.startsWith(path.resolve(STATIC_DIR) + path.sep) || !type || !fs.existsSync(file)) {
    return send(response, 404, { error: 'não encontrado' });
  }
  response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
  response.end(fs.readFileSync(file));
}

// Eventos ao vivo (SSE): a página fica sabendo na hora que um arquivo do projeto mudou e só
// então busca o quadro de novo. Um vigia por projeto, enquanto houver página escutando.
function eventsRoute(params, request, response, context) {
  const root = projectOf(params, context);
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
  response.write(': ok\n\n');
  const listeners = context.listeners;
  let entry = listeners.get(root);
  if (!entry) {
    entry = { clients: new Set(), watcher: null };
    entry.watcher = watchProject(root, () => {
      context.boards.delete(root);
      for (const client of entry.clients) client.write('event: change\ndata: {}\n\n');
    });
    listeners.set(root, entry);
  }
  entry.clients.add(response);
  const keepalive = setInterval(() => response.write(': ping\n\n'), KEEPALIVE_MS);
  request.on('close', () => {
    clearInterval(keepalive);
    entry.clients.delete(response);
    if (entry.clients.size === 0) {
      entry.watcher.close();
      listeners.delete(root);
    }
  });
}

function send(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(body));
}

// Os PRs de cada repositório, sem fazer a página esperar o `gh` (segundos, às vezes dezenas):
// devolve o que já tem e, vencido o prazo, busca de novo em segundo plano. Até a primeira resposta,
// `undefined` (o quadro sai sem os PRs). Quando a resposta muda algo, `onChange` avisa.
// `ready(dir)` dá a promessa da primeira resposta (disparando a busca), ou null se ela já chegou.
export function cachedPullRequests(onChange, list = listPullRequestsAsync) {
  const cache = new Map();
  const entryOf = (dir) => {
    let entry = cache.get(dir);
    if (!entry) cache.set(dir, (entry = { at: 0, value: undefined, pending: null }));
    if (!entry.pending && Date.now() - entry.at >= PR_CACHE_MS) {
      entry.pending = list(dir).then((value) => {
        const changed = JSON.stringify(value) !== JSON.stringify(entry.value);
        Object.assign(entry, { at: Date.now(), value, pending: null });
        if (changed) onChange(dir);
      });
    }
    return entry;
  };
  const prs = (dir) => entryOf(dir).value;
  prs.ready = (dir) => {
    const entry = entryOf(dir);
    return entry.at > 0 ? null : entry.pending;
  };
  return prs;
}

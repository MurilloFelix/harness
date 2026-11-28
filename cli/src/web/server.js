import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findCard, loadBoard, locateSlice, openProject } from '../board.js';
import { readEpics } from '../epics.js';
import { startOrder } from '../format.js';
import { listPullRequests } from '../github.js';
import { fromBoard } from '../guide.js';
import { readRegistry } from '../install.js';

const STATIC_DIR = fileURLToPath(new URL('../../web/', import.meta.url));
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/markdown.js': ['markdown.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
};
const PR_CACHE_MS = 30_000;

// A página do quadro: só lê os arquivos do projeto e o git, nunca grava (nesta versão).
// Só aceita GET, só responde a quem chama por 127.0.0.1 ou localhost (contra DNS rebinding)
// e só serve arquivos da pasta de uma fatia que estão na lista dela.
export function createServer({ projects, useGitHub = true, pullRequestsFor = cachedPullRequests() }) {
  const server = http.createServer((request, response) => {
    try {
      handle(request, response, { projects, useGitHub, pullRequestsFor, port: server.address()?.port });
    } catch (error) {
      send(response, 500, { error: error.message });
    }
  });
  return server;
}

// O projeto atual primeiro, depois os registrados pelo install/update, sem repetir.
export function projectList(current) {
  const all = [path.resolve(current), ...readRegistry().map((dir) => path.resolve(dir))];
  return [...new Set(all)].filter((dir) => fs.existsSync(dir));
}

function handle(request, response, context) {
  if (!allowedHost(request.headers.host, context.port)) return send(response, 403, { error: 'host não permitido' });
  if (request.method !== 'GET') return send(response, 405, { error: 'a página só lê' });
  const url = new URL(request.url, 'http://localhost');
  if (STATIC[url.pathname]) return sendStatic(response, ...STATIC[url.pathname]);

  const routes = { '/api/projects': projectsRoute, '/api/board': boardRoute, '/api/card': cardRoute, '/api/file': fileRoute, '/api/epic': epicRoute };
  const route = routes[url.pathname];
  if (!route) return send(response, 404, { error: 'não encontrado' });
  const result = route(url.searchParams, context);
  if (result instanceof HttpError) return send(response, result.status, { error: result.message });
  return send(response, 200, result);
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function projectsRoute(_, { projects }) {
  return projects.map((dir, index) => ({ index, path: dir, name: path.basename(dir) }));
}

function boardRoute(params, context) {
  const root = projectOf(params, context);
  const loaded = loadBoard(root, { useGitHub: context.useGitHub, pullRequestsFor: context.pullRequestsFor });
  const board = { ...loaded, startOrder: startOrder(loaded.cards.filter((card) => card.column === 'start')).map((card) => card.id) };
  return { project: { root, name: path.basename(root) }, board, guide: fromBoard(board), coverage: coverage(board) };
}

function cardRoute(params, context) {
  const project = openProject(projectOf(params, context));
  const card = findCard(project, Number(params.get('id')));
  const slice = locateSlice(project, card);
  const body = fs.readFileSync(path.join(project.root, card.cardFile), 'utf8');
  const files = slice.source ? slice.source.list().filter((name) => name.endsWith('.md')).sort(byRound) : [];
  return {
    card,
    body,
    slice: { branch: slice.branch, worktree: slice.worktree, files },
  };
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

function epicRoute(params, context) {
  const epic = readEpics(projectOf(params, context)).find((candidate) => candidate.slug === params.get('slug'));
  if (!epic) return new HttpError(404, 'épico não encontrado');
  return { slug: epic.slug, status: epic.status, path: epic.file, text: epic.text };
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

function allowedHost(host, port) {
  return [`127.0.0.1:${port}`, `localhost:${port}`].includes(host ?? '');
}

function sendStatic(response, file, type) {
  response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
  response.end(fs.readFileSync(path.join(STATIC_DIR, file)));
}

function send(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(body));
}

function cachedPullRequests() {
  const cache = new Map();
  return (root) => {
    const hit = cache.get(root);
    if (hit && Date.now() - hit.at < PR_CACHE_MS) return hit.value;
    const value = listPullRequests(root);
    cache.set(root, { at: Date.now(), value });
    return value;
  };
}

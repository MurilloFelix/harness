import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { byRound, createServer } from '../src/web/server.js';
import { inline, renderMarkdown, splitFrontMatter } from '../web/markdown.js';

// --- markdown ---

test('markdown: escapa o HTML do arquivo', () => {
  assert.equal(renderMarkdown('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(inline('[x](javascript:alert)'), '<span class="ref" title="javascript:alert">x</span>');
  assert.doesNotMatch(inline('[x](javascript:alert(1))'), /<a /);
});

test('markdown: títulos, código, tabela com barra escapada e citação', () => {
  const html = renderMarkdown('# T\n\n```sh\nls <x>\n```\n\n| a | b |\n|---|---|\n| `x\\|y` | **c** |\n\n> nota');
  assert.match(html, /<h2>T<\/h2>/);
  assert.match(html, /<pre><code>ls &lt;x&gt;<\/code><\/pre>/);
  assert.match(html, /<td><code>x\|y<\/code><\/td><td><strong>c<\/strong><\/td>/);
  assert.match(html, /<blockquote><p>nota<\/p><\/blockquote>/);
});

test('markdown: listas aninhadas, caixas e continuação do item', () => {
  const html = renderMarkdown('- [x] **M1:** feito\n  1. passo\n\n  Esperado: ok\n- [ ] **M2:** falta');
  assert.match(html, /<li class="has-task"><label class="task"><input type="checkbox" disabled checked> <span><strong>M1:<\/strong> feito<\/span><\/label><ol><li>passo<\/li><\/ol><p>Esperado: ok<\/p><\/li>/);
  assert.match(html, /<input type="checkbox" disabled> <span><strong>M2:<\/strong> falta/);
});

test('markdown: bloco de código dentro de um item da lista', () => {
  const html = renderMarkdown('1. Rode e deixe aberto:\n\n   ```\n   npm run dev <x>\n   ```\n\n   Pronto quando abrir.\n2. Depois.');
  assert.equal(html, '<ol><li>Rode e deixe aberto:<pre><code>npm run dev &lt;x&gt;</code></pre><p>Pronto quando abrir.</p></li><li>Depois.</li></ol>');
});

test('markdown: links externos abrem em outra aba; inline com itálico e código', () => {
  assert.equal(inline('[gh](https://github.com)'), '<a href="https://github.com" target="_blank" rel="noopener noreferrer">gh</a>');
  assert.equal(inline('*a* e `*b*`'), '<em>a</em> e <code>*b*</code>');
});

test('front matter separado do corpo, sem os comentários', () => {
  const { fields, body } = splitFrontMatter('---\nid: 3\ncoluna: start  # ideias | start\n---\n# corpo');
  assert.deepEqual(fields, [
    ['id', '3'],
    ['coluna', 'start'],
  ]);
  assert.equal(body, '# corpo');
});

test('ordem dos arquivos da fatia: plano, pendências, críticas em ordem numérica, verificações', () => {
  const files = ['verification-r2.md', 'critique-r10.md', 'critique-e1-r1.md', 'pendencias.md', 'critique-r2.md', 'plan.md', 'verification-r1.md'];
  assert.deepEqual(files.sort(byRound), ['plan.md', 'pendencias.md', 'critique-r2.md', 'critique-r10.md', 'critique-e1-r1.md', 'verification-r1.md', 'verification-r2.md']);
});

// --- servidor ---

let repo;
let server;
let port;

const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);

function write(file, text) {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
}

function get(pathname, { method = 'GET', host = `127.0.0.1:${port}` } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path: pathname, method, headers: { host } }, (response) => {
      let data = '';
      response.on('data', (chunk) => (data += chunk));
      response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'], data }));
    });
    request.on('error', reject);
    request.end();
  });
}

const json = async (pathname) => {
  const response = await get(pathname);
  return { status: response.status, body: JSON.parse(response.data) };
};

before(async () => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-web-'));
  git('init', '-q', '-b', 'dev');
  write('docs/board/cards/1-som.md', '---\nid: 1\ntitulo: Som\ncoluna: start\nepico: audio\ncobre: [R1]\n---\n# 1: Som\n');
  write('docs/board/epics/audio.md', '---\nslug: audio\ntitulo: Áudio\nstatus: quebrado\n---\n## Requisitos\n\n- **R1:** toca.\n- **R2:** volume.\n');
  git('add', '.');
  git('commit', '-q', '-m', 'quadro');
  git('worktree', 'add', '-q', '-b', 'slice/1-som', path.join(repo, '.worktrees', '1-som'));
  const slice = path.join(repo, '.worktrees', '1-som', 'docs/plans/1-som');
  fs.mkdirSync(slice, { recursive: true });
  fs.writeFileSync(path.join(slice, 'plan.md'), '- **Status:** Em crítica (revisão 1)\n');
  fs.writeFileSync(path.join(slice, 'critique-r1.md'), '- **Veredito:** APROVADO\n');
  server = createServer({ projects: [repo], useGitHub: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(() => {
  server.close();
  fs.rmSync(repo, { recursive: true, force: true });
});

test('servidor: a página e os arquivos estáticos', async () => {
  const page = await get('/');
  assert.equal(page.status, 200);
  assert.match(page.type, /text\/html/);
  assert.match(page.data, /<script type="module" src="\/app.js">/);
  assert.equal((await get('/app.js')).status, 200);
  assert.equal((await get('/nada')).status, 404);
});

test('servidor: o quadro, com o guia, a ordem do Start e a cobertura dos épicos', async () => {
  const { body } = await json('/api/board?p=0');
  const card = body.board.cards.find((entry) => entry.id === 1);
  assert.deepEqual([card.column, card.reason], ['dono', 'plano']);
  assert.match(body.guide.now[0], /aprovo o plano do #1/);
  assert.deepEqual(body.coverage, { audio: { R1: [1], R2: [] } });
  assert.deepEqual(body.board.startOrder, []);
});

test('servidor: card com os arquivos da fatia, e o arquivo pelo nome', async () => {
  const { body } = await json('/api/card?p=0&id=1');
  assert.match(body.body, /# 1: Som/);
  assert.deepEqual(body.slice.files, ['plan.md', 'critique-r1.md']);
  const file = await json('/api/file?p=0&id=1&name=critique-r1.md');
  assert.equal(file.body.text, '- **Veredito:** APROVADO\n');
});

test('servidor: arquivo fora da lista da fatia, épico e projeto que não existem', async () => {
  assert.equal((await get('/api/file?p=0&id=1&name=..%2F..%2F..%2FAGENTS.md')).status, 404);
  assert.equal((await get('/api/file?p=0&id=1&name=segredo.md')).status, 404);
  assert.equal((await get('/api/epic?p=0&slug=nada')).status, 404);
  assert.equal((await get('/api/board?p=9')).status, 500);
  assert.equal((await json('/api/epic?p=0&slug=audio')).body.status, 'quebrado');
});

test('servidor: só GET, e só por 127.0.0.1 ou localhost', async () => {
  assert.equal((await get('/api/board?p=0', { method: 'POST' })).status, 405);
  assert.equal((await get('/api/board?p=0', { host: 'malicioso.exemplo:80' })).status, 403);
  assert.equal((await get('/', { host: `localhost:${port}` })).status, 200);
});

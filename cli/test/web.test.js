import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { byRound, cachedPullRequests, createServer, registeredProjects } from '../src/web/server.js';
import { fileURLToPath } from 'node:url';
import { highlight } from '../web/highlight.js';
import { inline, renderMarkdown, splitFrontMatter } from '../web/markdown.js';
import { makeTemp } from './temp.js';
import { createGit } from '../src/git.js';
import { evidenceLinks } from '../web/views/card.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));

// --- markdown ---

test('markdown: escapa o HTML do arquivo', () => {
  assert.equal(renderMarkdown('<script>alert(1)</script>'), '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.equal(inline('[x](javascript:alert)'), '<span class="ref" title="javascript:alert">x</span>');
  assert.doesNotMatch(inline('[x](javascript:alert(1))'), /<a /);
});

test('markdown: títulos, código, tabela com barra escapada e citação', () => {
  const html = renderMarkdown('# T\n\n```sh\nls <x>\n```\n\n| a | b |\n|---|---|\n| `x\\|y` | **c** |\n\n> nota');
  assert.match(html, /<h2>T<\/h2>/);
  assert.match(html, /class="copy-code"[^>]*>Copiar<\/button><pre><code><span class="tok-k">ls<\/span> &lt;x&gt;<\/code><\/pre><\/div>/);
  assert.match(html, /<td><code>x\|y<\/code><\/td><td><strong>c<\/strong><\/td>/);
  assert.match(html, /<blockquote><p>nota<\/p><\/blockquote>/);
});

test('realce: comandos de terminal por padrão, com variável, flag, string e comentário', () => {
  assert.equal(
    highlight('pwsh apps/x/update.ps1 -Ref (git rev-parse HEAD)'),
    '<span class="tok-k">pwsh</span> apps/x/update.ps1 <span class="tok-f">-Ref</span> (<span class="tok-k">git</span> rev-parse HEAD)',
  );
  assert.equal(
    highlight('$t = "a <b>" # nota\nnpm run build --prefix ui'),
    '<span class="tok-v">$t</span> = <span class="tok-s">&quot;a &lt;b&gt;&quot;</span> <span class="tok-c"># nota</span>\n<span class="tok-k">npm</span> run build <span class="tok-f">--prefix</span> ui',
  );
  assert.equal(highlight('open http://x/#edit=12'), '<span class="tok-k">open</span> http://x/#edit=12');
});

test('realce: código, configuração e texto puro', () => {
  assert.equal(
    highlight('pub id: Option<String>, // x', 'rust'),
    '<span class="tok-k">pub</span> id: <span class="tok-t">Option</span>&lt;<span class="tok-t">String</span>&gt;, <span class="tok-c">// x</span>',
  );
  assert.equal(highlight("fn f<'a>(c: char) { 'x' }", 'rust'), '<span class="tok-k">fn</span> f&lt;\'a&gt;(c: char) { <span class="tok-s">\'x\'</span> }');
  assert.equal(
    highlight('[[hotkeys]]\nkeys = "Ctrl+Alt+Space" # x', 'toml'),
    '<span class="tok-m">[[hotkeys]]</span>\n<span class="tok-v">keys</span> = <span class="tok-s">&quot;Ctrl+Alt+Space&quot;</span> <span class="tok-c"># x</span>',
  );
  assert.equal(highlight('a <b>', 'text'), 'a &lt;b&gt;');
});

test('markdown: listas aninhadas, caixas e continuação do item', () => {
  const html = renderMarkdown('- [x] **M1:** feito\n  1. passo\n\n  Esperado: ok\n- [ ] **M2:** falta');
  assert.match(html, /<li class="has-task"><label class="task"><input type="checkbox" disabled checked> <span><strong>M1:<\/strong> feito<\/span><\/label><ol><li>passo<\/li><\/ol><p>Esperado: ok<\/p><\/li>/);
  assert.match(html, /<input type="checkbox" disabled> <span><strong>M2:<\/strong> falta/);
});

test('markdown: bloco de código dentro de um item da lista', () => {
  const html = renderMarkdown('1. Rode e deixe aberto:\n\n   ```\n   npm run dev <x>\n   ```\n\n   Pronto quando abrir.\n2. Depois.');
  assert.equal(html, '<ol><li>Rode e deixe aberto:<div class="code-block"><button type="button" class="copy-code" title="Copiar o conteúdo">Copiar</button><pre><code><span class="tok-k">npm</span> run dev &lt;x&gt;</code></pre></div><p>Pronto quando abrir.</p></li><li>Depois.</li></ol>');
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

function get(pathname, { method = 'GET', host = `127.0.0.1:${port}`, headers = {}, body = null } = {}) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path: pathname, method, headers: { host, ...headers } }, (response) => {
      let data = '';
      response.on('data', (chunk) => (data += chunk));
      response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'], data }));
    });
    request.on('error', reject);
    request.end(body ?? undefined);
  });
}

const json = async (pathname) => {
  const response = await get(pathname);
  return { status: response.status, body: JSON.parse(response.data) };
};

before(async () => {
  repo = makeTemp('harness-web-');
  git('init', '-q', '-b', 'dev');
  write('docs/board/cards/2-video.md', '---\nid: 2\ntitulo: Vídeo\ncoluna: ideias  # ideias | backlog | start\n---\n# 2: Vídeo\n');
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

// --- decisões do dono (POST /api/action) ---

const post = (action, headers = { 'x-harness': '1', origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' }) =>
  get('/api/action', { method: 'POST', headers, body: JSON.stringify({ p: 0, ...action }) }).then((response) => ({
    status: response.status,
    body: JSON.parse(response.data),
  }));

test('ação: sem o cabeçalho da página ou de outra origem, recusa sem gravar', async () => {
  assert.equal((await post({ type: 'move', id: 2, column: 'start' }, { 'content-type': 'application/json' })).status, 403);
  assert.equal((await post({ type: 'move', id: 2, column: 'start' }, { 'x-harness': '1', origin: 'http://malicioso.exemplo' })).status, 403);
  assert.match(fs.readFileSync(path.join(repo, 'docs/board/cards/2-video.md'), 'utf8'), /coluna: ideias/);
});

test('ação: o card diz o que o dono pode fazer e a versão de cada arquivo', async () => {
  const { body } = await json('/api/card?p=0&id=1');
  assert.equal(body.actions.approvePlan, true);
  assert.equal(body.actions.move, null, 'card com branch não muda de coluna à mão');
  assert.match(body.versions['plan.md'], /^[0-9a-f]{12}$/);
  assert.deepEqual((await json('/api/card?p=0&id=2')).body.actions.move, ['backlog', 'start', 'descartado']);
});

test('ação: aprovar com a versão velha do arquivo recusa; com a certa, aprova e o card anda', async () => {
  assert.equal((await post({ type: 'approve-plan', id: 1, expect: '000000000000' })).status, 409);
  const { body } = await json('/api/card?p=0&id=1');
  const approved = await post({ type: 'approve-plan', id: 1, expect: body.versions['plan.md'] });
  assert.equal(approved.status, 200);
  assert.match(approved.body.message, /aprovado/);
  const plan = fs.readFileSync(path.join(repo, '.worktrees/1-som/docs/plans/1-som/plan.md'), 'utf8');
  assert.match(plan, /^- \*\*Status:\*\* Aprovado \(\d{4}-\d{2}-\d{2}\)\n- \*\*Aprovação:\*\* .*hash [0-9a-f]{12}$/m);
  const card = (await json('/api/board?p=0')).body.board.cards.find((entry) => entry.id === 1);
  assert.deepEqual([card.column, card.detail], ['agente', 'esperando trilha']);
  assert.equal((await post({ type: 'approve-plan', id: 1 })).status, 409, 'aprovar de novo é recusado');
});

test('ação: plano mudado depois da aprovação vira aviso no quadro', async () => {
  const file = path.join(repo, '.worktrees/1-som/docs/plans/1-som/plan.md');
  fs.appendFileSync(file, '\n## Passos\n\n1. passo novo\n');
  const card = (await json('/api/board?p=0')).body.board.cards.find((entry) => entry.id === 1);
  assert.match(card.warning, /mudou depois da aprovação/);
});

test('ação: mover o card sem branch, pela página e pela CLI', async () => {
  assert.equal((await post({ type: 'move', id: 2, column: 'start' })).status, 200);
  assert.match(fs.readFileSync(path.join(repo, 'docs/board/cards/2-video.md'), 'utf8'), /coluna: start {2}# ideias/);
  const cli = execFileSync('node', [BIN, 'move', '2', 'backlog', '--repo', repo], { encoding: 'utf8' });
  assert.match(cli, /#2 movido para backlog/);
  assert.throws(() => execFileSync('node', [BIN, 'move', '1', 'start', '--repo', repo], { stdio: 'pipe' }), (error) => error.status === 1 && /já tem branch/.test(error.stderr));
  assert.throws(() => execFileSync('node', [BIN, 'approve', '2', '--repo', repo], { stdio: 'pipe' }), (error) => /não tem branch de fatia/.test(error.stderr));
});

test('card: as rodadas com o resultado, o plano e o pedido ao agente', async () => {
  const { body } = await json('/api/card?p=0&id=1');
  assert.deepEqual(
    body.rounds.map(({ file, kind, n }) => [file, kind, n]),
    [['critique-r1.md', 'critique', 1]],
  );
  assert.equal(body.plan.approval?.hash.length, 12);
  assert.equal(body.actions.request, true);
  const sent = await post({ type: 'request', id: 1, text: 'trocar o ícone' });
  assert.equal(sent.status, 200);
  const pendencias = fs.readFileSync(path.join(repo, '.worktrees/1-som/docs/plans/1-som/pendencias.md'), 'utf8');
  assert.match(pendencias, /## Para o agente\n\n- \[ \] trocar o ícone \(dito na página do quadro, \d{4}-\d{2}-\d{2}\)\n$/);
  const card = (await json('/api/board?p=0')).body.board.cards.find((entry) => entry.id === 1);
  assert.equal(card.detail, 'atendendo pedido do dono');
  assert.equal((await post({ type: 'request', id: 2, text: 'x' })).status, 409, 'card sem branch não tem fatia');
});

test('ação: anotar uma ideia cria o card em Ideias, com o próximo id', async () => {
  const sent = await post({ type: 'new-idea', title: 'Atalho #  pra mutar: rápido', text: 'Mutar tudo com uma tecla.', epic: 'audio' });
  assert.equal(sent.status, 200);
  assert.equal(sent.body.id, 3);
  const text = fs.readFileSync(path.join(repo, 'docs/board/cards/3-atalho-pra-mutar-rapido.md'), 'utf8');
  assert.match(text, /^---\nid: 3\ntitulo: Atalho nº pra mutar: rápido\nepico: audio\ncoluna: ideias\n/);
  assert.match(text, /## O que entrega\n\nMutar tudo com uma tecla\.\n/);
  const card = (await json('/api/board?p=0')).body.board.cards.find((entry) => entry.id === 3);
  assert.deepEqual([card.titulo, card.epico, card.column], ['Atalho nº pra mutar: rápido', 'audio', 'ideias']);
  assert.equal((await post({ type: 'new-idea', title: '  ' })).status, 409);
  assert.equal((await post({ type: 'new-idea', title: 'x', epic: 'nao-existe' })).status, 409);
});

test('servidor: todos os projetos, com o que espera o dono, e o projeto que não abre', async () => {
  const other = createServer({ projects: [repo, path.join(repo, 'nao-existe')], useGitHub: false });
  await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve));
  try {
    const { port: otherPort } = other.address();
    const body = await new Promise((resolve, reject) => {
      http
        .get({ host: '127.0.0.1', port: otherPort, path: '/api/overview', headers: { host: `127.0.0.1:${otherPort}` } }, (response) => {
          let data = '';
          response.on('data', (chunk) => (data += chunk));
          response.on('end', () => resolve(JSON.parse(data)));
        })
        .on('error', reject);
    });
    assert.equal(body.length, 2);
    assert.equal(body[0].name, path.basename(repo));
    assert.ok(Array.isArray(body[0].owner));
    assert.deepEqual(Object.keys(body[0].counts), ['agente', 'bloqueado', 'start', 'backlog', 'ideias', 'feito']);
    assert.ok(body[0].capacity.tracks);
    assert.equal(body[1].owner, undefined);
    assert.match(body[1].error, /\S/);
  } finally {
    other.close();
  }
});

test('PRs na página do quadro: responde sem esperar o gh, busca em segundo plano e avisa quando mudam', async () => {
  const calls = [];
  const answers = [[{ number: 1 }], [{ number: 1 }], [{ number: 1 }, { number: 2 }]];
  let release;
  const list = (dir) => {
    calls.push(dir);
    const answer = answers.shift();
    return new Promise((resolve) => (release = () => resolve(answer)));
  };
  const changed = [];
  const now = Date.now;
  let clock = 1_000_000;
  Date.now = () => clock;
  try {
    const prs = cachedPullRequests((dir) => changed.push(dir), list);
    assert.equal(prs('a'), undefined, 'a primeira chamada não espera');
    assert.equal(prs('a'), undefined, 'nem dispara outra busca');
    assert.equal(calls.length, 1);
    release();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(prs('a'), [{ number: 1 }]);
    assert.deepEqual(changed, ['a']);

    clock += 60_000;
    assert.deepEqual(prs('a'), [{ number: 1 }], 'vencido, devolve o antigo e busca de novo');
    release();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(changed, ['a'], 'a mesma resposta não avisa');

    clock += 60_000;
    prs('a');
    release();
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(prs('a'), [{ number: 1 }, { number: 2 }]);
    assert.deepEqual(changed, ['a', 'a']);
  } finally {
    Date.now = now;
  }
});

test('cache dos PRs: ready dá a primeira resposta e some depois dela', async () => {
  let release;
  const prs = cachedPullRequests(() => {}, () => new Promise((resolve) => (release = () => resolve([]))));
  const first = prs.ready('a');
  assert.ok(first instanceof Promise, 'antes da primeira resposta, uma promessa');
  release();
  await first;
  assert.equal(prs.ready('a'), null, 'depois dela, nada a esperar');
  assert.deepEqual(prs('a'), []);
});

test('servidor: a primeira abertura espera os PRs antes de montar o quadro', async () => {
  let release;
  const answer = new Promise((resolve) => (release = resolve));
  let known = false;
  const pullRequestsFor = () => (known ? [] : undefined);
  pullRequestsFor.ready = () => (known ? null : answer);
  const other = createServer({ projects: [repo], useGitHub: true, pullRequestsFor });
  await new Promise((resolve) => other.listen(0, '127.0.0.1', resolve));
  try {
    const { port: otherPort } = other.address();
    let done = false;
    const response = new Promise((resolve, reject) => {
      http
        .get({ host: '127.0.0.1', port: otherPort, path: '/api/board?p=0', headers: { host: `127.0.0.1:${otherPort}` } }, (res) => {
          let data = '';
          res.on('data', (chunk) => (data += chunk));
          res.on('end', () => ((done = true), resolve(JSON.parse(data))));
        })
        .on('error', reject);
    });
    await new Promise((resolve) => setTimeout(resolve, 150));
    assert.equal(done, false, 'sem os PRs, o quadro não sai');
    known = true;
    release();
    const body = await response;
    assert.ok(body.board.cards.every((card) => !card.warning?.includes('PR não conferido')), 'o quadro sai já com os PRs');
  } finally {
    other.close();
  }
});

const bytes = (pathname) =>
  new Promise((resolve, reject) => {
    http
      .get({ host: '127.0.0.1', port, path: pathname, headers: { host: `127.0.0.1:${port}` } }, (response) => {
        const chunks = [];
        response.on('data', (chunk) => chunks.push(chunk));
        response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'], body: Buffer.concat(chunks) }));
      })
      .on('error', reject);
  });

test('evidência: o quadro serve o print da pasta evidence/ da fatia, e nada fora dela', async () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff]);
  const slice = path.join(repo, '.worktrees', '1-som', 'docs/plans/1-som');
  fs.mkdirSync(path.join(slice, 'evidence', 'r1'), { recursive: true });
  fs.writeFileSync(path.join(slice, 'evidence', 'r1', 'E1.png'), png);
  fs.writeFileSync(path.join(slice, 'evidence', 'r1', 'E2.log'), 'abriu\n');
  fs.writeFileSync(path.join(slice, 'evidence', 'r1', 'E3.html'), '<script>');
  fs.writeFileSync(path.join(slice, 'fora.png'), png);

  const image = await bytes(`/api/evidence?p=0&id=1&path=${encodeURIComponent('evidence/r1/E1.png')}`);
  assert.equal(image.status, 200);
  assert.equal(image.type, 'image/png');
  assert.deepEqual(image.body, png);
  assert.equal((await bytes('/api/evidence?p=0&id=1&path=evidence/r1/E2.log')).type, 'text/plain; charset=utf-8');

  for (const outside of ['evidence/../fora.png', 'evidence/r1/../../fora.png', 'evidence/r1/E3.html', 'evidence/../plan.md', 'evidence/r1/../../plan.md', 'plan.md', '../../AGENTS.md', 'evidence/r1/nada.png']) {
    assert.equal((await bytes(`/api/evidence?p=0&id=1&path=${encodeURIComponent(outside)}`)).status, 404, outside);
  }
});

test('evidência: lida também da branch, sem worktree', () => {
  const tree = path.join(repo, '.worktrees', '1-som');
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x10]);
  fs.mkdirSync(path.join(tree, 'docs/plans/1-som/evidence/r2'), { recursive: true });
  fs.writeFileSync(path.join(tree, 'docs/plans/1-som/evidence/r2/E1.png'), png);
  execFileSync('git', ['-C', tree, '-c', 'user.name=t', '-c', 'user.email=t@t', 'add', 'docs/plans/1-som/evidence/r2/E1.png']);
  execFileSync('git', ['-C', tree, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'evidência']);
  const git = createGit(repo);
  assert.deepEqual(git.readBytes('slice/1-som', 'docs/plans/1-som/evidence/r2/E1.png'), png);
  assert.equal(git.readBytes('slice/1-som', 'docs/plans/1-som/evidence/r2/nada.png'), null);
});

test('evidência: a imagem e o link da evidência viram HTML; outra imagem não', () => {
  const link = '/api/evidence?p=0&id=1&path=evidence%2Fr1%2FE1.png';
  assert.equal(evidenceLinks('![E1](evidence/r1/E1.png) e [log](evidence/r1/E2.log)', 0, 1), `![E1](${link}) e [log](/api/evidence?p=0&id=1&path=evidence%2Fr1%2FE2.log)`);
  assert.match(inline(`![E1](${link})`), /<img class="evidence" src="\/api\/evidence\?p=0&amp;id=1&amp;path=evidence%2Fr1%2FE1\.png" alt="E1">/);
  assert.match(inline(`[log](${link})`), /<a href="\/api\/evidence\?[^"]+" target="_blank"/);
  assert.doesNotMatch(inline('![x](https://exemplo.com/a.png)'), /<img/);
  assert.doesNotMatch(inline('![x](evidence/r1/E1.png)'), /<img/);
});

test('evidência: o caminho só entre crases vira link, mas não dentro de um bloco de código', () => {
  const fence = '`'.repeat(3);
  const text = ['Evidência: `evidence/r2/e1-sync.log`, `evidence/r2/e1-estado.log` e `outro/arquivo.log`', fence, 'cat `evidence/r2/e1-sync.log`', fence].join('\n');
  const [line, open, inside, close] = evidenceLinks(text, 0, 13).split('\n');
  assert.equal(
    line,
    'Evidência: [e1-sync.log](/api/evidence?p=0&id=13&path=evidence%2Fr2%2Fe1-sync.log), [e1-estado.log](/api/evidence?p=0&id=13&path=evidence%2Fr2%2Fe1-estado.log) e `outro/arquivo.log`',
  );
  assert.deepEqual([open, inside, close], [fence, 'cat `evidence/r2/e1-sync.log`', fence]);
});

test('web --all: só os projetos registrados, na ordem do registro; sem nenhum, a pasta atual', () => {
  const home = makeTemp('harness-home-');
  const [b, a, gone] = ['b-projeto', 'a-projeto', 'apagado'].map((name) => path.join(home, name));
  for (const dir of [a, b]) {
    fs.mkdirSync(path.join(dir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'docs', 'workflow.md'), '# fluxo\n');
  }
  const previous = process.env.HARNESS_HOME;
  process.env.HARNESS_HOME = home;
  try {
    fs.writeFileSync(path.join(home, 'projects.json'), JSON.stringify([b, gone, a, b]));
    assert.deepEqual(registeredProjects(repo), [b, a]);
    fs.writeFileSync(path.join(home, 'projects.json'), '[]');
    assert.deepEqual(registeredProjects(repo), [path.resolve(repo)]);
  } finally {
    if (previous === undefined) delete process.env.HARNESS_HOME;
    else process.env.HARNESS_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

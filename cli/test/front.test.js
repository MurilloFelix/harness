import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createServer } from '../src/web/server.js';

let repo;
let server;
let port;

function get(pathname) {
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, path: pathname, headers: { host: `127.0.0.1:${port}` } }, (response) => {
      let data = '';
      response.on('data', (chunk) => (data += chunk));
      response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'], data }));
    });
    request.on('error', reject);
    request.end();
  });
}

before(async () => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-front-'));
  execFileSync('git', ['-C', repo, 'init', '-q', '-b', 'dev']);
  fs.mkdirSync(path.join(repo, 'docs', 'board', 'cards'), { recursive: true });
  server = createServer({ projects: [repo], useGitHub: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(() => {
  server.closeAllConnections?.();
  server.close();
  fs.rmSync(repo, { recursive: true, force: true });
});

test('a página carrega o ícone, a biblioteca e os módulos das telas', async () => {
  const page = await get('/');
  assert.match(page.data, /<link rel="icon" href="\/favicon.svg"/);
  assert.match(page.data, /<div id="app"><\/div>/);
  const icon = await get('/favicon.svg');
  assert.deepEqual([icon.status, icon.type], [200, 'image/svg+xml']);
  const vendor = await get('/vendor/preact-htm.mjs');
  assert.equal(vendor.status, 200);
  assert.match(vendor.type, /text\/javascript/);
  assert.match(vendor.data, /export\{[^}]*as html/);
  for (const view of ['sidebar', 'home', 'board', 'card', 'epics', 'vision', 'markdown-view']) {
    assert.equal((await get(`/views/${view}.js`)).status, 200, view);
  }
});

test('fora da pasta da página, ou de tipo desconhecido, é 404', async () => {
  assert.equal((await get('/../package.json')).status, 404);
  assert.equal((await get('/%2e%2e/package.json')).status, 404);
  assert.equal((await get('/nada.js')).status, 404);
  assert.equal((await get('/vendor')).status, 404);
});

test('eventos ao vivo: a página fica sabendo quando um arquivo do quadro muda', async () => {
  const received = await new Promise((resolve, reject) => {
    const request = http.request(
      { host: '127.0.0.1', port, path: '/api/events?p=0', headers: { host: `127.0.0.1:${port}` } },
      (response) => {
        assert.match(response.headers['content-type'], /text\/event-stream/);
        let data = '';
        let written = false;
        const timer = setTimeout(() => reject(new Error(`sem evento; recebido: ${data}`)), 5000);
        response.on('data', (chunk) => {
          data += chunk;
          if (!written && data.includes(': ok')) {
            written = true;
            setTimeout(() => fs.writeFileSync(path.join(repo, 'docs', 'board', 'cards', '1-novo.md'), '---\nid: 1\ncoluna: ideias\n---\n'), 100);
          }
          if (data.includes('event: change')) {
            clearTimeout(timer);
            request.destroy();
            resolve(data);
          }
        });
      },
    );
    request.on('error', (error) => error.code !== 'ECONNRESET' && reject(error));
    request.end();
  });
  assert.match(received, /event: change\ndata: \{\}/);
});

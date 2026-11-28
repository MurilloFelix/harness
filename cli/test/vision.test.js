import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { withChange } from '../src/owner-actions.js';
import { createServer } from '../src/web/server.js';

test('mudança da visão: uma linha no fim da seção Mudanças, com a data', () => {
  const text = '# Visão\n\n## Não é\n\n- jogo\n\n## Mudanças\n\n- 2026-11-01: visão criada.\n';
  assert.equal(
    withChange(text, 'o escopo cresceu', '2026-11-28'),
    '# Visão\n\n## Não é\n\n- jogo\n\n## Mudanças\n\n- 2026-11-01: visão criada.\n- 2026-11-28: o escopo cresceu.\n',
  );
  assert.equal(withChange('# Visão\n\nsem seção', 'x', '2026-11-28'), '# Visão\n\nsem seção\n', 'sem a seção, só o texto');
  assert.match(withChange('## Mudanças\n\n- a.\n\n## Depois\n', 'b.', '2026-11-28'), /- a\.\n- 2026-11-28: b\.\n\n## Depois/);
  assert.equal(
    withChange('## Mudanças\n\n- AAAA-MM-DD: visão criada.\n', 'primeira versão', '2026-11-28'),
    '## Mudanças\n\n- 2026-11-28: primeira versão.\n',
    'a linha de exemplo do modelo sai',
  );
});

let repo;
let server;
let port;

function request(pathname, { method = 'GET', body = null } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { host: `127.0.0.1:${port}` };
    if (method === 'POST') Object.assign(headers, { 'x-harness': '1', origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json' });
    const call = http.request({ host: '127.0.0.1', port, path: pathname, method, headers }, (response) => {
      let data = '';
      response.on('data', (chunk) => (data += chunk));
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(data) }));
    });
    call.on('error', reject);
    call.end(body ? JSON.stringify(body) : undefined);
  });
}

before(async () => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-vision-'));
  execFileSync('git', ['-C', repo, 'init', '-q', '-b', 'dev']);
  fs.mkdirSync(path.join(repo, 'docs', 'board', 'cards'), { recursive: true });
  server = createServer({ projects: [repo], useGitHub: false });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(() => {
  server.close();
  fs.rmSync(repo, { recursive: true, force: true });
});

test('sem visão: diz que não existe e entrega o modelo com o nome do projeto, sem o comentário', async () => {
  const { body } = await request('/api/vision?p=0');
  assert.equal(body.exists, false);
  assert.match(body.template, new RegExp(`^# Visão: ${path.basename(repo)}\\n`));
  assert.doesNotMatch(body.template, /<!--/);
  assert.match(body.template, /## Não é/);
});

test('criar e mudar a visão pela página, com o rastro em Mudanças e a conferência de versão', async () => {
  const created = await request('/api/action', { method: 'POST', body: { p: 0, type: 'vision', text: '# Visão\n\n## Mudanças\n\n' } });
  assert.equal(created.status, 200);
  assert.equal(created.body.message, 'visão criada');
  const file = path.join(repo, 'docs', 'vision.md');
  assert.match(fs.readFileSync(file, 'utf8'), /## Mudanças\n\n- \d{4}-\d{2}-\d{2}: visão criada\.\n$/);

  const { body } = await request('/api/vision?p=0');
  assert.equal(body.exists, true);
  const stale = await request('/api/action', { method: 'POST', body: { p: 0, type: 'vision', text: 'x', expect: '000000000000' } });
  assert.equal(stale.status, 409);

  const changed = await request('/api/action', {
    method: 'POST',
    body: { p: 0, type: 'vision', text: body.text.replace('# Visão', '# Visão nova'), change: 'offline também', expect: body.version },
  });
  assert.equal(changed.body.message, 'visão atualizada');
  assert.match(fs.readFileSync(file, 'utf8'), /^# Visão nova[\s\S]*: visão criada\.\n- \d{4}-\d{2}-\d{2}: offline também\.\n$/);
  assert.equal((await request('/api/action', { method: 'POST', body: { p: 0, type: 'vision', text: '  ' } })).status, 409, 'vazia é recusada');
});

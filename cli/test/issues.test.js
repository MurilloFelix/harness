import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { addIssue, parseIssues, searchIssues } from '../src/issues.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));

function memory() {
  let text = '';
  for (const entry of [
    { title: 'Link do Cargo falha no Windows sem o Build Tools', signature: 'error: linker `link.exe` not found', cause: 'falta o MSVC', solution: 'instalar o Build Tools com C++', tags: 'cargo, windows', project: 'deckify' },
    { title: 'PowerShell não roda script baixado', signature: 'cannot be loaded because running scripts is disabled on this system', cause: 'ExecutionPolicy Restricted', solution: 'Set-ExecutionPolicy -Scope CurrentUser RemoteSigned', tags: 'powershell, windows', project: 'harness' },
    { title: 'Teste de hora falha à meia-noite', signature: 'expected 23:59 got 00:00', cause: 'fuso', solution: 'fixar o relógio no teste', tags: 'teste', project: 'deckify' },
  ]) {
    text = addIssue(text, { ...entry, date: '2026-11-29' }).text;
  }
  return text;
}

test('memória de erros: as entradas nascem com id sequencial e voltam inteiras', () => {
  const text = memory();
  assert.match(text, /^# Problemas já resolvidos\n/);
  const entries = parseIssues(text);
  assert.deepEqual(entries.map((entry) => entry.id), ['ISS-001', 'ISS-002', 'ISS-003']);
  assert.deepEqual(entries[0], {
    id: 'ISS-001',
    title: 'Link do Cargo falha no Windows sem o Build Tools',
    date: '2026-11-29',
    project: 'deckify',
    tags: ['cargo', 'windows'],
    signature: 'error: linker `link.exe` not found',
    cause: 'falta o MSVC',
    solution: 'instalar o Build Tools com C++',
  });
  assert.throws(() => addIssue(text, { title: 'x', date: 'd' }), /falta: assinatura \(--signature\), causa \(--cause\), solução \(--solution\)/);
});

test('memória de erros: a assinatura pesa mais, e a linha do erro colada inteira acha a entrada', () => {
  const entries = parseIssues(memory());
  assert.deepEqual(searchIssues(entries, ['windows']).map((entry) => entry.id), ['ISS-001', 'ISS-002'], 'no título e nas tags vale mais que só nas tags');
  assert.deepEqual(searchIssues(entries, ['link.exe']).map((entry) => entry.id), ['ISS-001']);
  const pasted = 'File C:/x/run.ps1 cannot be loaded because running scripts is disabled on this system. For more information';
  assert.equal(searchIssues(entries, [pasted])[0].id, 'ISS-002');
  assert.deepEqual(searchIssues(entries, ['RELOGIO']).map((entry) => entry.id), ['ISS-003'], 'sem acento e sem caixa');
  assert.deepEqual(searchIssues(entries, ['nada-a-ver']), []);
});

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-issues-'));
after(() => fs.rmSync(home, { recursive: true, force: true }));
const harness = (...args) => execFileSync('node', [BIN, 'issues', ...args], { encoding: 'utf8', env: { ...process.env, HARNESS_HOME: home } });

test('harness issues: registra, busca e lista', () => {
  assert.match(harness(), /memória de erros está vazia/);
  assert.match(harness('add', 'Cargo sem linker', '--signature', 'linker `link.exe` not found', '--cause', 'falta o MSVC', '--solution', 'instalar o Build Tools', '--tags', 'cargo,windows', '--project', 'deckify'), /ISS-001 registrado/);
  assert.match(fs.readFileSync(path.join(home, 'issues.md'), 'utf8'), /## ISS-001: Cargo sem linker\n\n- \*\*Data:\*\* \d{4}-\d{2}-\d{2}\n- \*\*Projeto:\*\* deckify\n- \*\*Tags:\*\* cargo, windows\n/);
  assert.match(harness('search', 'link.exe', 'windows'), /## ISS-001: Cargo sem linker[\s\S]*\*\*Solução:\*\* instalar o Build Tools/);
  assert.match(harness('search', 'outra-coisa'), /Nada parecido/);
  assert.match(harness(), /ISS-001 {2}Cargo sem linker {2}\[cargo, windows\] {2}\(deckify\)/);
  assert.throws(() => harness('add', 'sem nada'), (error) => /falta: assinatura/.test(error.stderr));
});

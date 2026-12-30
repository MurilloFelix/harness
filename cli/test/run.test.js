import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { cyclePrompt, fingerprint, MIN_CLAUDE, outdatedClaude, pickCard, runClaude, runLoop, sessionSummary } from '../src/run-command.js';
import { makeTemp } from './temp.js';

const card = (id, column, extra = {}) => ({ id, column, tipo: 'fatia', prioridade: null, titulo: `card ${id}`, ...extra });
const room = { tracks: { used: 0, limit: 1 }, ownerQueue: { used: 0, limit: 3 }, openPlans: { used: 0, limit: 2 } };

test('run: escolhe o card do agente mais perto do fim', () => {
  const board = {
    capacity: room,
    cards: [card(3, 'agente', { detail: 'planejando' }), card(5, 'agente', { detail: 'mergear na integração (harness merge)' }), card(4, 'agente', { detail: 'implementando' }), card(9, 'start')],
  };
  assert.deepEqual(pickCard(board), { card: board.cards[1], kind: 'advance' });
});

test('run: esperar o CI não é trabalho; sem agente, puxa do Start dentro dos limites', () => {
  const ci = card(5, 'agente', { detail: 'esperando o CI para mergear' });
  const full = { ...room, openPlans: { used: 2, limit: 2 } };
  const board = (capacity) => ({ capacity, cards: [ci, card(7, 'start'), card(8, 'start', { tipo: 'correcao' }), card(6, 'start', { prioridade: 2 })] });
  assert.equal(pickCard(board(room)).card.id, 6, 'a prioridade vem primeiro');
  assert.equal(pickCard(board(room)).kind, 'pull');
  assert.equal(pickCard(board(full)).card.id, 8, 'sem vaga de plano, a correção ainda cabe');
  assert.equal(pickCard(board({ ...full, tracks: { used: 1, limit: 1 } })), null, 'sem vaga nenhuma, nada anda');
});

test('run: o pedido prende a sessão a um card', () => {
  assert.match(cyclePrompt({ card: { id: 12 }, kind: 'pull' }), /^\/cycle Puxe o card #12 do Start .*Trabalhe só neste card/);
  assert.match(cyclePrompt({ card: { id: 12 }, kind: 'advance' }), /^\/cycle Leve o card #12 /);
});

test('run: roda um card por sessão até nada andar, e para se a sessão não fez o card andar', async () => {
  const states = [
    { capacity: room, cards: [card(1, 'agente', { detail: 'planejando' })] },
    { capacity: room, cards: [card(1, 'dono', { reason: 'decisao' })] },
  ];
  let step = 0;
  const prompts = [];
  const lines = [];
  const deps = {
    board: () => states[Math.min(step, states.length - 1)],
    session: async (_, prompt) => (prompts.push(prompt), step++, { ok: true, result: { result: 'feito', num_turns: 3, duration_ms: 60000, usage: { input_tokens: 10, output_tokens: 5 } } }),
    log: (line) => lines.push(line),
  };
  assert.equal(await runLoop('x', { model: 'sonnet', permissionMode: 'auto' }, deps), 0);
  assert.equal(prompts.length, 1);
  assert.match(lines.at(-1), /Nada mais anda sem você\. Com você: #1 \(decisao\)/);

  const stuck = { capacity: room, cards: [card(2, 'agente', { detail: 'implementando' })] };
  const stuckLines = [];
  const code = await runLoop('x', { model: 'sonnet', permissionMode: 'auto' }, {
    board: () => stuck,
    session: async () => ({ ok: true, result: { result: 'nada', num_turns: 1, duration_ms: 0, usage: {} } }),
    log: (line) => stuckLines.push(line),
  });
  assert.equal(code, 1);
  assert.match(stuckLines.at(-1), /O #2 não andou nesta sessão/);
  assert.equal(fingerprint(stuck, 99), 'sumiu');
});

test('run: --max segura quantos cards uma chamada roda', async () => {
  let n = 0;
  const lines = [];
  await runLoop('x', { model: 'sonnet', permissionMode: 'auto', max: 2 }, {
    board: () => ({ capacity: room, cards: [card(1, 'agente', { detail: `planejando ${n}` })] }),
    session: async () => (n++, { ok: true, result: { result: '', usage: {} } }),
    log: (line) => lines.push(line),
  });
  assert.equal(n, 2);
  assert.match(lines.at(-1), /Parei em 2 card\(s\)/);
});

test('run: o Claude Code mais velho que o do 5.6 é avisado; igual, mais novo ou ilegível, não', () => {
  assert.equal(outdatedClaude('2.1.353 (Claude Code)'), '2.1.353');
  assert.equal(outdatedClaude('1.9.999 (Claude Code)'), '1.9.999');
  for (const text of [`${MIN_CLAUDE} (Claude Code)`, '2.2.0', '3.0.0', 'sem versão', null]) assert.equal(outdatedClaude(text), null);
});

test('run: o resumo da sessão diz os modelos que rodaram de fato', () => {
  const usage = { input_tokens: 10, output_tokens: 5 };
  assert.match(sessionSummary({ num_turns: 2, usage, modelUsage: { 'claude-sonnet-5-6': {}, 'claude-opus-5-6': {} } }), /15 tokens \(claude-sonnet-5-6, claude-opus-5-6\)$/);
  assert.match(sessionSummary({ num_turns: 2, usage }), /15 tokens$/);
});

test('run: com um card só esperando o CI, espera e segue; não diz que é a vez do dono', async () => {
  const waiting = { capacity: room, cards: [card(1, 'agente', { detail: 'esperando o CI para mergear' })] };
  const green = { capacity: room, cards: [card(1, 'agente', { detail: 'mergear na integração (harness merge)' })] };
  const merged = { capacity: room, cards: [card(1, 'feito')] };
  const run = async (options, state) => {
    const lines = [];
    let slept = 0;
    let sessions = 0;
    const code = await runLoop('x', options, {
      board: () => state(slept, sessions),
      session: async () => (sessions++, { ok: true, result: { result: '', usage: {} } }),
      sleep: async () => void slept++,
      log: (line) => lines.push(line),
    });
    return { code, slept, sessions, text: lines.join('\n') };
  };
  const ok = await run({}, (slept, sessions) => (sessions ? merged : slept < 3 ? waiting : green));
  assert.deepEqual([ok.code, ok.slept, ok.sessions], [0, 3, 1]);
  assert.equal(ok.text.match(/Esperando o CI de #1/g).length, 1);

  const stuck = await run({}, () => waiting);
  assert.deepEqual([stuck.code, stuck.slept], [1, 60]);
  assert.match(stuck.text, /não terminou em 30 min/);

  const dry = await run({ dryRun: true }, () => waiting);
  assert.deepEqual([dry.code, dry.slept], [0, 0]);

  const full = await run({ max: 1 }, (slept, sessions) => (sessions ? waiting : green));
  assert.deepEqual([full.code, full.slept], [0, 0]);
  assert.match(full.text, /Parei em 1 card\(s\)/);
});

test('run: a sessão que passa do limite é encerrada, com o motivo', async (t) => {
  const dir = makeTemp('harness-run-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  // Um "claude" que não termina, achado pelo PATH como o de verdade (no Windows, um .cmd).
  fs.writeFileSync(path.join(dir, 'hang.cjs'), "require('node:fs').writeFileSync(__dirname + '/pid', String(process.pid)); setTimeout(() => {}, 30000);");
  fs.writeFileSync(path.join(dir, 'claude.cmd'), '@node "%~dp0hang.cjs"\r\n');
  fs.writeFileSync(path.join(dir, 'claude'), '#!/bin/sh\nexec node "$(dirname "$0")/hang.cjs"\n', { mode: 0o755 });
  const before = { HARNESS_CLAUDE: process.env.HARNESS_CLAUDE, PATH: process.env.PATH };
  delete process.env.HARNESS_CLAUDE;
  process.env.PATH = `${dir}${path.delimiter}${before.PATH}`;
  t.after(() => {
    for (const [key, value] of Object.entries(before)) value === undefined ? delete process.env[key] : (process.env[key] = value);
  });
  const started = Date.now();
  const outcome = await runClaude(dir, 'oi', { model: 'sonnet', permissionMode: 'auto', sessionTimeout: 0.05 });
  assert.equal(outcome.ok, false);
  assert.match(outcome.error, /passou de 0\.05 min e foi encerrada/);
  assert.ok(Date.now() - started < 20_000, 'não esperou o processo terminar sozinho');
  const pid = Number(fs.readFileSync(path.join(dir, 'pid'), 'utf8'));
  assert.throws(() => process.kill(pid, 0), 'o processo de dentro do shell também saiu');
});

test('run: anota cada sessão que respondeu, e o esforço vai para o claude só quando dito', async (t) => {
  const recorded = [];
  let n = 0;
  await runLoop('x', { max: 1 }, {
    board: () => ({ capacity: room, cards: [card(7, 'agente', { detail: `planejando ${n}` })] }),
    session: async () => (n++, { ok: true, result: { result: '', usage: {}, num_turns: 4 } }),
    record: (entry, result) => recorded.push([entry.id, result.num_turns]),
    log: () => {},
  });
  assert.deepEqual(recorded, [[7, 4]]);

  const dir = makeTemp('harness-run-args-');
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  fs.writeFileSync(path.join(dir, 'echo.cjs'), 'console.log(JSON.stringify({ result: process.argv.slice(2).join(" ") }));');
  fs.writeFileSync(path.join(dir, 'claude.cmd'), '@node "%~dp0echo.cjs" %*\r\n');
  fs.writeFileSync(path.join(dir, 'claude'), '#!/bin/sh\nexec node "$(dirname "$0")/echo.cjs" "$@"\n', { mode: 0o755 });
  const before = { HARNESS_CLAUDE: process.env.HARNESS_CLAUDE, PATH: process.env.PATH };
  delete process.env.HARNESS_CLAUDE;
  process.env.PATH = `${dir}${path.delimiter}${before.PATH}`;
  t.after(() => {
    for (const [key, value] of Object.entries(before)) value === undefined ? delete process.env[key] : (process.env[key] = value);
  });
  const args = async (options) => (await runClaude(dir, 'oi', { model: 'sonnet', permissionMode: 'auto', ...options })).result.result;
  assert.match(await args({ effort: 'medium' }), /--effort medium$/);
  assert.doesNotMatch(await args({ effort: null }), /--effort/);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cyclePrompt, fingerprint, pickCard, runLoop } from '../src/run-command.js';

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

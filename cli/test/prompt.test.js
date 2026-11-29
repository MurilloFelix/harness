import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { renderPrompt } from '../src/prompt.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));

test('prompt: o comando sem o cabeçalho e com o pedido no lugar de $ARGUMENTS', () => {
  const command = '---\ndescription: Roda o ciclo.\n---\n\nVocê é o tech lead.\n\nO dono disse: $ARGUMENTS\n';
  assert.equal(renderPrompt(command, 'comando', 'libera o 31'), 'Você é o tech lead.\n\nO dono disse: libera o 31');
  assert.equal(renderPrompt(command, 'comando', '  '), 'Você é o tech lead.\n\nO dono disse: (nada)');
  const agent = '---\nname: plan-critic\nmodel: opus\n---\n\nVocê é o crítico.\n';
  assert.equal(renderPrompt(agent, 'agente', 'Plano: docs/plans/31-x/plan.md'), 'Você é o crítico.\n\n## Pedido\n\nPlano: docs/plans/31-x/plan.md');
  assert.equal(renderPrompt(agent, 'agente', ''), 'Você é o crítico.');
});

let repo;
before(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-prompt-'));
  execFileSync('git', ['init', '-q', '-b', 'dev', repo]);
  fs.mkdirSync(path.join(repo, '.claude/commands'), { recursive: true });
  fs.mkdirSync(path.join(repo, '.claude/agents'), { recursive: true });
  fs.writeFileSync(path.join(repo, '.claude/commands/cycle.md'), '---\ndescription: Roda o ciclo do tech lead. Lê o quadro.\n---\n\nO dono disse: $ARGUMENTS\n');
  fs.writeFileSync(path.join(repo, '.claude/agents/plan-critic.md'), '---\nname: plan-critic\ndescription: Revisa o plano.\n---\n\nVocê é o crítico.\n');
});
after(() => fs.rmSync(repo, { recursive: true, force: true }));

const harness = (...args) => execFileSync('node', [BIN, 'prompt', ...args, '--repo', repo], { encoding: 'utf8', stdio: 'pipe' });

test('harness prompt: lista, imprime o comando e o agente, e aceita /cycle', () => {
  assert.match(harness(), /cycle {8}comando {2}Roda o ciclo do tech lead\n {2}plan-critic {2}agente {3}Revisa o plano\./);
  assert.equal(harness('cycle', 'segue'), 'O dono disse: segue\n');
  assert.equal(harness('/cycle', 'segue'), 'O dono disse: segue\n');
  assert.equal(harness('C:/Program Files/Git/cycle', 'segue'), 'O dono disse: segue\n', 'o Git Bash troca /cycle por um caminho');
  assert.match(harness('plan-critic', 'Plano: x'), /Você é o crítico\.\n\n## Pedido\n\nPlano: x/);
  assert.throws(() => harness('nada'), (error) => /não existe o comando nem o agente "nada"/.test(error.stderr));
});

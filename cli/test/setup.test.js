import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { applySetup, planSetup, setupDrift } from '../src/setup.js';

const BIN = fileURLToPath(new URL('../bin/harness.js', import.meta.url));
const SKILL = '.claude/skills/install-harness/SKILL.md';

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'harness-home-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('o setup grava a skill na pasta do usuário, e de novo não muda nada', (t) => {
  const home = tempDir(t);
  const plan = planSetup({ home });
  assert.deepEqual(plan.map(({ file, action }) => [file, action]), [[SKILL, 'criar']]);
  applySetup(plan);
  assert.match(fs.readFileSync(path.join(home, SKILL), 'utf8'), /^---\nname: install-harness\n/);
  assert.deepEqual(setupDrift({ home }), []);
});

test('o setup atualiza a skill que ficou diferente da do Harness', (t) => {
  const home = tempDir(t);
  applySetup(planSetup({ home }));
  fs.writeFileSync(path.join(home, SKILL), 'versão antiga\n');
  assert.deepEqual(setupDrift({ home }).map(({ action }) => action), ['atualizar']);
  applySetup(planSetup({ home }));
  assert.deepEqual(setupDrift({ home }), []);
});

test('a skill tem nome e descrição que a fazem disparar pelo pedido', () => {
  const skill = fs.readFileSync(fileURLToPath(new URL(`../../home/${SKILL}`, import.meta.url)), 'utf8');
  assert.match(skill, /^name: install-harness$/m);
  assert.match(skill, /^description: .*instalar.*\/install-harness/m);
});

test('a CLI: harness setup grava e diz o próximo passo; --dry-run não grava', (t) => {
  const home = tempDir(t);
  const env = { ...process.env, HARNESS_USER_HOME: home };
  assert.match(execFileSync('node', [BIN, 'setup', '--dry-run'], { encoding: 'utf8', env }), /Nada foi alterado/);
  assert.ok(!fs.existsSync(path.join(home, SKILL)));
  assert.match(execFileSync('node', [BIN, 'setup'], { encoding: 'utf8', env }), /"instala o Harness aqui"/);
  assert.ok(fs.existsSync(path.join(home, SKILL)));
});

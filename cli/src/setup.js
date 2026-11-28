import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HARNESS_ROOT } from './install.js';

// O que o Harness instala na máquina, fora dos projetos: hoje, a skill que instala o Harness
// num projeto novo. Fica em `home/` do repositório, no mesmo caminho que ganha a partir da
// pasta do usuário. Esses arquivos são do Harness: o setup sempre os deixa iguais aos daqui.

export function userHome() {
  return process.env.HARNESS_USER_HOME ?? os.homedir();
}

export function planSetup({ source = path.join(HARNESS_ROOT, 'home'), home = userHome() } = {}) {
  return listFiles(source).map((file) => {
    const from = path.join(source, file);
    const to = path.join(home, file);
    const action = !fs.existsSync(to) ? 'criar' : sameContent(from, to) ? 'igual' : 'atualizar';
    return { file, from, to, action };
  });
}

export function applySetup(plan) {
  for (const item of plan.filter(({ action }) => action !== 'igual')) {
    fs.mkdirSync(path.dirname(item.to), { recursive: true });
    fs.copyFileSync(item.from, item.to);
  }
}

// Arquivos da máquina que estão atrás do Harness (o `update` avisa para rodar o setup).
export function setupDrift(options) {
  return planSetup(options).filter(({ action }) => action !== 'igual');
}

function sameContent(a, b) {
  const read = (file) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  return read(a) === read(b);
}

function listFiles(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listFiles(full, base));
    else files.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return files.sort();
}

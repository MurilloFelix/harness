import fs from 'node:fs';
import path from 'node:path';
import { section, topLevelBoxes } from './markdown.js';

// O teste do release, do modo piloto: no piloto, o card é mergeado na integração com a
// checklist manual ainda aberta, e as Decisões para o dono dos planos aprovados pelo piloto
// ficam sem o dono ver. As duas coisas se juntam aqui, para o dono testar e revisar de uma
// vez, no card de release, antes de levar a integração para a estável.

export const TEST_SECTION = 'Teste do release';
export const DECISIONS_SECTION = 'Decisões do piloto';

// Os cards feitos na integração que a estável ainda não tem: os arquivos de card que mudaram
// entre as duas branches (uma chamada ao git) e que estão com `coluna: feito` na integração.
export function unreleasedCards(project, changedFiles) {
  if (!changedFiles) return [];
  const changed = new Set(changedFiles);
  return project.cards.filter((card) => card.coluna === 'feito' && card.tipo !== 'release' && changed.has(card.cardFile));
}

// Os itens abertos da checklist manual de uma verificação, agrupados pelo ambiente do título
// (`## Checklist manual (dono do projeto, Windows 11)`), cada um com as linhas de baixo.
export function openChecklistItems(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((line) => /^## Checklist manual/i.test(line));
  if (start < 0) return [];
  const environment = /\(([^)]*)\)/.exec(lines[start])?.[1]?.trim() || 'sem ambiente dito';
  const items = [];
  let current = null;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,2} /.test(line)) break;
    const box = /^- \[( |x|X)\]\s*(.*)$/.exec(line);
    if (box) {
      current = box[1] === ' ' ? { environment, key: /\*\*([A-Z]+\d+)\b/.exec(box[2])?.[1] ?? null, text: box[2], body: [] } : null;
      if (current) items.push(current);
    } else if (/^- /.test(line) || /^#/.test(line)) {
      current = null;
    } else if (current && line.trim() !== '') {
      current.body.push(line);
    }
  }
  return items;
}

// As Decisões para o dono de um plano aprovado pelo piloto (as do dono ele já viu).
export function pilotDecisions(plan) {
  if (!/^- \*\*Status:\*\*\s*Aprovado pelo piloto/im.test(plan)) return [];
  return (section(plan, 'Decisões para o dono') ?? '')
    .split(/\r?\n/)
    .filter((line) => /^- /.test(line) && !line.includes('<decisão>'))
    .map((line) => line.replace(/^- /, '').trim());
}

// Tudo o que espera o dono no release: os itens M por ambiente e as decisões, por card. Lê a
// última verificação e o plano de cada card na pasta da integração (o checkout principal).
export function releaseTest(project, changedFiles) {
  const items = [];
  const decisions = [];
  for (const card of unreleasedCards(project, changedFiles)) {
    const dir = path.join(project.root, project.layout.plans, card.base);
    const last = lastVerification(dir);
    if (last) {
      for (const item of openChecklistItems(fs.readFileSync(path.join(dir, last), 'utf8'))) items.push({ card: card.id, titulo: card.titulo, ...item });
    }
    const plan = readText(path.join(dir, 'plan.md'));
    if (plan) for (const text of pilotDecisions(plan)) decisions.push({ card: card.id, titulo: card.titulo, text });
  }
  return { items, decisions };
}

// As duas seções do card de release, guardando o [x] do que o dono já marcou (pela chave
// `#<card> <item>` ou, na decisão, pelo texto).
export function renderReleaseTest({ items, decisions }, previous = '') {
  const done = checkedKeys(previous);
  const box = (key) => (done.has(key) ? 'x' : ' ');
  const lines = [`## ${TEST_SECTION}`, '', '<!-- harness release-test: os itens M que os cards mergeados pelo piloto deixaram. Marque [x] no que passou; no que falhar, escreva "Falhou: <o que aconteceu>" embaixo do item, ou diga no chat: vira um card de correção. -->', ''];
  if (items.length === 0) lines.push('Nenhum teste manual pendente.', '');
  const environments = [...new Set(items.map((item) => item.environment))];
  for (const environment of environments) {
    lines.push(`### ${environment}`, '');
    for (const item of items.filter((candidate) => candidate.environment === environment)) {
      const key = `#${item.card} ${item.key ?? item.text}`;
      const text = item.key ? item.text.replace(/\*\*([A-Z]+\d+)(:?)\*\*/, `**#${item.card} $1$2**`) : `**#${item.card}:** ${item.text}`;
      lines.push(`- [${box(key)}] ${text}`, ...item.body);
    }
    lines.push('');
  }
  lines.push(`## ${DECISIONS_SECTION}`, '', '<!-- As Decisões para o dono dos planos que o piloto aprovou. Marque [x] no que você aceita; no que não, diga no chat: vira um card de correção. -->', '');
  if (decisions.length === 0) lines.push('Nenhuma decisão tomada pelo piloto.', '');
  for (const decision of decisions) lines.push(`- [${box(`#${decision.card} ${decision.text}`)}] **#${decision.card}:** ${decision.text}`);
  if (decisions.length > 0) lines.push('');
  return lines.join('\n');
}

// O card de release com as duas seções trocadas (ou acrescentadas no fim).
export function withReleaseTest(cardText, test) {
  const rendered = renderReleaseTest(test, cardText);
  const lines = cardText.replace(/\s+$/, '').split(/\r?\n/);
  const isOurs = (line) => line === `## ${TEST_SECTION}` || line === `## ${DECISIONS_SECTION}`;
  const kept = [];
  let skipping = false;
  for (const line of lines) {
    if (/^## /.test(line)) skipping = isOurs(line);
    if (!skipping) kept.push(line);
  }
  return `${kept.join('\n').replace(/\s+$/, '')}\n\n${rendered.replace(/\s+$/, '')}\n`;
}

// Os itens abertos das duas seções de um card de release: com algum, o release espera o teste.
export function releaseOpenItems(cardText) {
  return topLevelBoxes(section(cardText, TEST_SECTION)).open + topLevelBoxes(section(cardText, DECISIONS_SECTION)).open;
}

function checkedKeys(text) {
  const keys = new Set();
  for (const line of text.split(/\r?\n/)) {
    const checked = /^- \[(x|X)\]\s*(.*)$/.exec(line);
    if (!checked) continue;
    const item = /^\*\*#(\d+) ([A-Z]+\d+):?\*\*/.exec(checked[2]);
    if (item) keys.add(`#${item[1]} ${item[2]}`);
    const other = /^\*\*#(\d+):\*\*\s*(.*)$/.exec(checked[2]);
    if (other) keys.add(`#${other[1]} ${other[2]}`);
  }
  return keys;
}

function lastVerification(dir) {
  try {
    const rounds = fs
      .readdirSync(dir)
      .map((name) => ({ name, n: Number(/^verification-r(\d+)\.md$/.exec(name)?.[1]) }))
      .filter(({ n }) => n > 0)
      .sort((a, b) => b.n - a.n);
    return rounds[0]?.name ?? null;
  } catch {
    return null;
  }
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

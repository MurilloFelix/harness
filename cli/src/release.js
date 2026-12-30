import fs from 'node:fs';
import path from 'node:path';
import { EditError } from './edits.js';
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
  // O que o dono escreveu no card fica: o "Falhou:" embaixo de cada item e o aceite pelo uso.
  const before = releaseItems(previous);
  const failures = new Map(before.map((item) => [item.key, item.failedLines]));
  const accepted = previous.split(/\r?\n/).filter((line) => line.startsWith(ACCEPTED_PREFIX));
  const lines = [`## ${TEST_SECTION}`, '', '<!-- harness release-test: os itens M que os cards mergeados pelo piloto deixaram. Marque [x] no que passou; no que falhar, escreva "Falhou: <o que aconteceu>" embaixo do item, ou diga no chat: vira um card de correção. -->', '', ...(accepted.length ? [...accepted, ''] : [])];
  if (items.length === 0) lines.push('Nenhum teste manual pendente.', '');
  const environments = [...new Set(items.map((item) => item.environment))];
  for (const environment of environments) {
    lines.push(`### ${environment}`, '');
    for (const item of items.filter((candidate) => candidate.environment === environment)) {
      const key = `#${item.card} ${item.key ?? item.text}`;
      const text = item.key ? item.text.replace(/\*\*([A-Z]+\d+)(:?)\*\*/, `**#${item.card} $1$2**`) : `**#${item.card}:** ${item.text}`;
      lines.push(`- [${box(key)}] ${text}`, ...item.body, ...(failures.get(key) ?? []));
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
    const key = checked ? itemKey(checked[2]) : null;
    if (key) keys.add(key);
  }
  return keys;
}

// A chave de um item: `#37 M1` no teste, `#40 <texto>` na decisão.
function itemKey(text) {
  const item = /^\*\*#(\d+) ([A-Z]+\d+):?\*\*/.exec(text);
  if (item) return `#${item[1]} ${item[2]}`;
  const other = /^\*\*#(\d+):\*\*\s*(.*)$/.exec(text);
  return other ? `#${other[1]} ${other[2]}` : null;
}

// --- o que o dono faz no card de release, pelo quadro ---

export const ACCEPTED_PREFIX = '> Aceito pelo uso em ';

// Os itens das duas seções, na ordem do card: a chave, a seção, o ambiente, se está marcado, o
// texto, os passos de baixo e o que o dono anotou como falha.
export function releaseItems(cardText) {
  const lines = cardText.split(/\r?\n/);
  const items = [];
  let part = null;
  let environment = null;
  let current = null;
  lines.forEach((line, index) => {
    if (/^## /.test(line)) {
      const title = line.slice(3).trim();
      part = title === TEST_SECTION ? 'teste' : title === DECISIONS_SECTION ? 'decisoes' : null;
      environment = null;
      current = null;
      return;
    }
    if (!part) return;
    if (/^### /.test(line)) {
      environment = line.slice(4).trim();
      current = null;
      return;
    }
    const box = /^- \[( |x|X)\]\s*(.*)$/.exec(line);
    if (box) {
      const key = itemKey(box[2]);
      current = key ? { key, part, environment, checked: box[1] !== ' ', text: box[2], details: [], failedLines: [], line: index, last: index } : null;
      if (current) items.push(current);
      return;
    }
    if (current && (/^\s/.test(line) || line === '')) {
      if (/^\s+Falhou:/.test(line)) current.failedLines.push(line);
      else current.details.push(line.replace(/^ {2}/, ''));
      if (line.trim() !== '') current.last = index;
      return;
    }
    current = null;
  });
  return items.map(({ details, failedLines, ...item }) => ({
    ...item,
    details: details.join('\n').trim(),
    failedLines,
    failed: failedLines.map((line) => line.trim().replace(/^Falhou:\s*/, '')),
  }));
}

function findItem(cardText, key) {
  const item = releaseItems(cardText).find((candidate) => candidate.key === key);
  if (!item) throw new EditError(`o item ${key} não está no teste do release`);
  return item;
}

export function setReleaseItem(cardText, key, checked) {
  const item = findItem(cardText, key);
  const lines = cardText.split(/\r?\n/);
  lines[item.line] = lines[item.line].replace(/^- \[( |x|X)\]/, checked ? '- [x]' : '- [ ]');
  return lines.join('\n');
}

// A falha vai embaixo do item, onde o tech lead a procura para abrir o card de correção.
export function markReleaseFailed(cardText, key, text, date) {
  const what = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!what) throw new EditError('diga o que aconteceu');
  const item = findItem(cardText, key);
  const lines = cardText.split(/\r?\n/);
  lines.splice(item.last + 1, 0, `  Falhou: ${what} (${date})`);
  lines[item.line] = lines[item.line].replace(/^- \[( |x|X)\]/, '- [ ]');
  return lines.join('\n');
}

// Aceitar o release pelo uso: o dono não testa item a item, vai usar no dia a dia. Os itens
// abertos ficam marcados, e uma linha no topo do teste diz isso, para ninguém ler os [x] como
// testados. O que tem "Falhou:" continua aberto: vira card de correção.
export function acceptRelease(cardText, date) {
  const items = releaseItems(cardText);
  const open = items.filter((item) => !item.checked && item.failed.length === 0);
  if (open.length === 0) throw new EditError('não há item aberto para aceitar');
  const lines = cardText.split(/\r?\n/);
  for (const item of open) lines[item.line] = lines[item.line].replace(/^- \[ \]/, '- [x]');
  const heading = lines.findIndex((line) => line === `## ${TEST_SECTION}`);
  let at = heading + 1;
  while (at < lines.length && (lines[at].trim() === '' || lines[at].startsWith('<!--') || lines[at].startsWith(ACCEPTED_PREFIX))) at += 1;
  lines.splice(at, 0, `${ACCEPTED_PREFIX}${date}: ${open.length} item(ns) sem teste um a um; o que aparecer no uso vira card de correção.`, '');
  return { text: lines.join('\n'), count: open.length };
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

import crypto from 'node:crypto';
import { headingLines, linesOutsideFences, normalize, section, topLevelItems } from './markdown.js';

// As edições que são do dono (.harness/workflow/owner.md, "O que o dono faz"), como transformações de
// texto puras: recebem o arquivo e devolvem o arquivo novo, ou lançam um erro que explica por
// que não dá. Quem grava é a CLI (`harness approve`, `harness move`) ou a página do quadro.

export const OWNER_COLUMNS = ['ideias', 'backlog', 'start', 'descartado'];

export class EditError extends Error {}

// --- card ---

const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---/;

export function setCardColumn(card, column) {
  if (!OWNER_COLUMNS.includes(column)) throw new EditError(`coluna "${column}" não é do dono (use ${OWNER_COLUMNS.join(', ')})`);
  const frontMatter = FRONT_MATTER.exec(card)?.[0];
  if (!frontMatter || !/^coluna:/m.test(frontMatter)) throw new EditError('o card não tem o campo "coluna" no front matter');
  return card.replace(/^coluna:[^\S\r\n]*\S*([^\r\n]*)$/m, (_, rest) => `coluna: ${column}${keepComment(rest)}`);
}

function keepComment(rest) {
  const comment = /\s+#\s.*$/.exec(rest);
  return comment ? comment[0] : '';
}

// --- card novo: uma ideia anotada pelo dono ---

// O nome do arquivo: `<id>-<slug>.md`, com o slug do título sem acento.
export function slugify(text) {
  const slug = normalize(text)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '');
  return slug || 'ideia';
}

// O card no formato do modelo (.harness/board/_card.md), em Ideias. O que o dono escreveu vai em
// "O que entrega"; o resto o tech lead completa quando o dono pedir para refinar.
export function ideaCard({ id, title, epic = null, text = '', date }) {
  const titulo = String(title ?? '').replace(/\s+/g, ' ').trim();
  if (!titulo) throw new EditError('a ideia precisa de um título');
  if (titulo.length > 120) throw new EditError('título longo demais (até 120 caracteres): o resto vai na descrição');
  const body = String(text ?? '').replace(/\r\n/g, '\n').trim();
  return [
    '---',
    `id: ${id}`,
    `titulo: ${frontMatterText(titulo)}`,
    epic ? `epico: ${epic}` : 'epico:',
    'coluna: ideias',
    'tipo: fatia',
    'depende: []',
    'tags: []',
    'cobre: []',
    'prioridade:',
    '---',
    '',
    `# ${id}: ${titulo}`,
    '',
    '## O que entrega',
    '',
    body || '_A definir: anotada como ideia, ainda sem descrição._',
    '',
    '## Fora',
    '',
    '_A definir._',
    '',
    '## Notas',
    '',
    `Anotada na página do quadro em ${date}.`,
    '',
  ].join('\n');
}

// O leitor do front matter corta em " # " (comentário) e lê número e lista: o título sai sem
// isso, e entre aspas quando poderia virar outra coisa.
function frontMatterText(text) {
  const safe = text.replace(/\s#(?=\s)/g, ' nº').replace(/"/g, "'");
  return /^[[\-'"]|^-?\d+$/.test(safe) ? `"${safe}"` : safe;
}

// --- plano: aprovação com hash ---

// O hash do que fica congelado na aprovação: o plano inteiro, menos o Status e a Aprovação
// (que mudam depois) e a seção Emendas (que é por onde o plano muda depois de aprovado).
export function planHash(plan) {
  const kept = [];
  let inAmendments = false;
  for (const line of plan.replace(/\r\n/g, '\n').split('\n')) {
    if (/^## /.test(line)) inAmendments = normalize(line.slice(3)).startsWith('emendas');
    if (inAmendments) continue;
    if (/^- \*\*(Status|Aprovação):\*\*/.test(line)) continue;
    kept.push(line.trimEnd());
  }
  const text = kept.join('\n').replace(/\n+$/, '\n');
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 12);
}

export function approvalOf(plan) {
  const match = /^- \*\*Aprovação:\*\*\s*(\d{4}-\d{2}-\d{2}),\s*hash\s+([0-9a-f]{6,})/m.exec(plan);
  return match ? { date: match[1], hash: match[2] } : null;
}

// Plano aprovado cujo hash não bate mais: mudou fora das Emendas depois da aprovação.
export function planChangedSinceApproval(plan) {
  const approval = approvalOf(plan);
  return approval !== null && approval.hash !== planHash(plan);
}

// `pilot`: a aprovação do modo piloto, sem o dono, que fica dita no Status.
export function approvePlan(plan, date, { pilot = false } = {}) {
  const status = /^- \*\*Status:\*\*\s*(.*)$/m.exec(plan);
  if (!status) throw new EditError('o plano não tem a linha "Status"');
  if (/^(aprovado|em implementa|implementado)/.test(normalize(status[1]))) throw new EditError('o plano já está aprovado');
  let text = plan.replace(/^- \*\*Status:\*\*.*$/m, `- **Status:** Aprovado${pilot ? ' pelo piloto' : ''} (${date})`);
  const field = `- **Aprovação:** ${date}, hash ${planHash(text)}`;
  text = /^- \*\*Aprovação:\*\*.*$/m.test(text)
    ? text.replace(/^- \*\*Aprovação:\*\*.*$/m, field)
    : text.replace(/^(- \*\*Status:\*\*.*)$/m, `$1\n${field}`);
  return text;
}

// As *Decisões para o dono* que o autor marcou como irreversíveis (`(irreversível)` no item):
// no modo piloto, são as únicas que param o plano no dono.
export function irreversibleDecisions(plan) {
  const text = section(plan, 'Decisões para o dono') ?? '';
  return text
    .split(/\r?\n/)
    .filter((line) => /^- /.test(line) && /\(irrevers[ií]vel\)/i.test(line) && !line.includes('<decisão>'))
    .map((line) => line.replace(/^- /, '').trim());
}

// --- emendas ---

export function pendingAmendmentIds(plan) {
  const lines = plan.split(/\r?\n/);
  const section = sectionRange(lines, 'Emendas');
  if (!section) return [];
  return itemsIn(lines, section, /^- \*\*(E\d+)\b/)
    .filter(({ start, end }) => !lines.slice(start, end).some((line) => /aprovado por/i.test(line)))
    .map(({ id }) => id);
}

export function approveAmendment(plan, id, owner, date) {
  const lines = plan.split(/\r?\n/);
  const section = sectionRange(lines, 'Emendas');
  if (!section) throw new EditError('o plano não tem a seção "Emendas"');
  const item = itemsIn(lines, section, /^- \*\*(E\d+)\b/).find((candidate) => candidate.id === id);
  if (!item) throw new EditError(`a emenda ${id} não existe`);
  if (lines.slice(item.start, item.end).some((line) => /aprovado por/i.test(line))) throw new EditError(`a emenda ${id} já está aprovada`);
  lines.splice(item.end, 0, `  aprovado por ${owner} (${date})`);
  return lines.join('\n');
}

// --- checklist manual da verificação ---

export function checklistItems(verification) {
  const lines = headingLines(linesOutsideFences(verification), 2, 'Checklist manual') ?? [];
  return lines
    .map(({ text }) => /^- \[( |x|X)\] \*\*([EM]\d+):\*\*/.exec(text))
    .filter(Boolean)
    .map((match) => ({ id: match[2], checked: match[1] !== ' ' }));
}

export function setChecklistItem(verification, id, checked) {
  const lines = verification.split(/\r?\n/);
  if (!/^[EM]\d+$/.test(String(id))) throw new EditError(`item de checklist inválido: ${id}`);
  const section = sectionRange(lines, 'Checklist manual');
  if (!section) throw new EditError('a verificação não tem a seção "Checklist manual"');
  const pattern = new RegExp(`^- \\[( |x|X)\\] \\*\\*${id}:\\*\\*`);
  const fenced = fencedLines(lines);
  const index = lines.findIndex((line, i) => i > section.start && i < section.end && !fenced.has(i) && pattern.test(line));
  if (index < 0) throw new EditError(`o item ${id} não está na checklist`);
  lines[index] = lines[index].replace(/^- \[( |x|X)\]/, checked ? '- [x]' : '- [ ]');
  return lines.join('\n');
}

// --- pendências: perguntas para o dono ---

export function openQuestions(pendencias) {
  const lines = headingLines(linesOutsideFences(pendencias), 2, 'Para o dono') ?? [];
  const raw = pendencias.split(/\r?\n/);
  return topLevelItems(lines)
    .filter((block) => /^- \[ \]/.test(block.first.text))
    .map((block, index) => ({
      index,
      line: block.first.number,
      // A última linha do item no arquivo: a página do quadro põe a pergunta, com o lugar da
      // resposta, no lugar dessas linhas.
      last: blockEnd(raw, block.first.number - 1, raw.length),
      // Sem o marcador "Resposta: <...>" do modelo: ele é o lugar da resposta, não a pergunta.
      text: block.text
        .replace(/^- \[ \]\s*/, '')
        .replace(/^\s*Resposta:\s*<[^>]*>\s*$/gm, '')
        .trim(),
    }));
}

export function answerQuestion(pendencias, index, answer, date) {
  const question = openQuestions(pendencias)[index];
  if (!question) throw new EditError('essa pergunta não está mais em aberto');
  if (!answer.trim()) throw new EditError('a resposta está vazia');
  const lines = pendencias.split(/\r?\n/);
  const start = question.line - 1;
  const end = blockEnd(lines, start, lines.length);
  const reply = `  Resposta: ${answer.trim().replace(/\s*\n\s*/g, ' ')} (dita na página do quadro, ${date})`;
  lines[start] = lines[start].replace(/^- \[ \]/, '- [x]');
  const placeholder = lines.slice(start + 1, end).findIndex((line) => /^\s+Resposta:\s*(<.*>)?\s*$/.test(line));
  if (placeholder >= 0) lines[start + 1 + placeholder] = reply;
  else lines.splice(end, 0, reply);
  return lines.join('\n');
}

// --- pendências: pedidos do dono para o agente ---

// Um item novo em *Para o agente*: um M que falhou, uma mudança no plano, uma inferência
// corrigida, uma emenda recusada. Item aberto ali devolve o card ao agente. Sem pendencias.md,
// ele nasce com as duas seções.
export function addAgentRequest(pendencias, request, { title, date }) {
  const text = request.trim().replace(/\s*\n\s*/g, ' ');
  if (!text) throw new EditError('o pedido está vazio');
  const item = `- [ ] ${text} (dito na página do quadro, ${date})`;
  if (pendencias === null) return `# Pendências: ${title}\n\n## Para o dono\n\n## Para o agente\n\n${item}\n`;
  const lines = pendencias.replace(/\r\n/g, '\n').replace(/\n*$/, '').split('\n');
  const section = sectionRange(lines, 'Para o agente');
  if (!section) return `${lines.join('\n')}\n\n## Para o agente\n\n${item}\n`;
  let end = section.end;
  while (end > section.start + 1 && lines[end - 1].trim() === '') end--;
  const insert = end === section.start + 1 ? ['', item] : [item];
  lines.splice(end, 0, ...insert);
  return `${lines.join('\n')}\n`;
}

// --- linhas ---

// Os itens de primeiro nível de uma seção que casam com `pattern`, com o fim de cada um.
function itemsIn(lines, section, pattern) {
  const items = [];
  for (let index = section.start + 1; index < section.end; index++) {
    const match = pattern.exec(lines[index]);
    if (match) items.push({ id: match[1], start: index, end: blockEnd(lines, index, section.end) });
  }
  return items;
}

// Onde termina o item que começa em `start`: antes do próximo item, título ou fim, sem as
// linhas em branco do final.
function blockEnd(lines, start, limit) {
  let end = start + 1;
  while (end < limit && !/^- /.test(lines[end]) && !/^#/.test(lines[end])) end++;
  while (end > start + 1 && lines[end - 1].trim() === '') end--;
  return end;
}

// Os números das linhas dentro de blocos de código, inclusive as cercas.
function fencedLines(lines) {
  const fenced = new Set();
  let fence = null;
  lines.forEach((line, index) => {
    const marker = /^\s*(`{3,})/.exec(line)?.[1];
    if (marker && (fence === null || marker.length >= fence.length)) {
      fence = fence === null ? marker : null;
      fenced.add(index);
    } else if (fence !== null) {
      fenced.add(index);
    }
  });
  return fenced;
}

// Começo e fim (exclusivo) de uma seção `##`, ignorando o que está em blocos de código.
function sectionRange(lines, title) {
  const wanted = normalize(title);
  const fenced = fencedLines(lines);
  let start = -1;
  for (let index = 0; index < lines.length; index++) {
    if (fenced.has(index) || !/^## /.test(lines[index])) continue;
    if (start >= 0) return { start, end: index };
    if (normalize(lines[index].slice(3)).startsWith(wanted)) start = index;
  }
  return start >= 0 ? { start, end: lines.length } : null;
}

export function today() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

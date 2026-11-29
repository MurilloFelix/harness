import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { findCard, locateSlice, openProject } from './board.js';
import {
  addAgentRequest,
  answerQuestion,
  approveAmendment,
  approvePlan,
  EditError,
  ideaCard,
  OWNER_COLUMNS,
  setCardColumn,
  setChecklistItem,
  slugify,
  today,
} from './edits.js';
import { readEpics } from './epics.js';
import { readSlice } from './slice.js';

// O que o dono decide, gravado no arquivo certo do jeito que ele mesmo escreveria. Não
// commita: como qualquer edição do dono, quem commita é o tech lead no ciclo seguinte.
//
// `expect` (opcional) é a versão do arquivo que quem pediu viu (`fileVersion`): se o arquivo
// mudou desde então, nada é gravado.

export function fileVersion(text) {
  return crypto.createHash('sha256').update(text ?? '').digest('hex').slice(0, 12);
}

export function performAction(dir, action, { date = today() } = {}) {
  const project = openProject(dir);
  if (action.type === 'vision') return saveVision(project, action, date);
  if (action.type === 'new-idea') return newIdea(project, action, date);
  const card = findCard(project, Number(action.id));
  const handler = HANDLERS[action.type];
  if (!handler) throw new EditError(`ação desconhecida: ${action.type}`);
  return handler(project, card, action, date);
}

const HANDLERS = {
  move(project, card, { column, expect }) {
    const slice = locateSlice(project, card);
    if (slice.branch) throw new EditError(`#${card.id} já tem branch (${slice.branch}): a coluna dele é calculada pela fatia`);
    if (!OWNER_COLUMNS.includes(column)) throw new EditError(`coluna "${column}" não é do dono (use ${OWNER_COLUMNS.join(', ')})`);
    const file = path.join(project.root, card.cardFile);
    write(file, setCardColumn(read(file, expect), column));
    return { file, message: `#${card.id} movido para ${column}` };
  },

  'approve-plan'(project, card, { expect }, date) {
    const { file, state } = sliceFile(project, card, 'plan.md');
    const verdict = state.lastCritique?.verdict;
    if (verdict !== 'aprovado' && verdict !== 'aprovado-com-ressalvas') {
      throw new EditError(`o plano de #${card.id} ainda não tem uma crítica aprovada: ele chega para você depois do plan-critic`);
    }
    write(file, approvePlan(read(file, expect), date));
    return { file, message: `plano de #${card.id} aprovado em ${date}; daqui em diante ele está congelado (mudança só por emenda)` };
  },

  'approve-amendment'(project, card, { amendment, expect }, date) {
    const owner = project.params.owner;
    if (!owner) throw new EditError('o harness.yml não diz quem é o dono (owner): preencha antes de aprovar uma emenda');
    const { file } = sliceFile(project, card, 'plan.md');
    write(file, approveAmendment(read(file, expect), amendment, owner, date));
    return { file, message: `emenda ${amendment} de #${card.id} aprovada por ${owner}` };
  },

  checklist(project, card, { item, checked, expect }) {
    const { file, state } = sliceFile(project, card, null);
    const last = state.lastVerification;
    if (!last) throw new EditError(`#${card.id} ainda não tem verificação`);
    if (last.result !== 'aprovado') throw new EditError(`a última verificação de #${card.id} não está APROVADO: a checklist é marcada na rodada aprovada`);
    const target = path.join(path.dirname(file), last.file);
    write(target, setChecklistItem(read(target, expect), item, Boolean(checked)));
    return { file: target, message: `${item} de #${card.id} ${checked ? 'marcado' : 'desmarcado'}` };
  },

  answer(project, card, { index, answer, expect }, date) {
    const { file } = sliceFile(project, card, 'pendencias.md');
    write(file, answerQuestion(read(file, expect), Number(index), String(answer ?? ''), date));
    return { file, message: `pergunta respondida em #${card.id}` };
  },

  // "Falhou", "pedir mudança", "corrigir inferência", "recusar emenda": tudo vira um pedido em
  // Para o agente. O pendencias.md nasce se ainda não existe.
  request(project, card, { text, expect }, date) {
    const { file } = sliceFile(project, card, null);
    const target = path.join(path.dirname(file), 'pendencias.md');
    const current = fs.existsSync(target) ? read(target, expect) : null;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    write(target, addAgentRequest(current, String(text ?? ''), { title: `${card.id} ${card.titulo}`, date }));
    return { file: target, message: `pedido registrado para o agente em #${card.id}` };
  },
};

// Uma ideia nova vira card em Ideias, no checkout principal (card só nasce na integração), com
// o maior id + 1. `wx` não deixa sobrescrever um arquivo que tenha aparecido no meio tempo.
function newIdea(project, { title, epic, text }, date) {
  const slug = typeof epic === 'string' && epic.trim() ? epic.trim() : null;
  if (slug && !readEpics(project.root).some((candidate) => candidate.slug === slug)) {
    throw new EditError(`o épico "${slug}" não existe em docs/board/epics`);
  }
  const id = Math.max(0, ...project.cards.map((card) => card.id)) + 1;
  const content = ideaCard({ id, title, epic: slug, text, date });
  const dir = path.join(project.root, 'docs', 'board', 'cards');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${id}-${slugify(title)}.md`);
  try {
    fs.writeFileSync(file, content, { flag: 'wx' });
  } catch (error) {
    if (error.code === 'EEXIST') throw new EditError(`já existe um card #${id}: recarregue e tente de novo`);
    throw error;
  }
  return { file, id, message: `ideia #${id} anotada em Ideias` };
}

// A visão é do projeto, não de um card: fica no checkout principal, na integração, como o
// quadro. Cada gravação deixa uma linha em *Mudanças* (a que o dono escreveu, ou uma genérica).
export const VISION_FILE = 'docs/vision.md';

function saveVision(project, { text, change, expect }, date) {
  if (typeof text !== 'string' || !text.trim()) throw new EditError('a visão está vazia');
  const file = path.join(project.root, VISION_FILE);
  const exists = fs.existsSync(file);
  if (exists) read(file, expect);
  else if (expect) throw new EditError('a visão foi apagada desde que você abriu: recarregue');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  write(file, withChange(text, (change ?? '').trim() || (exists ? 'editada na página do quadro' : 'visão criada'), date));
  return { file, message: exists ? 'visão atualizada' : 'visão criada' };
}

// Acrescenta "- data: o que mudou." no fim da seção Mudanças, se ela existir.
export function withChange(text, change, date) {
  const lines = text.replace(/\r\n/g, '\n').replace(/\n*$/, '\n').split('\n');
  const start = lines.findIndex((line) => /^## Mudanças\s*$/.test(line));
  if (start < 0) return lines.join('\n');
  // A linha de exemplo do modelo sai quando entra a primeira de verdade.
  const example = lines.findIndex((line, index) => index > start && /^- AAAA-MM-DD:/.test(line));
  if (example >= 0) lines.splice(example, 1);
  let end = lines.findIndex((line, index) => index > start && /^## /.test(line));
  if (end < 0) end = lines.length;
  while (end > start + 1 && lines[end - 1].trim() === '') end--;
  const entry = `- ${date}: ${change.replace(/\.$/, '')}.`;
  // Seção vazia: uma linha em branco depois do título, como no resto do arquivo.
  if (end === start + 1) lines.splice(end, 0, '', entry);
  else lines.splice(end, 0, entry);
  return lines.join('\n').replace(/\n*$/, '\n');
}

// O arquivo da fatia no worktree: é ali que o dono edita, e o tech lead commita depois.
function sliceFile(project, card, name) {
  const slice = locateSlice(project, card);
  if (!slice.branch) throw new EditError(`#${card.id} ainda não tem branch de fatia`);
  if (!slice.worktree) throw new EditError(`a fatia de #${card.id} não tem worktree nesta máquina: edite pela branch ${slice.branch}`);
  const dir = path.join(slice.worktree, 'docs', 'plans', card.base);
  const file = path.join(dir, name ?? 'plan.md');
  if (name && !fs.existsSync(file)) throw new EditError(`a fatia de #${card.id} não tem ${name}`);
  return { file, state: readSlice(slice.source) };
}

function read(file, expect) {
  const text = fs.readFileSync(file, 'utf8');
  if (expect && fileVersion(text) !== expect) {
    throw new EditError('o arquivo mudou desde que você abriu (talvez o agente esteja mexendo nele): recarregue e tente de novo');
  }
  return text;
}

function write(file, text) {
  fs.writeFileSync(file, text);
}

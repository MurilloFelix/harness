import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { findCard, locateSlice, openProject } from './board.js';
import {
  answerQuestion,
  approveAmendment,
  approvePlan,
  EditError,
  OWNER_COLUMNS,
  setCardColumn,
  setChecklistItem,
  today,
} from './edits.js';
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
};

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

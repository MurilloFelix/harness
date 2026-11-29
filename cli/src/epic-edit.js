import { parseFrontMatter } from './frontmatter.js';
import { headingLines, linesOutsideFences, topLevelItems } from './markdown.js';
import { requirementIds } from './epics.js';

// As regras de mudar um épico que já tem cards (/edit-epic), conferidas contra o último commit:
// o que está em andamento ou feito não muda, o que foi entregue não some da história do épico e
// um épico concluído não muda (escopo novo vira épico novo).

const PROTECTED = { feito: 'feito', descartado: 'descartado' };

function same(a, b) {
  return (a ?? '').replace(/\r\n/g, '\n').trimEnd() === (b ?? '').replace(/\r\n/g, '\n').trimEnd();
}

function cardData(text) {
  if (text === null || text === undefined) return null;
  const { data } = parseFrontMatter(text);
  return { epico: data.epico ?? null, coluna: data.coluna ?? null, cobre: (data.cobre ?? []).map(String) };
}

// O texto de cada requisito, para avisar quando um requisito entregue mudou de sentido.
function requirementTexts(text) {
  const lines = headingLines(linesOutsideFences(text ?? ''), 2, 'Requisitos') ?? [];
  const texts = new Map();
  for (const block of topLevelItems(lines)) {
    const match = /^- \*\*(R\d+):\*\*\s*([\s\S]*)$/.exec(block.text);
    if (match) texts.set(match[1], match[2].replace(/\s+/g, ' ').trim());
  }
  return texts;
}

const number = (id) => Number(id.slice(1));

// before/after: o texto do épico no último commit e agora (null se não existe).
// cards: { id, before, after, branch } com o texto de cada card nos dois momentos.
export function checkEpicEdit({ slug, before, after, cards }) {
  const errors = [];
  const warnings = [];
  if (before === null) return { errors, warnings: ['épico novo: não há o que comparar com o último commit'] };
  if (after === null) return { errors: ['o épico foi apagado: épico não se apaga (o que não vale mais vira uma linha em Mudanças)'], warnings };

  const mine = cards
    .map((card) => ({ ...card, old: cardData(card.before), now: cardData(card.after) }))
    .filter((card) => card.old?.epico === slug || card.now?.epico === slug);
  const protectedReason = (card) => (card.branch ? 'em andamento (tem branch)' : PROTECTED[card.old?.coluna] ?? null);

  // Épico concluído: todos os cards (fora os descartados) feitos no último commit.
  const lived = mine.filter((card) => card.old && card.old.epico === slug && card.old.coluna !== 'descartado');
  if (lived.length > 0 && lived.every((card) => card.old.coluna === 'feito') && !same(before, after)) {
    errors.push('o épico está concluído (todos os cards feitos): ele não muda. Escopo novo vira um épico novo, que cita este');
  }

  for (const card of mine) {
    if (card.before !== null && card.after === null) {
      errors.push(`#${card.id} foi apagado: card não se apaga; para tirar do épico, use coluna: descartado`);
      continue;
    }
    if (card.before === null) continue;
    const reason = protectedReason(card);
    if (reason && !same(card.before, card.after)) errors.push(`#${card.id} está ${reason}: o arquivo dele não muda`);
    else if (!reason && card.old.coluna === 'start' && !same(card.before, card.after)) {
      warnings.push(`#${card.id} estava em Start (liberado pelo dono): confirme a mudança com ele`);
    }
  }

  const oldIds = requirementIds(before);
  const newIds = new Set(requirementIds(after));
  const oldTexts = requirementTexts(before);
  const newTexts = requirementTexts(after);
  for (const card of mine) {
    const reason = card.before !== null && protectedReason(card);
    if (!reason || card.old.coluna === 'descartado') continue;
    for (const id of card.old.cobre) {
      if (!newIds.has(id)) errors.push(`${id} é coberto pelo #${card.id} (${reason}): o requisito não sai do épico`);
      else if (oldTexts.has(id) && oldTexts.get(id) !== newTexts.get(id)) {
        warnings.push(`${id} mudou de texto e é coberto pelo #${card.id} (${reason}): o que foi entregue continua valendo?`);
      }
    }
  }

  // Requisito novo continua a numeração: um id abaixo do maior de antes que não existia é reuso.
  const highest = Math.max(0, ...oldIds.map(number));
  for (const id of newIds) {
    if (!oldIds.includes(id) && number(id) <= highest) errors.push(`${id} é novo, mas a numeração já passou dele: requisito novo continua de R${highest + 1}`);
  }

  // O que foi entregue fica na história do épico: quem mexe no texto cita os cards feitos.
  const cited = new Set([...after.matchAll(/#(\d+)\b/g)].map((match) => Number(match[1])));
  for (const card of same(before, after) ? [] : mine) {
    if (card.old?.coluna === 'feito' && card.old.epico === slug && !cited.has(card.id)) {
      errors.push(`#${card.id} (feito) não é citado no épico: o que foi entregue continua na história dele (em Cards, com "(feito)")`);
    }
  }

  if (!same(before, after)) {
    const changes = headingLines(linesOutsideFences(after), 2, 'Mudanças') ?? [];
    const oldChanges = headingLines(linesOutsideFences(before), 2, 'Mudanças') ?? [];
    const entries = (lines) => lines.filter(({ text }) => /^- \d{4}-\d{2}-\d{2}:/.test(text)).length;
    if (entries(changes) <= entries(oldChanges)) warnings.push('o épico mudou sem uma linha nova em "## Mudanças" (- AAAA-MM-DD: o que mudou e por quê)');
  }
  return { errors, warnings };
}

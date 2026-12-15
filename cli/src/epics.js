import fs from 'node:fs';
import path from 'node:path';
import { parseFrontMatter } from './frontmatter.js';
import { layoutOf } from './layout.js';
import { ticketId } from './ticket.js';
import { headingLines, linesOutsideFences, topLevelItems } from './markdown.js';

export const EPIC_STATUSES = ['rascunho', 'refinado', 'quebrado'];

const REQUIRED_SECTIONS = [
  'Objetivo',
  'Contexto',
  'Escopo',
  'Requisitos',
  'Pronto quando',
  'Riscos',
  'Inferências',
  'Decisões do dono',
  'Em aberto',
  'Cards',
];

const TEMPLATE_MARKERS = [
  '<título>',
  '<slug',
  '<o que entra>',
  '<o que não entra',
  '<o que o dono consegue fazer',
  '<o que pode dar errado>',
  '<o que foi assumido>',
  '<pergunta resumida>',
];

export function readEpics(root) {
  const relative = layoutOf(root).epics;
  const dir = path.join(root, relative);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.md') && !name.startsWith('_'))
    .map((name) => {
      const text = fs.readFileSync(path.join(dir, name), 'utf8');
      const { data } = parseFrontMatter(text);
      const slug = name.slice(0, -'.md'.length);
      return {
        slug,
        titulo: data.titulo ?? slug,
        status: data.status ?? null,
        ticket: ticketId(data.ticket),
        file: path.join(dir, name),
        relativePath: `${relative}/${name}`,
        text,
        requirements: requirementIds(text),
      };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

// Concluído: tem cards e todos estão feitos (descartados não contam), como na página de épicos.
export function epicDone(epic, cards) {
  const own = cards.filter((card) => card.epico === epic.slug && card.column !== 'descartado');
  return own.length > 0 && own.every((card) => card.column === 'feito');
}

export function requirementIds(text) {
  const lines = headingLines(linesOutsideFences(text), 2, 'Requisitos') ?? [];
  return lines.map(({ text: line }) => /^- \*\*(R\d+):\*\*/.exec(line)?.[1]).filter(Boolean);
}

// Confere a forma do épico pelo `.harness/board/_epic.md` e, quebrado, a cobertura dos requisitos
// pelos cards (`cobre`). O rascunho só ganha avisos: ele ainda está sendo escrito.
export function checkEpic(epic, cards) {
  const errors = [];
  const warnings = [];
  const { data } = parseFrontMatter(epic.text);
  if (data.slug && data.slug !== epic.slug) warnings.push(`"slug" (${data.slug}) diferente do nome do arquivo (${epic.slug})`);
  if (epic.status === null) {
    warnings.push('épico sem "status" (formato antigo, de antes dos requisitos): ganha os requisitos e o status antes do /breakdown');
    return { errors, warnings };
  }
  if (!EPIC_STATUSES.includes(epic.status)) {
    errors.push(`"status" inválido: ${epic.status} (use ${EPIC_STATUSES.join(', ')})`);
    return { errors, warnings };
  }
  const problems = epic.status === 'rascunho' ? warnings : errors;
  const lines = linesOutsideFences(epic.text);

  for (const title of REQUIRED_SECTIONS) {
    if (!headingLines(lines, 2, title)) problems.push(`falta a seção "## ${title}"`);
  }
  for (const { text, number } of lines) {
    const marker = TEMPLATE_MARKERS.find((candidate) => text.includes(candidate));
    if (marker) problems.push(`linha ${number}: marcador do modelo sem preencher (${marker})`);
  }
  checkRequirements(epic.requirements, problems);
  checkInferences(headingLines(lines, 2, 'Inferências'), problems);
  if (epic.status === 'quebrado') checkCoverage(epic, cards, errors, warnings);
  return { errors, warnings };
}

function checkRequirements(ids, problems) {
  if (ids.length === 0) problems.push('"Requisitos" sem nenhum requisito com id (- **R1:** ...)');
  const seen = new Set();
  for (const id of ids) {
    if (seen.has(id)) problems.push(`${id}: id repetido`);
    seen.add(id);
  }
}

function checkInferences(lines, problems) {
  for (const block of topLevelItems(lines ?? [])) {
    const id = /^- \*\*(INF\d+):\*\*/.exec(block.first.text)?.[1];
    if (!id) continue;
    if (!/Base:\s*\S/.test(block.text)) problems.push(`${id}: falta "Base:", de onde veio a suposição`);
    if (!/Se estiver errado:\s*\S/.test(block.text)) problems.push(`${id}: falta "Se estiver errado:"`);
  }
}

function checkCoverage(epic, cards, errors, warnings) {
  const own = cards.filter((card) => card.epico === epic.slug && card.coluna !== 'descartado');
  if (own.length === 0) {
    errors.push('épico quebrado sem nenhum card com "epico: ' + epic.slug + '"');
    return;
  }
  const known = new Set(epic.requirements);
  const covered = new Set();
  for (const card of own) {
    for (const id of card.cobre) {
      if (known.has(id)) covered.add(id);
      else errors.push(`#${card.id} cobre ${id}, que não existe no épico`);
    }
  }
  for (const id of epic.requirements) {
    if (!covered.has(id)) errors.push(`${id} não é coberto por nenhum card (campo "cobre")`);
  }
  const listed = headingLines(linesOutsideFences(epic.text), 2, 'Cards') ?? [];
  const mentioned = new Set(listed.flatMap(({ text }) => [...text.matchAll(/#(\d+)/g)].map((match) => Number(match[1]))));
  for (const card of own) {
    if (!mentioned.has(card.id)) warnings.push(`#${card.id} é do épico, mas não está na seção "Cards"`);
  }
}

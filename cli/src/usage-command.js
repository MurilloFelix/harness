import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findCard, locateSlice, openProject } from './board.js';
import { today } from './edits.js';
import { addUsageRow, compareUsage, countContinuations, formatCount, formatDuration, parseCount, parseDuration, parseUsage, summarizeUsage, USAGE_FILE } from './usage.js';

// harness usage                 o consumo de cada fatia e a média, para comparar
// harness usage <card>          as chamadas de uma fatia e os totais
// harness usage <card> --add <papel> --tokens N [--tools N] [--duration 3m10s] [--file critique-r1.md] [--agent <id>]
export function usage(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      repo: { type: 'string', default: process.cwd() },
      json: { type: 'boolean', default: false },
      add: { type: 'string' },
      tokens: { type: 'string' },
      tools: { type: 'string' },
      duration: { type: 'string' },
      file: { type: 'string' },
      agent: { type: 'string' },
    },
  });
  const project = openProject(values.repo);
  if (positionals.length > 1 || (positionals[0] && !/^\d+$/.test(positionals[0]))) {
    throw new Error('uso: harness usage [card] [--add <papel> --tokens N --tools N --duration 3m10s --file <arquivo> --agent <id>]');
  }
  if (values.add !== undefined) {
    if (!positionals[0]) throw new Error('diga o card: harness usage <card> --add <papel> --tokens N');
    return addRow(project, findCard(project, Number(positionals[0])), values);
  }
  if (positionals[0]) return showCard(project, findCard(project, Number(positionals[0])), values.json);
  return showAll(project, values.json);
}

// Com branch, a pasta da fatia está no worktree ou na branch; depois do merge, na integração.
export function readUsage(project, card) {
  const slice = locateSlice(project, card);
  if (slice.source) return slice.source.read(USAGE_FILE);
  const file = path.join(project.root, project.layout.plans, card.base, USAGE_FILE);
  return fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
}

function addRow(project, card, values) {
  const slice = locateSlice(project, card);
  if (!slice.branch) throw new Error(`#${card.id} não tem branch: o consumo é anotado na pasta da fatia, que nasce com ela`);
  if (!slice.dir) throw new Error(`a fatia de #${card.id} não tem worktree nesta máquina (${slice.branch})`);
  const tokens = parseCount(values.tokens);
  if (tokens === null) throw new Error('diga os tokens: --tokens 48210');
  const seconds = values.duration === undefined ? null : parseDuration(values.duration);
  if (values.duration !== undefined && seconds === null) throw new Error(`duração inválida: ${values.duration} (use 190s, 3m10s ou 1h2m)`);
  const file = path.join(slice.dir, USAGE_FILE);
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const next = addUsageRow(current, {
    title: `${card.id} ${card.titulo}`,
    date: today(),
    role: values.add,
    file: values.file ?? null,
    tokens,
    tools: values.tools === undefined ? null : parseCount(values.tools),
    seconds,
    agent: values.agent?.trim() || null,
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
  const continued = values.agent ? `, do agente ${values.agent.trim()} (o harness usage conta só o que cresceu desde a chamada anterior dele)` : '';
  console.log(`Consumo anotado em ${file}: ${values.add}, ${formatCount(tokens)} tokens${continued}. Commite junto com a saída do subagente.`);
  return 0;
}

// As linhas de todas as fatias, com as continuações já descontadas: um agente continuado pode
// ter chamadas na pasta de mais de um card (o autor de uma camada do /plan-epic).
function allRows(project) {
  const byCard = new Map(project.cards.map((card) => [card.id, parseUsage(readUsage(project, card))]));
  countContinuations([...byCard.values()].flat());
  return byCard;
}

function showCard(project, card, json) {
  const rows = allRows(project).get(card.id) ?? [];
  const summary = summarizeUsage(rows);
  if (json) {
    console.log(JSON.stringify({ id: card.id, titulo: card.titulo, rows, summary }, null, 2));
    return 0;
  }
  if (rows.length === 0) {
    console.log(`#${card.id} ${card.titulo}: sem consumo anotado (o ${USAGE_FILE} da fatia não existe ou está vazio).`);
    return 0;
  }
  const lines = [`Consumo de #${card.id} ${card.titulo}`, ''];
  for (const row of rows) {
    lines.push(
      `  ${row.date.padEnd(11)} ${row.role.padEnd(18)} ${(row.file ?? '—').padEnd(20)} ${formatCount(row.tokens).padStart(10)} tokens  ${String(row.tools ?? '—').padStart(4)} ferramentas  ${formatDuration(row.seconds)}${row.context === undefined ? '' : `  (continuação; contexto ${formatCount(row.context)})`}`,
    );
  }
  lines.push('', `Total: ${summary.calls} chamada(s), ${formatCount(summary.tokens)} tokens, ${formatDuration(summary.seconds)}`);
  for (const [role, entry] of Object.entries(summary.byRole)) {
    lines.push(`  ${role.padEnd(26)} ${String(entry.calls).padStart(2)}×  ${formatCount(entry.tokens).padStart(10)} tokens`);
  }
  console.log(lines.join('\n'));
  return 0;
}

function showAll(project, json) {
  const rows = allRows(project);
  const slices = project.cards
    .map((card) => ({ id: card.id, titulo: card.titulo, summary: summarizeUsage(rows.get(card.id) ?? []) }))
    .filter((slice) => slice.summary.calls > 0);
  const comparison = compareUsage(slices);
  if (json) {
    console.log(JSON.stringify({ slices, comparison }, null, 2));
    return 0;
  }
  if (slices.length === 0) {
    console.log(`Nenhuma fatia com consumo anotado ainda. O tech lead anota cada chamada de subagente no ${USAGE_FILE} da fatia (.harness/workflow/cycle.md).`);
    return 0;
  }
  const lines = ['Consumo por fatia (tokens)', ''];
  for (const slice of slices) {
    const roles = Object.entries(slice.summary.byRole)
      .map(([role, entry]) => `${role} ${entry.calls}× ${formatCount(entry.tokens)}`)
      .join(' · ');
    lines.push(`  #${String(slice.id).padEnd(5)} ${formatCount(slice.summary.tokens).padStart(10)}  ${slice.titulo}`, `         ${roles}`);
  }
  lines.push('', `Média por fatia: ${formatCount(comparison.averageTokens)} tokens (${comparison.slices} fatia(s))`);
  for (const [role, entry] of Object.entries(comparison.byRole)) {
    lines.push(
      `  ${role.padEnd(26)} ${formatCount(entry.averageTokens).padStart(10)} por fatia (${entry.slices})  ${String(entry.averageCalls).replace('.', ',').padStart(4)} chamada(s) por fatia  ${formatCount(entry.tokensPerCall).padStart(9)} por chamada`,
    );
  }
  console.log(lines.join('\n'));
  return 0;
}

import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findCard, locateSlice, openProject } from './board.js';
import { EFFORTS } from './config.js';
import { today } from './edits.js';
import { readRuns } from './runs.js';
import { agentRun } from './transcript.js';
import { addUsageRow, compareModels, compareUsage, countContinuations, formatCount, formatDuration, parseCount, parseDuration, parseUsage, summarizeUsage, USAGE_FILE } from './usage.js';

// harness usage                 o consumo de cada fatia e a média, para comparar
// harness usage <card>          as chamadas de uma fatia e os totais
// harness usage <card> --add <papel> --tokens N [--tools N] [--duration 3m10s] [--file critique-r1.md] [--agent <id>]
// O modelo e o esforço saem da transcrição do agente; --model e --effort os dizem à mão.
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
      model: { type: 'string' },
      effort: { type: 'string' },
    },
  });
  const project = openProject(values.repo);
  if (positionals.length > 1 || (positionals[0] && !/^\d+$/.test(positionals[0]))) {
    throw new Error('uso: harness usage [card] [--add <papel> --tokens N --tools N --duration 3m10s --file <arquivo> --agent <id> --model <modelo> --effort <esforço>]');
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
  if (values.model !== undefined && !/^[\w.-]+$/.test(values.model)) throw new Error(`modelo inválido: ${values.model}`);
  if (values.effort !== undefined && !EFFORTS.includes(values.effort)) throw new Error(`esforço inválido: ${values.effort} (use ${EFFORTS.join(', ')})`);
  const ran = values.agent ? agentRun(values.agent.trim()) : null;
  const model = values.model ?? ran?.model ?? null;
  const effort = values.effort ?? ran?.effort ?? null;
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
    model,
    effort,
  });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
  const continued = values.agent ? `, do agente ${values.agent.trim()} (o harness usage conta só o que cresceu desde a chamada anterior dele)` : '';
  const how = model ? `, ${model}${effort ? ` em ${effort}` : ''}` : '';
  console.log(`Consumo anotado em ${file}: ${values.add}, ${formatCount(tokens)} tokens${how}${continued}. Commite junto com a saída do subagente.`);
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
  const runs = readRuns(project.root).filter((run) => run.card === card.id);
  if (json) {
    console.log(JSON.stringify({ id: card.id, titulo: card.titulo, rows, summary, runs }, null, 2));
    return 0;
  }
  if (rows.length === 0) {
    console.log(`#${card.id} ${card.titulo}: sem consumo anotado (o ${USAGE_FILE} da fatia não existe ou está vazio).`);
    if (runs.length > 0) console.log(runLines(runs).join('\n'));
    return 0;
  }
  const lines = [`Consumo de #${card.id} ${card.titulo}`, ''];
  for (const row of rows) {
    lines.push(
      `  ${row.date.padEnd(11)} ${row.role.padEnd(18)} ${(row.file ?? '—').padEnd(20)} ${formatCount(row.tokens).padStart(10)} tokens  ${String(row.tools ?? '—').padStart(4)} ferramentas  ${formatDuration(row.seconds)}${row.model ? `  ${row.model}${row.effort ? `/${row.effort}` : ''}` : ''}${row.context === undefined ? '' : `  (continuação; contexto ${formatCount(row.context)})`}`,
    );
  }
  lines.push('', `Total: ${summary.calls} chamada(s), ${formatCount(summary.tokens)} tokens, ${formatDuration(summary.seconds)}`);
  for (const [role, entry] of Object.entries(summary.byRole)) {
    lines.push(`  ${role.padEnd(26)} ${String(entry.calls).padStart(2)}×  ${formatCount(entry.tokens).padStart(10)} tokens`);
  }
  if (runs.length > 0) lines.push(...runLines(runs));
  console.log(lines.join('\n'));
  return 0;
}

function showAll(project, json) {
  const rows = allRows(project);
  const slices = project.cards
    .map((card) => ({ id: card.id, titulo: card.titulo, summary: summarizeUsage(rows.get(card.id) ?? []) }))
    .filter((slice) => slice.summary.calls > 0);
  const comparison = compareUsage(slices);
  const models = compareModels([...rows.values()]);
  const runs = readRuns(project.root);
  if (json) {
    console.log(JSON.stringify({ slices, comparison, models, runs }, null, 2));
    return 0;
  }
  if (slices.length === 0) {
    console.log(`Nenhuma fatia com consumo anotado ainda. O tech lead anota cada chamada de subagente no ${USAGE_FILE} da fatia (.harness/workflow/cycle.md).`);
    if (runs.length > 0) console.log(runLines(runs).join('\n'));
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
  if (models.length > 0) {
    lines.push('', 'Por modelo e esforço (média por chamada)');
    for (const entry of models) {
      const name = `${entry.model}${entry.effort ? `/${entry.effort}` : ''}`;
      lines.push(`  ${entry.role.padEnd(18)} ${name.padEnd(26)} ${formatCount(entry.tokensPerCall).padStart(9)} tokens  ${formatDuration(entry.secondsPerCall).padStart(7)}  ${entry.calls} chamada(s) em ${entry.slices} fatia(s)`);
    }
  }
  if (runs.length > 0) lines.push(...runLines(runs));
  console.log(lines.join('\n'));
  return 0;
}

// As sessões do `harness run`, por card: a sessão inteira, com os subagentes.
function runLines(runs) {
  const byCard = new Map();
  for (const run of runs) byCard.set(run.card, [...(byCard.get(run.card) ?? []), run]);
  const lines = ['', 'Sessões do harness run (tech lead e subagentes; custo de tabela da API, para comparar)'];
  for (const [card, list] of byCard) {
    const sum = (key) => list.reduce((total, run) => total + (run[key] ?? 0), 0);
    const models = [...new Set(list.flatMap((run) => Object.keys(run.models ?? {})))];
    lines.push(`  #${String(card).padEnd(5)} ${list.length} sessão(ões)  ${sum('turns')} turnos  ${formatDuration(sum('seconds'))}  US$ ${sum('cost').toFixed(2).replace('.', ',')}  ${models.join(', ')}`);
  }
  return lines;
}

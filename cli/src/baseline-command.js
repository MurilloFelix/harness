import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findCard, locateSlice, openProject } from './board.js';
import { projectFileFor } from './layout.js';
import { BASELINE_FILE, compareRuns, findShell, formatBaseline, parseBaseline, runCommand, verificationCommands } from './baseline.js';
import { today } from './edits.js';

const TAIL = 30;

function target(args, usage) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { repo: { type: 'string', default: process.cwd() }, json: { type: 'boolean', default: false }, force: { type: 'boolean', default: false } },
  });
  if (positionals.length !== 1 || !/^\d+$/.test(positionals[0])) throw new Error(usage);
  const project = openProject(values.repo);
  const card = findCard(project, Number(positionals[0]));
  const slice = locateSlice(project, card);
  if (!slice.worktree) throw new Error(`#${card.id} não tem worktree de fatia nesta máquina: o baseline roda no worktree, onde a fatia muda o código`);
  const agents = projectFileFor(project.layout, slice.worktree);
  const commands = verificationCommands(fs.existsSync(agents) ? fs.readFileSync(agents, 'utf8') : '', project.layout.workspace ? slice.repo?.name : null);
  if (commands.length === 0) throw new Error(`o ${path.basename(agents)} não tem comandos na seção Verificação (o bloco de código): preencha antes`);
  const file = path.join(slice.dir, BASELINE_FILE);
  const shell = findShell();
  if (!shell) console.error('Aviso: não achei o sh do Git; os comandos rodam no shell padrão do sistema.');
  return { values, card, slice, commands, file, shell };
}

function run(commands, cwd, shell) {
  return commands.map((command) => {
    process.stderr.write(`rodando: ${command}\n`);
    return runCommand(command, cwd, shell);
  });
}

function counts(tests) {
  if (!tests) return 'sem contagem';
  return `${tests.passed} passaram, ${tests.failed} falharam, ${tests.skipped} pulados`;
}

function tail(output) {
  const lines = output.trimEnd().split(/\r?\n/);
  return lines.slice(-TAIL).map((line) => `      ${line}`).join('\n');
}

// harness baseline <card>: antes da primeira mudança da fatia.
export function baseline(args) {
  const { values, card, slice, commands, file, shell } = target(args, 'uso: harness baseline <card> [--force]');
  if (fs.existsSync(file) && !values.force) {
    throw new Error(`a fatia de #${card.id} já tem baseline (${file}): ele é gravado uma vez, antes da primeira mudança. --force grava de novo`);
  }
  const results = run(commands, slice.worktree, shell);
  const commit = execFileSync('git', ['-C', slice.worktree, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, formatBaseline({ title: `${card.id} ${card.titulo}`, date: today(), commit, results }));
  if (values.json) {
    console.log(JSON.stringify({ file, commit, results: results.map(({ output, ...rest }) => rest) }, null, 2));
  } else {
    console.log(`Baseline de #${card.id} gravado em ${file} (commit ${commit})`);
    for (const result of results) console.log(`  ${result.exit === 0 ? 'ok    ' : 'FALHOU'}  ${result.command}  (${counts(result.tests)})`);
  }
  const failing = results.filter((result) => result.exit !== 0);
  if (failing.length > 0) {
    if (!values.json) {
      console.log('\nA Verificação já falha antes de qualquer mudança. Pare e avise: não misture o conserto disso com a fatia.');
      for (const result of failing) console.log(`  ${result.command}\n${tail(result.output)}`);
    }
    return 1;
  }
  return 0;
}

// harness regression <card>: no fim, roda os mesmos comandos e compara.
export function regression(args) {
  const { values, card, slice, commands, file, shell } = target(args, 'uso: harness regression <card>');
  if (!fs.existsSync(file)) {
    throw new Error(`a fatia de #${card.id} não tem baseline (${file}): sem ele não há com o que comparar; registre isso na verificação`);
  }
  const saved = parseBaseline(fs.readFileSync(file, 'utf8'));
  const compared = compareRuns(saved.rows, run(commands, slice.worktree, shell));
  const regressions = compared.filter((entry) => entry.problems.length > 0);
  if (values.json) {
    console.log(JSON.stringify({ baseline: { date: saved.date, commit: saved.commit }, regression: regressions.length > 0, commands: compared.map(({ output, ...rest }) => rest) }, null, 2));
    return regressions.length > 0 ? 1 : 0;
  }
  const lines = [`Regressão dos testes de #${card.id} (baseline de ${saved.date ?? '?'}, commit ${saved.commit ?? '?'})`, ''];
  for (const entry of compared) {
    const label = entry.problems.length ? 'PIOROU' : entry.status === 'novo' ? 'novo  ' : 'ok    ';
    lines.push(`  ${label}  ${entry.command}`, `          saída ${entry.before ? `${entry.before.exit} → ` : ''}${entry.exit}; ${entry.before ? `${counts(entry.before.tests)} → ` : ''}${counts(entry.tests)}`);
    for (const problem of entry.problems) lines.push(`          - ${problem}`);
    for (const warning of entry.warnings ?? []) lines.push(`          aviso: ${warning}`);
    if (entry.exit !== 0) lines.push(tail(entry.output));
  }
  lines.push('', regressions.length ? `Resultado: REGRESSÃO em ${regressions.length} comando(s).` : 'Resultado: sem regressão.');
  console.log(lines.join('\n'));
  return regressions.length > 0 ? 1 : 0;
}

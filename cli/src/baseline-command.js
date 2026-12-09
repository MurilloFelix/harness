import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { findCard, locateSlice, openProject } from './board.js';
import { projectFileFor } from './layout.js';
import { BASELINE_FILE, compareRuns, findShell, formatBaseline, parseBaseline, runCommand, verificationCommands } from './baseline.js';
import { today } from './edits.js';

const TAIL = 30;

// O que rodar: a Verificação no worktree da fatia. Card em mais de um repositório (workspace):
// uma rodada por repositório, cada uma com os comandos dele e o próprio arquivo
// (`baseline-<repo>.md`).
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
  const several = slice.parts.length > 1;
  const runs = slice.parts.map((part) => {
    const where = several ? ` em ${part.repo.name}` : '';
    if (!part.worktree) throw new Error(`#${card.id} não tem worktree de fatia${where} nesta máquina: o baseline roda no worktree, onde a fatia muda o código`);
    const agents = projectFileFor(project.layout, part.worktree);
    const commands = verificationCommands(fs.existsSync(agents) ? fs.readFileSync(agents, 'utf8') : '', project.layout.workspace ? part.repo.name : null);
    if (commands.length === 0) throw new Error(`o ${path.basename(agents)} não tem comandos na seção Verificação${where} (o bloco de código): preencha antes`);
    const file = path.join(slice.dir, several ? BASELINE_FILE.replace(/\.md$/, `-${part.repo.name}.md`) : BASELINE_FILE);
    return { name: several ? part.repo.name : null, worktree: part.worktree, commands, file };
  });
  if (runs.length === 0) throw new Error(`#${card.id} não tem worktree de fatia nesta máquina: o baseline roda no worktree, onde a fatia muda o código`);
  const shell = findShell();
  if (!shell) console.error('Aviso: não achei o sh do Git; os comandos rodam no shell padrão do sistema.');
  return { values, card, runs, shell };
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

// Um repositório só: o JSON de sempre. Mais de um: um por repositório, com o nome.
function jsonOf(reports) {
  return reports.length === 1 ? reports[0] : { repos: reports };
}

// harness baseline <card>: antes da primeira mudança da fatia.
export function baseline(args) {
  const { values, card, runs, shell } = target(args, 'uso: harness baseline <card> [--force]');
  for (const { file } of runs) {
    if (fs.existsSync(file) && !values.force) {
      throw new Error(`a fatia de #${card.id} já tem baseline (${file}): ele é gravado uma vez, antes da primeira mudança. --force grava de novo`);
    }
  }
  const reports = [];
  const failing = [];
  for (const { name, worktree, commands, file } of runs) {
    const results = run(commands, worktree, shell);
    const commit = execFileSync('git', ['-C', worktree, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, formatBaseline({ title: `${card.id} ${card.titulo}${name ? ` (${name})` : ''}`, date: today(), commit, results }));
    reports.push({ ...(name ? { repo: name } : {}), file, commit, results: results.map(({ output, ...rest }) => rest) });
    failing.push(...results.filter((result) => result.exit !== 0));
    if (!values.json) {
      console.log(`Baseline de #${card.id}${name ? ` em ${name}` : ''} gravado em ${file} (commit ${commit})`);
      for (const result of results) console.log(`  ${result.exit === 0 ? 'ok    ' : 'FALHOU'}  ${result.command}  (${counts(result.tests)})`);
    }
  }
  if (values.json) console.log(JSON.stringify(jsonOf(reports), null, 2));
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
  const { values, card, runs, shell } = target(args, 'uso: harness regression <card>');
  for (const { file } of runs) {
    if (!fs.existsSync(file)) {
      throw new Error(`a fatia de #${card.id} não tem baseline (${file}): sem ele não há com o que comparar; registre isso na verificação`);
    }
  }
  const reports = [];
  const lines = [];
  let total = 0;
  for (const { name, worktree, commands, file } of runs) {
    const saved = parseBaseline(fs.readFileSync(file, 'utf8'));
    const compared = compareRuns(saved.rows, run(commands, worktree, shell));
    const regressions = compared.filter((entry) => entry.problems.length > 0);
    total += regressions.length;
    reports.push({ ...(name ? { repo: name } : {}), baseline: { date: saved.date, commit: saved.commit }, regression: regressions.length > 0, commands: compared.map(({ output, ...rest }) => rest) });
    if (lines.length > 0) lines.push('');
    lines.push(`Regressão dos testes de #${card.id}${name ? ` em ${name}` : ''} (baseline de ${saved.date ?? '?'}, commit ${saved.commit ?? '?'})`, '');
    for (const entry of compared) {
      const label = entry.problems.length ? 'PIOROU' : entry.status === 'novo' ? 'novo  ' : 'ok    ';
      lines.push(`  ${label}  ${entry.command}`, `          saída ${entry.before ? `${entry.before.exit} → ` : ''}${entry.exit}; ${entry.before ? `${counts(entry.before.tests)} → ` : ''}${counts(entry.tests)}`);
      for (const problem of entry.problems) lines.push(`          - ${problem}`);
      for (const warning of entry.warnings ?? []) lines.push(`          aviso: ${warning}`);
      if (entry.exit !== 0) lines.push(tail(entry.output));
    }
  }
  if (values.json) {
    console.log(JSON.stringify(jsonOf(reports), null, 2));
    return total > 0 ? 1 : 0;
  }
  lines.push('', total ? `Resultado: REGRESSÃO em ${total} comando(s).` : 'Resultado: sem regressão.');
  console.log(lines.join('\n'));
  return total > 0 ? 1 : 0;
}

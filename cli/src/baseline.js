import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { section } from './markdown.js';
import { countTests } from './test-count.js';

// O baseline da fatia: os comandos da **Verificação** do .harness/project.md rodados antes de qualquer
// mudança, com o código de saída e a contagem de testes de cada um. No fim, a regressão roda os
// mesmos comandos e acusa só o que piorou: menos testes passando, mais falhando, ou um comando
// que passava e agora falha. Teste novo, comando novo e saída diferente não são regressão.

export const BASELINE_FILE = 'baseline.md';

// Os comandos do primeiro bloco de código da seção Verificação. Linha com `\` no fim continua
// na próxima; comentário, linha vazia e marcador do modelo (`<...>`) ficam de fora.
// No workspace, a Verificação tem uma subseção por repositório (`### app`); o bloco do
// repositório da fatia vale, e sem subseção dele, o primeiro bloco da seção.
export function verificationCommands(agents, repo = null) {
  const body = section(agents ?? '', 'Verificação');
  if (!body) return [];
  const block = /```[^\n]*\n([\s\S]*?)```/.exec((repo && repoSection(body, repo)) || body);
  if (!block) return [];
  const commands = [];
  let pending = '';
  for (const raw of block[1].split(/\r?\n/)) {
    const line = raw.trim();
    if (pending) {
      pending += ` ${line.replace(/\\$/, '').trim()}`;
      if (!line.endsWith('\\')) {
        commands.push(pending);
        pending = '';
      }
      continue;
    }
    if (!line || line.startsWith('#') || /<[^>]+>/.test(line)) continue;
    if (line.endsWith('\\')) pending = line.replace(/\\$/, '').trim();
    else commands.push(line);
  }
  if (pending) commands.push(pending);
  return commands;
}

function repoSection(body, repo) {
  const lines = body.split(/\r?\n/);
  const name = (line) => line.replace(/^###\s+/, '').replace(/`/g, '').trim();
  const start = lines.findIndex((line) => /^###\s/.test(line) && name(line) === repo);
  if (start < 0) return null;
  const end = lines.findIndex((line, index) => index > start && /^###?\s/.test(line));
  return lines.slice(start + 1, end < 0 ? undefined : end).join('\n');
}

// O bloco é `sh`: no Windows, o sh que vem com o Git, para `VAR=x comando` e `&&` valerem igual.
export function findShell() {
  if (process.platform !== 'win32') return { file: '/bin/sh', args: ['-c'] };
  try {
    const exec = execFileSync('git', ['--exec-path'], { encoding: 'utf8' }).trim();
    const root = path.resolve(exec, '..', '..', '..');
    for (const candidate of [path.join(root, 'bin', 'sh.exe'), path.join(root, 'usr', 'bin', 'sh.exe')]) {
      if (fs.existsSync(candidate)) return { file: candidate, args: ['-c'] };
    }
  } catch {
    // sem git: cai no cmd
  }
  return null;
}

export function runCommand(command, cwd, shell = findShell()) {
  const started = Date.now();
  const options = { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: process.env };
  const result = shell ? spawnSync(shell.file, [...shell.args, command], options) : spawnSync(command, { ...options, shell: true });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  return {
    command,
    exit: result.status ?? (result.error ? 127 : 1),
    seconds: Math.round((Date.now() - started) / 1000),
    tests: countTests(output),
    output,
  };
}

const cell = (value) => (value === null || value === undefined ? '—' : String(value));

export function formatBaseline({ title, date, commit, results }) {
  return [
    `# Baseline dos testes: ${title}`,
    '',
    `Gravado por \`harness baseline\` em ${date}, no commit ${commit}, antes de qualquer mudança da fatia. No fim, \`harness regression\` roda os mesmos comandos e compara: só acusa o que piorou. Não edite.`,
    '',
    '| # | Comando | Saída | Passaram | Falharam | Pulados | Total |',
    '|---|---|---|---|---|---|---|',
    ...results.map(
      (result, index) =>
        `| ${index + 1} | \`${result.command.replace(/\|/g, '\\|')}\` | ${result.exit} | ${cell(result.tests?.passed)} | ${cell(result.tests?.failed)} | ${cell(result.tests?.skipped)} | ${cell(result.tests?.total)} |`,
    ),
    '',
  ].join('\n');
}

export function parseBaseline(text) {
  const rows = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const match = /^\|\s*\d+\s*\|\s*`(.*)`\s*\|\s*(-?\d+)\s*\|(.*)\|\s*$/.exec(line);
    if (!match) continue;
    const numbers = match[3].split('|').map((value) => (/^\s*\d+\s*$/.test(value) ? Number(value) : null));
    const [passed, failed, skipped, total] = numbers;
    rows.push({
      command: match[1].replace(/\\\|/g, '|'),
      exit: Number(match[2]),
      tests: passed === null && failed === null ? null : { passed: passed ?? 0, failed: failed ?? 0, skipped: skipped ?? 0, total: total ?? 0 },
    });
  }
  const meta = /em (\d{4}-\d{2}-\d{2}), no commit (\S+?),/.exec(String(text ?? ''));
  return { date: meta?.[1] ?? null, commit: meta?.[2] ?? null, rows };
}

const squash = (command) => command.replace(/\s+/g, ' ').trim();

// Cada comando de agora contra o mesmo comando no baseline.
export function compareRuns(baseline, current) {
  const byCommand = new Map(baseline.map((row) => [squash(row.command), row]));
  return current.map((now) => {
    const before = byCommand.get(squash(now.command));
    if (!before) return { ...now, status: now.exit === 0 ? 'novo' : 'falha-nova', problems: now.exit === 0 ? [] : ['comando novo, que falha'] };
    const problems = [];
    const warnings = [];
    if (before.exit === 0 && now.exit !== 0) problems.push('passava e agora falha');
    if (before.tests && now.tests) {
      if (now.tests.passed < before.tests.passed) problems.push(`${before.tests.passed - now.tests.passed} teste(s) a menos passando (${before.tests.passed} → ${now.tests.passed})`);
      if (now.tests.failed > before.tests.failed) problems.push(`${now.tests.failed - before.tests.failed} falha(s) a mais (${before.tests.failed} → ${now.tests.failed})`);
      if (now.tests.skipped > before.tests.skipped) warnings.push(`${now.tests.skipped - before.tests.skipped} teste(s) a mais pulado(s) (${before.tests.skipped} → ${now.tests.skipped})`);
    } else if (before.tests && !now.tests && now.exit === 0) {
      warnings.push('o resumo dos testes sumiu da saída: confira se eles ainda rodam');
    }
    if (before.exit !== 0 && now.exit !== 0) warnings.push('já falhava no baseline');
    return { ...now, before, status: problems.length ? 'regressao' : 'ok', problems, warnings };
  });
}

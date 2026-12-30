import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// As sessões do `harness run`, uma linha JSON por sessão em `~/.harness/runs.jsonl`: o tech lead não
// se anota no `usage.md`, e o worktree da fatia pode nem existir mais quando a sessão termina. Os
// números são da sessão inteira, com os subagentes, e contam o contexto relido a cada turno: não se
// somam com os do `usage.md`. O custo é o de tabela da API, que serve para comparar.
export function runsFile() {
  return path.join(process.env.HARNESS_HOME ?? path.join(os.homedir(), '.harness'), 'runs.jsonl');
}

export function runEntry({ project, card, effort = null, result, at = new Date().toISOString() }) {
  const models = Object.fromEntries(
    Object.entries(result.modelUsage ?? {}).map(([name, usage]) => [
      name,
      { tokens: (usage.inputTokens ?? 0) + (usage.cacheReadInputTokens ?? 0) + (usage.cacheCreationInputTokens ?? 0) + (usage.outputTokens ?? 0), cost: usage.costUSD ?? null },
    ]),
  );
  return { at, project, card, effort, turns: result.num_turns ?? null, seconds: Math.round((result.duration_ms ?? 0) / 1000), cost: result.total_cost_usd ?? null, models };
}

export function recordRun(entry, file = runsFile()) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(entry)}\n`);
}

export function readRuns(project, file = runsFile()) {
  let text;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  return text.split('\n').flatMap((line) => {
    try {
      const entry = JSON.parse(line);
      return entry.project === project ? [entry] : [];
    } catch {
      return [];
    }
  });
}

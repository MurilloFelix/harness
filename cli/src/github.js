import { execFileSync } from 'node:child_process';

const FIELDS = 'number,title,state,headRefName,baseRefName,url,statusCheckRollup';

// Lista os PRs com o `gh`. Devolve `null` quando o `gh` não existe, não tem login ou o
// repositório não tem remoto no GitHub: aí o estado dos PRs fica "não conferido".
export function listPullRequests(dir) {
  try {
    const output = execFileSync('gh', ['pr', 'list', '--state', 'all', '--limit', '300', '--json', FIELDS], {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return JSON.parse(output);
  } catch {
    return null;
  }
}

// O PR mais recente de cada branch: se um foi fechado e outro aberto depois, vale o novo.
export function latestByBranch(pullRequests) {
  const map = new Map();
  for (const pr of pullRequests) {
    const current = map.get(pr.headRefName);
    if (!current || pr.number > current.number) map.set(pr.headRefName, pr);
  }
  return map;
}

// O resumo dos checks do PR: 'falhou' se algum falhou, 'rodando' se algum ainda roda, 'ok'
// se todos passaram (ou foram pulados) e null sem nenhum check.
export function ciSummary(rollup) {
  if (!Array.isArray(rollup) || rollup.length === 0) return null;
  const states = rollup.map((check) => String(check.conclusion || check.state || check.status || '').toUpperCase());
  if (states.some((state) => ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE'].includes(state))) return 'falhou';
  if (states.some((state) => ['', 'PENDING', 'EXPECTED', 'QUEUED', 'IN_PROGRESS', 'WAITING', 'REQUESTED'].includes(state))) return 'rodando';
  return 'ok';
}

// O que a página mostra do PR de um card.
export function prSummary(pr) {
  if (!pr) return null;
  return { number: pr.number, url: pr.url, state: pr.state, ci: ciSummary(pr.statusCheckRollup) };
}

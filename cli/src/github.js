import { execFile, execFileSync } from 'node:child_process';

const FIELDS = 'number,title,state,headRefName,baseRefName,url,statusCheckRollup';
const ARGS = ['pr', 'list', '--state', 'all', '--limit', '300', '--json', FIELDS];

// Lista os PRs com o `gh`. Devolve `null` quando o `gh` não existe, não tem login ou o
// repositório não tem remoto no GitHub: aí o estado dos PRs fica "não conferido".
export function listPullRequests(dir) {
  try {
    const output = execFileSync('gh', ARGS, {
      cwd: dir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return JSON.parse(output);
  } catch {
    return null;
  }
}

// O mesmo, sem parar o processo enquanto o `gh` vai à rede: para o servidor do quadro, que
// continua respondendo enquanto isso.
export function listPullRequestsAsync(dir) {
  return new Promise((resolve) => {
    execFile('gh', ARGS, { cwd: dir, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, windowsHide: true }, (error, output) => {
      if (error) return resolve(null);
      try {
        resolve(JSON.parse(output));
      } catch {
        resolve(null);
      }
    });
  });
}

// O PR aberto de uma branch, consultado agora (o merge não confia num cache), com o que o
// merge confere. Devolve null sem PR aberto ou sem o `gh`.
export function viewPullRequest(dir, branch) {
  try {
    const output = execFileSync('gh', ['pr', 'view', branch, '--json', `${FIELDS},mergeable,headRefOid,updatedAt`], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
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

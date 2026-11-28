import { execFileSync } from 'node:child_process';

const FIELDS = 'number,title,state,headRefName,baseRefName,url';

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

import { execFileSync } from 'node:child_process';

// O que mudou no Harness desde a versão instalada no projeto, para quem volta depois de um
// tempo: os commits do repositório do Harness desde o do manifesto, agrupados pelo tipo do
// Conventional Commits. Os títulos são os dos PRs (squash), então o histórico é o changelog.

const GROUPS = [
  ['feat', 'Novidades'],
  ['fix', 'Correções'],
  ['docs', 'Fluxo e documentação'],
  ['other', 'Outros'],
];
const LINE = /^([0-9a-f]+)\t(\d{4}-\d{2}-\d{2})\t(.*)$/;

export function parseLog(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .map((line) => LINE.exec(line))
    .filter(Boolean)
    .map(([, hash, date, subject]) => {
      const conventional = /^(\w+)(?:\(([^)]*)\))?!?:\s*(.*)$/.exec(subject);
      const type = conventional ? conventional[1] : 'other';
      return {
        hash,
        date,
        type: GROUPS.some(([key]) => key === type) ? type : 'other',
        scope: conventional?.[2] ?? null,
        title: conventional ? conventional[3] : subject,
      };
    });
}

// Os commits desde `from`, sem as notas do próprio Harness (que não chegam aos projetos) e sem
// os commits de merge. `null` quando não dá para saber (sem git, ou o commit sumiu do histórico).
export function harnessChanges(from, root) {
  if (!from || from === 'desconhecido') return null;
  try {
    const output = execFileSync(
      'git',
      ['-C', root, 'log', '--no-merges', '--format=%h%x09%ad%x09%s', '--date=short', `${from}..HEAD`, '--', '.', ':(exclude)notas'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return { from, commits: parseLog(output) };
  } catch {
    return null;
  }
}

export function formatNews(news, { since = null, limit = 30 } = {}) {
  if (news === null) return '  Não achei a versão instalada no histórico do Harness: sem a lista do que mudou.';
  if (news.commits.length === 0) return null;
  const lines = [`  O que mudou no Harness desde ${news.from}${since ? ` (${since})` : ''}: ${news.commits.length} mudança(s)`];
  let shown = 0;
  for (const [type, label] of GROUPS) {
    const group = news.commits.filter((commit) => commit.type === type);
    if (group.length === 0) continue;
    lines.push(`    ${label}`);
    for (const commit of group) {
      if (shown === limit) break;
      lines.push(`      - ${commit.scope ? `${commit.scope}: ` : ''}${commit.title}`);
      shown += 1;
    }
  }
  if (news.commits.length > shown) lines.push(`    (+${news.commits.length - shown}; o resto no histórico do Harness: git log ${news.from}..HEAD)`);
  return lines.join('\n');
}

// O que fazer depois de atualizar, pelo que o plano mexeu.
export function updateHints(actions) {
  const hints = [];
  const changed = (item) => ['criar', 'atualizar', 'remover', 'acrescentar'].includes(item.action);
  const session = actions.some(
    (item) => (changed(item) || item.action === 'mover') && (/^\.claude\//.test(item.file) || /(^|\/)guide\.md$/.test(item.file) || /^CLAUDE(\.local)?\.md$/.test(item.file) || item.file.endsWith('project.md')),
  );
  if (session) hints.push('Abra uma sessão nova do agente neste projeto: o guia, os comandos e os agentes só são lidos quando a sessão começa.');
  const config = actions.find((item) => /(^|\/)harness\.yml$/.test(item.file) && item.action === 'acrescentar');
  if (config) {
    const keys = /chaves novas: (.*)$/.exec(config.note ?? '')?.[1] ?? '';
    hints.push(`O harness.yml ganhou chaves novas${keys ? ` (${keys})` : ''}, com o valor padrão: confira com \`harness config\` e mude se quiser.`);
  }
  const kept = actions.filter((item) => item.layer === 'core' && item.action === 'manter').map((item) => item.file);
  if (kept.length > 0) hints.push(`Ficaram como estão, por terem mudança feita aqui: ${kept.join(', ')}. A mudança vai para o Harness (todos os projetos) ou para o .harness/project.md (só este).`);
  return hints;
}

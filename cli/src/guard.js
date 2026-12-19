import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { approvalOf, planHash } from './edits.js';
import { HARNESS_DIR, layoutOf, projectDir } from './layout.js';

// As travas do Harness: o que o fluxo proíbe ao agente e que antes era só texto no guia.
// O Claude Code chama o `harness guard` antes de cada comando de terminal e de cada edição
// de arquivo (o hook PreToolUse que o install grava no settings), e o que sair daqui como
// `{ reason }` é bloqueado, com o motivo dito ao agente. Não é uma caixa de areia: um agente
// decidido acha outro caminho. É o corrimão que pega o engano comum.
//
// - merge do PR (`gh pr merge`): é do dono, no GitHub; no modo piloto, o agente mergeia na
//   integração só pelo `harness merge`, que confere as condições;
// - push forçado e rebase: a branch publicada só recebe merge;
// - plano aprovado: o texto congelado e a aprovação não mudam fora das Emendas, e aprovar
//   (o plano ou uma emenda) é só pelo `harness approve`, com as palavras do dono;
// - modo silencioso: nada do Harness entra no git do time.

const REASONS = {
  merge: 'o gh pr merge direto não passa. No modo guiado, o merge é só do dono, no GitHub: diga a ele que o PR está pronto. No modo piloto, rode harness merge <card>, que confere a verificação, o CI e o conflito antes de mergear na integração.',
  force: 'push forçado reescreve a branch publicada. Traga a integração por merge e dê um push normal.',
  rebase: 'rebase reescreve a branch. Traga a integração por merge (git merge), nunca por rebase.',
  frozen: 'o plano está aprovado e o texto dele está congelado (o hash da Aprovação). Registre a mudança como uma Emenda no fim do plano, para o dono aprovar.',
  approvalLine: 'a linha Aprovação guarda a data e o hash da aprovação do dono: ela não muda à mão.',
  approve: 'aprovar é do dono. Quando ele disser que aprova, rode harness approve <card> (ou --amendment E1), que grava a data e o hash.',
  silentAdd: 'no modo silencioso, nada do Harness entra no git do time: o git add --force passaria por cima do .git/info/exclude.',
};

// `harness guard`: lê do stdin a chamada de ferramenta que o Claude Code vai fazer e, se ela
// bate numa trava, responde com a recusa (`permissionDecision: deny`) e o motivo, que o agente
// lê. Erro aqui dentro nunca bloqueia o trabalho: a chamada segue, como sem a trava.
export function guardCommand(_args, { stdin = () => fs.readFileSync(0, 'utf8'), out = (text) => process.stdout.write(text) } = {}) {
  let verdict = null;
  try {
    verdict = checkToolCall(JSON.parse(stdin()));
  } catch {
    return 0;
  }
  if (verdict) {
    out(`${JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: verdict.reason } })}\n`);
  }
  return 0;
}

export function checkToolCall(input, { env = process.env } = {}) {
  const tool = input?.tool_name;
  const args = input?.tool_input ?? {};
  const cwd = input?.cwd ?? process.cwd();
  if ((tool === 'Bash' || tool === 'PowerShell') && typeof args.command === 'string') {
    return checkCommand(args.command, { cwd, project: env.CLAUDE_PROJECT_DIR || cwd });
  }
  if ((tool === 'Edit' || tool === 'Write') && typeof args.file_path === 'string') {
    return checkPlanEdit(tool, args, cwd);
  }
  return null;
}

// --- comandos ---

export function checkCommand(command, { cwd, project }) {
  let dir = cwd;
  for (const words of segments(command)) {
    // `FOO=1 git push`: as variáveis na frente não são o programa.
    const start = words.findIndex((token) => !/^[A-Za-z_]\w*=/.test(token));
    if (start < 0) continue;
    const [program, ...rest] = words.slice(start);
    const name = path.basename(program).toLowerCase().replace(/\.exe$/, '');
    if (name === 'cd' || name === 'set-location' || name === 'pushd') {
      const target = rest.find((token) => !token.startsWith('-'));
      if (target) dir = path.resolve(dir, target);
    } else if (['bash', 'sh', 'zsh'].includes(name)) {
      const index = rest.findIndex((token) => /^-\w*c\w*$/.test(token));
      if (index >= 0 && rest[index + 1]) {
        const inner = checkCommand(rest[index + 1], { cwd: dir, project });
        if (inner) return inner;
      }
    } else if (name === 'gh') {
      const reason = checkGh(rest);
      if (reason) return reason;
    } else if (name === 'git') {
      const reason = checkGit(rest, dir, project);
      if (reason) return reason;
    }
  }
  return null;
}

function checkGh(args) {
  const words = args.filter((token) => !token.startsWith('-'));
  if (words[0] === 'pr' && words[1] === 'merge') return deny('merge');
  if (words[0] === 'api' && args.some((token) => /\/pulls\/\d+\/merge\b|mergePullRequest/.test(token))) return deny('merge');
  return null;
}

function checkGit(args, cwd, project) {
  let dir = cwd;
  let index = 0;
  // As opções do git antes do subcomando: `-C <pasta>` muda o repositório.
  while (index < args.length && args[index].startsWith('-')) {
    if (args[index] === '-C') dir = path.resolve(dir, args[++index] ?? '.');
    else if (args[index] === '-c') index++;
    index++;
  }
  const sub = args[index];
  const rest = args.slice(index + 1);
  if (sub === 'push' && rest.some(isForce)) return deny('force');
  if (sub === 'rebase' && !rest.some((arg) => REBASE_ALLOWED.has(arg))) return deny('rebase');
  if (sub === 'pull' && rest.some((arg) => arg === '-r' || arg === '--rebase' || (/^--rebase=/.test(arg) && arg !== '--rebase=false'))) return deny('rebase');
  if (sub === 'add' && rest.some((arg) => arg === '--force' || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(arg)) && silentProject(project)) return deny('silentAdd');
  if (sub === 'commit') return checkSilentCommit(dir, project);
  return null;
}

// Terminar um rebase que já estava em andamento continua valendo.
const REBASE_ALLOWED = new Set(['--abort', '--quit', '--continue', '--skip', '--show-current-patch', '--edit-todo']);

function isForce(arg) {
  if (['--force', '--force-with-lease', '--force-if-includes'].includes(arg) || arg.startsWith('--force-with-lease=')) return true;
  if (/^-[a-zA-Z]*f[a-zA-Z]*$/.test(arg)) return true;
  return !arg.startsWith('-') && arg.startsWith('+');
}

function silentProject(dir) {
  try {
    const root = projectDir(dir);
    return layoutOf(root).silent ? root : null;
  } catch {
    return null;
  }
}

// No modo silencioso (e no workspace), o commit não pode levar arquivo do Harness para o git
// do time: a `.harness/`, o CLAUDE.local.md, o settings.local.json e, no repositório do
// projeto, os arquivos que o install instalou (o manifesto).
function checkSilentCommit(dir, project) {
  const root = silentProject(project);
  if (!root) return null;
  const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  let top;
  let staged;
  try {
    top = path.resolve(git('rev-parse', '--show-toplevel'));
    staged = git('diff', '--cached', '--name-only', '-z').split('\0').filter(Boolean);
  } catch {
    return null;
  }
  const installed = samePath(top, root) ? manifestFiles(root) : new Set();
  const harness = staged.filter(
    // A `.harness/` com git próprio entra no índice como uma entrada só, `.harness`.
    (file) => file === HARNESS_DIR || file.startsWith(`${HARNESS_DIR}/`) || file === 'CLAUDE.local.md' || file === '.claude/settings.local.json' || installed.has(file),
  );
  if (harness.length === 0) return null;
  return {
    reason: `Trava do Harness: no modo silencioso, nada do Harness entra no git do time, e o commit levaria ${harness.join(', ')}. Tire do índice (git restore --staged <arquivo>) e commite só o código.`,
  };
}

function manifestFiles(root) {
  try {
    return new Set(Object.keys(JSON.parse(fs.readFileSync(path.join(root, HARNESS_DIR, 'manifest.json'), 'utf8')).files ?? {}));
  } catch {
    return new Set();
  }
}

const samePath = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

// Separa o comando em comandos simples (por `&&`, `||`, `;`, `|` e quebra de linha, fora das
// aspas), cada um em palavras, já sem as aspas.
export function segments(command) {
  const result = [];
  let words = [];
  let word = '';
  let quote = null;
  let started = false;
  const endWord = () => {
    if (started) words.push(word);
    word = '';
    started = false;
  };
  const endSegment = () => {
    endWord();
    if (words.length > 0) result.push(words);
    words = [];
  };
  for (let i = 0; i < command.length; i++) {
    const char = command[i];
    if (quote) {
      if (char === quote) quote = null;
      else if (char === '\\' && quote === '"' && i + 1 < command.length && '"\\$`'.includes(command[i + 1])) word += command[++i];
      else word += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (char === '\\' && i + 1 < command.length && command[i + 1] !== '\n') {
      word += command[++i];
      started = true;
    } else if (/\s/.test(char)) {
      if (char === '\n') endSegment();
      else endWord();
    } else if (char === ';' || char === '|' || char === '&' || char === '(' || char === ')') {
      endSegment();
    } else {
      word += char;
      started = true;
    }
  }
  endSegment();
  return result;
}

// --- o plano aprovado ---

function checkPlanEdit(tool, args, cwd) {
  const file = path.resolve(cwd, args.file_path);
  if (path.basename(file) !== 'plan.md' || path.basename(path.dirname(path.dirname(file))) !== 'plans') return null;
  let before;
  try {
    before = fs.readFileSync(file, 'utf8');
  } catch {
    return null; // plano novo: nada aprovado ainda
  }
  const after = applyEdit(tool, args, before);
  if (after === null) return null; // a edição não se aplica: a própria ferramenta recusa
  return checkPlanChange(before, after);
}

export function checkPlanChange(before, after) {
  const approval = approvalOf(before);
  const approvalLine = (text) => /^- \*\*Aprovação:\*\*.*$/m.exec(text)?.[0].trimEnd() ?? null;
  if (approvalLine(after) !== approvalLine(before)) return deny(approval ? 'approvalLine' : 'approve');
  if (!approval && isApproved(after) && !isApproved(before)) return deny('approve');
  if (approval && planHash(before) === approval.hash && planHash(after) !== approval.hash) return deny('frozen');
  if (count(after, /aprovado por/gi) > count(before, /aprovado por/gi)) return deny('approve');
  return null;
}

function isApproved(plan) {
  const status = /^- \*\*Status:\*\*\s*(.*)$/m.exec(plan)?.[1] ?? '';
  return /^aprovado/i.test(status.trim());
}

const count = (text, pattern) => (text.match(pattern) ?? []).length;

function applyEdit(tool, args, text) {
  if (tool === 'Write') return typeof args.content === 'string' ? args.content : null;
  const { old_string: from, new_string: to, replace_all: all } = args;
  if (typeof from !== 'string' || typeof to !== 'string' || !text.includes(from)) return null;
  return all ? text.split(from).join(to) : text.replace(from, () => to);
}

function deny(key) {
  return { reason: `Trava do Harness: ${REASONS[key]}` };
}

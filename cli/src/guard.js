import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from './config.js';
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
// - push na estável: ela só recebe a integração pelo PR de release, que o dono mergeia;
// - plano aprovado: o texto congelado e a aprovação não mudam fora das Emendas, e aprovar
//   (o plano ou uma emenda) é só pelo `harness approve`, com as palavras do dono;
// - modo silencioso: nada do Harness entra no git do time.

const REASONS = {
  merge: 'o gh pr merge direto não passa. No modo guiado, o merge é só do dono, no GitHub: diga a ele que o PR está pronto. No modo piloto, rode harness merge <card>, que confere a verificação, o CI e o conflito antes de mergear na integração.',
  force: 'push forçado reescreve a branch publicada. Traga a integração por merge e dê um push normal.',
  stable: 'este push leva commits direto para a branch estável, que só recebe a integração pelo PR de release, e o merge dele é do dono. Dê push na integração ou na branch do card.',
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
    return checkCommand(args.command, { cwd, project: env.CLAUDE_PROJECT_DIR || cwd, powershell: tool === 'PowerShell' });
  }
  if ((tool === 'Edit' || tool === 'Write') && typeof args.file_path === 'string') {
    return checkPlanEdit(tool, args, cwd);
  }
  return null;
}

// --- comandos ---

export function checkCommand(command, { cwd, project, powershell = false }) {
  for (const inner of substitutions(command, powershell)) {
    const verdict = checkCommand(inner, { cwd, project, powershell });
    if (verdict) return verdict;
  }
  // O que um comando muda para os seguintes: a pasta (cd) e a branch (git checkout).
  const state = { dir: cwd, branch: null, project, powershell };
  for (const words of segments(command, powershell)) {
    const verdict = checkWords(words, state);
    if (verdict) return verdict;
  }
  return null;
}

// Programas que só rodam outro: as opções deles que levam um valor e quantas palavras vêm antes
// do comando de verdade (a duração do timeout).
const WRAPPERS = {
  env: { values: ['-u', '--unset', '-C', '--chdir'] },
  timeout: { values: ['-k', '--kill-after', '-s', '--signal'], skip: 1 },
  xargs: { values: ['-I', '-n', '-P', '-L', '-d', '-a', '-E', '-s'] },
  nice: { values: ['-n', '--adjustment'] },
  sudo: { values: ['-u', '-g', '-C', '-D'] },
  stdbuf: { values: ['-i', '-o', '-e'] },
  nohup: {},
  time: {},
  command: {},
  exec: {},
  winpty: {},
};

const programName = (word) => word.split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|bat)$/, '');

function checkWords(words, state) {
  // `FOO=1 git push`: as variáveis na frente não são o programa.
  const start = words.findIndex((token) => !/^[A-Za-z_]\w*=/.test(token));
  if (start < 0) return null;
  const [program, ...rest] = words.slice(start);
  const name = programName(program);
  const inside = (command, powershell) => checkCommand(command, { cwd: state.dir, project: state.project, powershell });
  // O que vem depois do -c: um texto só é um comando inteiro; várias palavras já vêm separadas.
  const after = (args, powershell) => (args.length === 1 ? inside(args[0], powershell) : args.length > 1 ? checkWords(args, state) : null);
  if (Object.hasOwn(WRAPPERS, name)) {
    const { values = [], skip = 0 } = WRAPPERS[name];
    return checkWords(rest.slice(skipOptions(rest, values) + skip), state);
  }
  if (name === 'cd' || name === 'set-location' || name === 'pushd') {
    const target = rest.find((token) => !token.startsWith('-'));
    if (target) state.dir = path.resolve(state.dir, target);
    return null;
  }
  if (['bash', 'sh', 'zsh'].includes(name)) {
    const index = rest.findIndex((token) => /^-\w*c\w*$/.test(token));
    return index >= 0 && rest[index + 1] ? inside(rest[index + 1], false) : null;
  }
  if (name === 'pwsh' || name === 'powershell') {
    const index = rest.findIndex((token) => /^-c(ommand)?$/i.test(token));
    return index >= 0 ? after(rest.slice(index + 1), true) : null;
  }
  if (name === 'cmd') {
    const index = rest.findIndex((token) => /^\/{1,2}[ck]$/i.test(token));
    return index >= 0 ? after(rest.slice(index + 1), state.powershell) : null;
  }
  if (name === 'eval') return after(rest, state.powershell);
  if (name === 'gh') return checkGh(rest);
  if (name === 'git') return checkGit(rest, state);
  return null;
}

// Quantas palavras do começo são opções, contando o valor das que levam um.
function skipOptions(args, values) {
  let index = 0;
  while (index < args.length && args[index].startsWith('-')) index += values.includes(args[index]) ? 2 : 1;
  return index;
}

// As palavras que não são opção nem valor de uma opção.
function positionals(args, values) {
  const result = [];
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('-')) result.push(args[i]);
    else if (values.includes(args[i])) i++;
  }
  return result;
}

function checkGh(args) {
  const words = positionals(args, ['-R', '--repo']);
  if (words[0] === 'pr' && words[1] === 'merge') return deny('merge');
  if (words[0] === 'api' && args.some((token) => /\/pulls\/\d+\/merge\b|mergePullRequest/.test(token))) return deny('merge');
  return null;
}

const GIT_VALUES = ['-C', '-c', '--git-dir', '--work-tree', '--namespace'];

function checkGit(args, state) {
  // As opções do git antes do subcomando: `-C <pasta>` muda o repositório.
  const index = skipOptions(args, GIT_VALUES);
  let dir = state.dir;
  for (let i = 0; i < index; i++) {
    if (args[i] === '-C') dir = path.resolve(dir, args[i + 1] ?? '.');
    if (GIT_VALUES.includes(args[i])) i++;
  }
  const sub = args[index];
  const rest = args.slice(index + 1);
  const { project } = state;
  if ((sub === 'checkout' || sub === 'switch') && !rest.includes('--')) {
    state.branch = rest.find((arg) => !arg.startsWith('-')) ?? state.branch;
    return null;
  }
  if (sub === 'push') return rest.some(isForce) ? deny('force') : checkStablePush(rest, dir, state);
  if (sub === 'rebase' && !rest.some((arg) => REBASE_ALLOWED.has(arg))) return deny('rebase');
  if (sub === 'pull' && rest.some((arg) => arg === '-r' || arg === '--rebase' || (/^--rebase=/.test(arg) && arg !== '--rebase=false'))) return deny('rebase');
  if (sub === 'add' && rest.some((arg) => arg === '--force' || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(arg)) && silentProject(project)) return deny('silentAdd');
  if (sub === 'commit') return checkSilentCommit(dir, project);
  return null;
}

// A estável só recebe a integração pelo PR de release, que o dono mergeia. Onde as duas são a
// mesma branch não há o que separar: o quadro é commitado nela.
function checkStablePush(args, dir, state) {
  const stable = stableBranch(state.project);
  if (!stable) return null;
  if (args.includes('--all') || args.includes('--branches')) return deny('stable');
  const named = args.some((arg) => arg === '--repo' || arg.startsWith('--repo='));
  const refs = positionals(args, ['-o', '--push-option', '--repo', '--receive-pack', '--exec']).slice(named ? 0 : 1);
  if (refs.length === 0 && args.includes('--tags')) return null;
  const current = () => state.branch ?? currentBranch(dir);
  const target = (ref) => {
    const branch = ref.slice(ref.indexOf(':') + 1).replace(/^refs\/heads\//, '');
    return branch === 'HEAD' || branch === '@' ? current() : branch;
  };
  const targets = refs.length > 0 ? refs.map(target) : [current()];
  // `git push origin :` empurra toda branch que existe nos dois lados.
  return targets.some((branch) => branch === stable || branch === '') ? deny('stable') : null;
}

function stableBranch(project) {
  try {
    const root = projectDir(project);
    if (!fs.existsSync(path.join(root, layoutOf(root).config))) return null;
    const { stable, integration } = loadConfig(root).params;
    return stable === integration ? null : stable;
  } catch {
    return null;
  }
}

function currentBranch(dir) {
  try {
    return execFileSync('git', ['-C', dir, 'symbolic-ref', '--short', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).trim();
  } catch {
    return null;
  }
}

// Terminar um rebase que já estava em andamento continua valendo.
const REBASE_ALLOWED = new Set(['--abort', '--quit', '--continue', '--skip', '--show-current-patch', '--edit-todo']);

function isForce(arg) {
  if (['--force', '--force-with-lease', '--force-if-includes', '--mirror'].includes(arg) || arg.startsWith('--force-with-lease=')) return true;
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
// aspas), cada um em palavras, já sem as aspas. O escape é a barra invertida ou, no PowerShell, a crase.
export function segments(command, powershell = false) {
  const escape = powershell ? '`' : '\\';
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
      else if (char === escape && quote === '"' && i + 1 < command.length && '"\\$`'.includes(command[i + 1])) word += command[++i];
      else word += char;
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (char === escape && /^\r?\n/.test(command.slice(i + 1, i + 3))) {
      // O comando continua na linha de baixo.
      i += command[i + 1] === '\r' ? 2 : 1;
    } else if (char === escape && i + 1 < command.length) {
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

// Os comandos que rodam dentro de outro e que o segments não separa: `$(...)` entre aspas duplas e,
// fora do PowerShell, o que está entre crases. O texto de um heredoc (a mensagem de um commit) não é comando.
export function substitutions(command, powershell = false) {
  const result = [];
  const escape = powershell ? '`' : '\\';
  let quote = null;
  for (let i = 0; i < command.length; i++) {
    const char = command[i];
    if (quote === "'") {
      if (char === "'") quote = null;
    } else if (char === escape) {
      i++;
    } else if (char === '"') {
      quote = quote ? null : '"';
    } else if (char === "'" && !quote) {
      quote = "'";
    } else if (char === '`') {
      const end = command.indexOf('`', i + 1);
      if (end < 0) break;
      result.push(command.slice(i + 1, end));
      i = end;
    } else if (quote && char === '$' && command[i + 1] === '(') {
      let depth = 1;
      let end = i + 2;
      for (; end < command.length && depth > 0; end++) depth += command[end] === '(' ? 1 : command[end] === ')' ? -1 : 0;
      result.push(command.slice(i + 2, depth === 0 ? end - 1 : end));
      i = end - 1;
    }
  }
  return result.map((text) => text.replace(/<<-?\s*(['"]?)(\w+)\1[\s\S]*?(\n\s*\2\b|$)/g, ''));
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

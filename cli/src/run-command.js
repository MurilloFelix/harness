import { execFileSync, spawn } from 'node:child_process';
import { parseArgs } from 'node:util';
import { loadBoard, openProject } from './board.js';
import { EFFORTS } from './config.js';
import { startOrder } from './format.js';
import { recordRun, runEntry } from './runs.js';

export const RUN_USAGE = 'uso: harness run [--model <modelo>] [--effort <esforço>] [--permission-mode <modo>] [--max <cards>] [--session-timeout <minutos>] [--dry-run]';

// `harness run`: o ciclo do tech lead, um card por sessão nova do Claude Code. Numa sessão só,
// o contexto do tech lead cresce card após card e cada turno relê tudo (medido no Zen: 36% do
// consumo, no Opus, com uns 250 mil tokens por turno). Aqui cada card começa limpo, num modelo
// mais barato, e o comando segue para o próximo até nada mais andar sem o dono.

// Quanto falta para o card sair das mãos do agente: menor é mais perto do fim. O ciclo avança
// primeiro o que está mais adiantado (passo 4 do cycle.md).
const STAGES = [
  [/merge|PR|CI|release/i, 0],
  [/verific|implement|corrig|reprovad/i, 1],
  [/crític|critic|plano|planej|aprovar|emenda|pedido/i, 2],
];
const IDLE = /esperando o CI/i;

function stageOf(card) {
  const text = `${card.detail ?? ''} ${card.reason ?? ''}`;
  return STAGES.find(([pattern]) => pattern.test(text))?.[1] ?? 3;
}

// Os cards que só esperam o CI: nenhuma sessão os adianta, mas eles voltam a andar sem o dono.
export function waitingCi(board) {
  return board.cards.filter((card) => card.column === 'agente' && IDLE.test(card.detail ?? ''));
}

// De quanto em quanto tempo o `harness run` olha o CI, e até quando.
const CI_POLL_MS = 30_000;
const CI_WAIT_MS = 30 * 60_000;

// O próximo card para uma sessão: o mais adiantado com o agente; sem nenhum, o primeiro do Start
// que cabe nos limites (planos abertos para fatia, trilhas e fila do dono para correção). Null:
// nada para uma sessão agora (ver waitingCi).
export function pickCard(board) {
  const agent = board.cards.filter((card) => card.column === 'agente' && !IDLE.test(card.detail ?? ''));
  if (agent.length > 0) {
    const [card] = [...agent].sort((a, b) => stageOf(a) - stageOf(b) || a.id - b.id);
    return { card, kind: 'advance' };
  }
  const { tracks, ownerQueue, openPlans } = board.capacity ?? {};
  const room = (limit) => !limit || limit.used < limit.limit;
  const start = startOrder(board.cards.filter((card) => card.column === 'start'));
  const card = start.find((candidate) =>
    candidate.tipo === 'correcao' || candidate.tamanho === 'pequeno' ? room(tracks) && room(ownerQueue) : candidate.tipo === 'release' || room(openPlans),
  );
  return card ? { card, kind: 'pull' } : null;
}

// O pedido da sessão: o /cycle de sempre, preso a um card. A sessão para quando o card sai das
// mãos do agente, para o próximo começar com o contexto limpo.
export function cyclePrompt({ card, kind }) {
  const first = kind === 'pull' ? `Puxe o card #${card.id} do Start e leve-o` : `Leve o card #${card.id}`;
  return `/cycle ${first} até ele sair das suas mãos: mergeado na integração, ou parado no dono. Trabalhe só neste card: não puxe nem avance outro, mesmo que esteja liberado. Chame cada subagente em primeiro plano e espere ele voltar: esta sessão termina quando você parar. Quando ele sair das suas mãos, relate em poucas linhas e pare.`;
}

// O estado do card que importa para saber se a sessão o fez andar.
export function fingerprint(board, id) {
  const card = board.cards.find((candidate) => candidate.id === id);
  if (!card) return 'sumiu';
  return JSON.stringify([card.column, card.reason ?? null, card.detail ?? null, card.planStatus ?? null, card.branch ?? null, card.pr?.state ?? null, card.file ?? null]);
}

// Os apelidos (opus, sonnet) apontam para o 5.6 só a partir desta versão do Claude Code. Numa mais
// velha eles abrem o 5.5 sem dizer nada, nas sessões e nos subagentes.
export const MIN_CLAUDE = '2.1.354';

export function outdatedClaude(text) {
  const found = /(\d+)\.(\d+)\.(\d+)/.exec(text ?? '');
  if (!found) return null;
  const have = found.slice(1).map(Number);
  const want = MIN_CLAUDE.split('.').map(Number);
  const index = want.findIndex((value, i) => value !== have[i]);
  return index >= 0 && have[index] < want[index] ? found[0] : null;
}

function claudeVersion() {
  const custom = process.env.HARNESS_CLAUDE;
  const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, timeout: 15_000 };
  try {
    return process.platform === 'win32' && !custom ? execFileSync('claude --version', { ...options, shell: true }) : execFileSync(custom || 'claude', ['--version'], options);
  } catch {
    return null; // sem o claude, a própria sessão diz o que falta
  }
}

// Uma sessão do Claude Code sem interface. O pedido vai pela entrada (sem aspas para escapar
// no Windows) e a saída em JSON traz o resumo, os turnos e o consumo.
export function runClaude(root, prompt, { model, effort, permissionMode, sessionTimeout }) {
  const bin = process.env.HARNESS_CLAUDE || 'claude';
  const args = ['-p', '--output-format', 'json', '--model', model, '--permission-mode', permissionMode, ...(effort ? ['--effort', effort] : [])];
  return new Promise((resolve) => {
    const child = spawn(bin, args, { cwd: root, shell: process.platform === 'win32' && !process.env.HARNESS_CLAUDE, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
    let output = '';
    let expired = false;
    const timer = sessionTimeout ? setTimeout(() => ((expired = true), killTree(child)), sessionTimeout * 60_000) : null;
    child.stdout.on('data', (chunk) => (output += chunk));
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ ok: false, error: error.code === 'ENOENT' ? `não achei o "${bin}": instale o Claude Code de linha de comando, ou aponte HARNESS_CLAUDE para ele` : error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (expired) return resolve({ ok: false, error: `passou de ${sessionTimeout} min e foi encerrada (--session-timeout). O que ela commitou está na branch, e o resto, no worktree do card` });
      let result = null;
      try {
        result = JSON.parse(output);
      } catch {
        // sem JSON: a saída crua serve de relato
      }
      if (code !== 0 || !result) return resolve({ ok: false, error: result?.result ?? (output.trim().slice(-2000) || `o claude saiu com o código ${code}`) });
      resolve({ ok: !result.is_error, result });
    });
    child.stdin.end(prompt);
  });
}

// No Windows o claude roda dentro de um shell: encerrar só o shell deixaria a sessão viva.
function killTree(child) {
  if (process.platform !== 'win32') return child.kill();
  spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).on('error', () => child.kill());
}

export function sessionSummary(result) {
  const usage = result.usage ?? {};
  const tokens = (usage.input_tokens ?? 0) + (usage.cache_creation_input_tokens ?? 0) + (usage.cache_read_input_tokens ?? 0) + (usage.output_tokens ?? 0);
  const minutes = Math.round((result.duration_ms ?? 0) / 60000);
  // Os modelos que rodaram de fato (o tech lead e os subagentes), com a versão.
  const models = Object.keys(result.modelUsage ?? {});
  return `${result.num_turns ?? '?'} turnos, ${minutes} min, ${tokens.toLocaleString('pt-BR')} tokens${models.length ? ` (${models.join(', ')})` : ''}`;
}

// O laço: escolhe, roda, confere que andou, repete. `deps` troca o quadro e a sessão nos testes.
export async function runLoop(root, options, deps = {}) {
  const board = deps.board ?? ((dir) => loadBoard(dir));
  const session = deps.session ?? runClaude;
  const log = deps.log ?? console.log;
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const max = options.max ?? 10;
  let done = 0;
  let waited = 0;
  for (;;) {
    const current = board(root);
    const next = pickCard(current);
    const waiting = next ? [] : waitingCi(current);
    if (waiting.length > 0 && done < max) {
      const ids = waiting.map((card) => `#${card.id}`).join(', ');
      if (options.dryRun) {
        log(`Esperaria o CI de ${ids}.`);
        return 0;
      }
      if (waited >= CI_WAIT_MS) {
        log(`O CI de ${ids} não terminou em ${CI_WAIT_MS / 60_000} min: parei. Rode de novo quando ele terminar.`);
        return 1;
      }
      if (waited === 0) log(`Esperando o CI de ${ids}.`);
      await sleep(CI_POLL_MS);
      waited += CI_POLL_MS;
      continue;
    }
    waited = 0;
    if (!next && waiting.length > 0) {
      log(`Parei em ${max} card(s) (--max). ${waiting.map((card) => `#${card.id}`).join(', ')} ainda espera(m) o CI.`);
      return 0;
    }
    if (!next) {
      const owner = current.cards.filter((card) => card.column === 'dono');
      log(`Nada mais anda sem você.${owner.length ? ` Com você: ${owner.map((card) => `#${card.id} (${card.reason})`).join(', ')}.` : ''}`);
      return 0;
    }
    if (done >= max) {
      log(`Parei em ${max} card(s) (--max). O próximo seria o #${next.card.id}.`);
      return 0;
    }
    const prompt = cyclePrompt(next);
    log(`#${next.card.id} ${next.card.titulo ?? ''}: ${next.kind === 'pull' ? 'puxando do Start' : next.card.detail ?? 'avançando'}`);
    if (options.dryRun) {
      log(`  sessão: ${prompt}`);
      return 0;
    }
    const before = fingerprint(current, next.card.id);
    const outcome = await session(root, prompt, options);
    if (outcome.result) deps.record?.(next.card, outcome.result);
    if (!outcome.ok) {
      log(`  a sessão falhou: ${outcome.error ?? outcome.result?.result ?? ''}`);
      return 1;
    }
    log(`  ${sessionSummary(outcome.result)}`);
    const tail = String(outcome.result.result ?? '').trim().split('\n').slice(-6).join('\n  ');
    if (tail) log(`  ${tail}`);
    done += 1;
    if (fingerprint(board(root), next.card.id) === before) {
      log(`  O #${next.card.id} não andou nesta sessão: parei para não repetir. Veja o relato acima.`);
      return 1;
    }
  }
}

export function runCommand(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      repo: { type: 'string', default: process.cwd() },
      model: { type: 'string' },
      effort: { type: 'string' },
      'permission-mode': { type: 'string', default: 'auto' },
      max: { type: 'string', default: '10' },
      'session-timeout': { type: 'string', default: '240' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  if (positionals.length > 0) throw new Error(RUN_USAGE);
  // No Windows o claude é um .cmd e roda pelo shell: só nomes simples passam para a linha.
  for (const [flag, value] of [['--model', values.model], ['--permission-mode', values['permission-mode']]]) {
    if (value !== undefined && !/^[\w.-]+$/.test(value)) throw new Error(`${flag} "${value}" não é um nome válido\n${RUN_USAGE}`);
  }
  if (values.effort !== undefined && !EFFORTS.includes(values.effort)) throw new Error(`--effort precisa ser ${EFFORTS.join(', ')}\n${RUN_USAGE}`);
  const max = Number(values.max);
  if (!Number.isInteger(max) || max < 1) throw new Error(`--max precisa ser um número a partir de 1\n${RUN_USAGE}`);
  const sessionTimeout = Number(values['session-timeout']);
  // O setTimeout não passa de uns 24 dias: acima disso, dispararia na hora.
  if (!Number.isInteger(sessionTimeout) || sessionTimeout < 1 || sessionTimeout > 10_000) throw new Error(`--session-timeout precisa ser um número de minutos de 1 a 10000\n${RUN_USAGE}`);
  const root = values.repo;
  const project = openProject(root);
  const model = values.model ?? project.params.leadModel ?? 'sonnet';
  const effort = values.effort ?? project.params.leadEffort;
  // Anotar é um extra: um disco cheio não para o ciclo.
  const record = (card, result) => {
    try {
      recordRun(runEntry({ project: project.root, card: card.id, effort, result }));
    } catch (error) {
      console.log(`  não anotei o consumo da sessão: ${error.message}`);
    }
  };
  const old = outdatedClaude(claudeVersion());
  if (old) console.log(`Aviso: o Claude Code daqui é o ${old}, e o Opus 5.6 e o Sonnet 5.6 pedem o ${MIN_CLAUDE}: opus e sonnet ainda abrem uma versão anterior. Rode claude update.`);
  return runLoop(root, { model, effort, permissionMode: values['permission-mode'], max, sessionTimeout, dryRun: values['dry-run'] }, { record }).then((code) => {
    process.exitCode = code;
    return code;
  });
}

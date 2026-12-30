import { MODEL_ALIASES } from './config.js';

// O consumo de cada fatia: uma linha por chamada de subagente no `usage.md` da pasta da fatia,
// anotada pelo tech lead quando o subagente volta (o resultado traz os tokens, as ferramentas e
// a duração). Serve para ver se a leitura enxuta funciona e comparar uma fatia com outra.

export const USAGE_FILE = 'usage.md';
// Os papéis que o tech lead anota. `plano` é ele escrevendo ou revisando o plano (ou uma emenda)
// por um subagente: costuma ser a chamada mais cara da fatia.
export const ROLES = ['plano', 'plan-critic', 'slice-implementer', 'plan-verifier'];

// O papel anotado à mão vem de muitos jeitos ("critic", "general-purpose (revisão 3)",
// "tech lead (plano, general-purpose)"). Para somar, vira um dos ROLES, com o modelo entre
// parênteses quando a linha diz um (`slice-implementer (haiku)`). O que não se reconhece fica como está.
export function normalizeRole(text) {
  const raw = String(text ?? '').trim();
  const lower = raw.toLowerCase();
  const base = /crit|crít/.test(lower)
    ? 'plan-critic'
    : /verif/.test(lower)
      ? 'plan-verifier'
      : /implement/.test(lower)
        ? 'slice-implementer'
        : /general-purpose|tech lead|plano|autor|author|revis|emenda/.test(lower)
          ? 'plano'
          : null;
  if (!base) return raw;
  const model = MODEL_ALIASES.find((name) => new RegExp(`\\b${name}\\b`).test(lower));
  return model ? `${base} (${model})` : base;
}

// O Agente é o id do subagente: junta as chamadas de um que foi continuado (ver countContinuations) e
// acha a transcrição dele, de onde saem o Modelo e o Esforço (ver transcript.js).
const HEADER = ['| Data | Papel | Arquivo | Tokens | Ferramentas | Duração | Agente | Modelo | Esforço |', '|---|---|---|---|---|---|---|---|---|'];
const OLD_HEADER = /^\|\s*Data\s*\|.*\|\s*Duração\s*\|(?:\s*Agente\s*\|)?\s*\n\|(?:\s*-+\s*\|){6,7}\s*$/im;

// "48.210", "48,210", "48210" e "48k" viram 48210. O que não for número vira null.
export function parseCount(text) {
  const raw = String(text ?? '').trim().toLowerCase();
  if (!raw || raw === '—' || raw === '-') return null;
  const thousands = /^(\d+(?:[.,]\d+)?)k$/.exec(raw);
  if (thousands) return Math.round(Number(thousands[1].replace(',', '.')) * 1000);
  const digits = raw.replace(/[.,\s_]/g, '');
  return /^\d+$/.test(digits) ? Number(digits) : null;
}

// "190s", "3m10s", "1h2m", "190" (segundos) viram segundos.
export function parseDuration(text) {
  const raw = String(text ?? '').trim().toLowerCase();
  if (!raw || raw === '—' || raw === '-') return null;
  if (/^\d+$/.test(raw)) return Number(raw);
  const match = /^(?:(\d+)h)?\s*(?:(\d+)m(?:in)?)?\s*(?:(\d+)s)?$/.exec(raw);
  if (!match || !match[0]) return null;
  return Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
}

export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return '—';
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes === 0) return `${rest}s`;
  return rest ? `${minutes}m${rest}s` : `${minutes}m`;
}

export function formatCount(value) {
  return value === null || value === undefined ? '—' : value.toLocaleString('pt-BR');
}

// As linhas da tabela. Linha que não tem papel nem tokens é ignorada.
export function parseUsage(text) {
  const rows = [];
  for (const line of String(text ?? '').split(/\r?\n/)) {
    if (!/^\|/.test(line) || /^\|\s*-/.test(line) || /^\|\s*Data\s*\|/i.test(line)) continue;
    const cells = line.replace(/^\||\|\s*$/g, '').split('|').map((cell) => cell.trim());
    if (cells.length < 4) continue;
    const [date, role, file, tokens, tools, duration, agent, model, effort] = cells;
    const given = (cell) => (cell && cell !== '—' && cell !== '-' ? cell : null);
    const row = {
      date,
      role: normalizeRole(role),
      noted: role,
      file: file && file !== '—' && file !== '-' ? file : null,
      tokens: parseCount(tokens),
      tools: parseCount(tools),
      seconds: parseDuration(duration),
      agent: given(agent),
      model: given(model),
      effort: given(effort),
    };
    if (row.role && row.tokens !== null) rows.push(row);
  }
  return rows;
}

// Acrescenta uma linha; sem arquivo, cria com o título e o cabeçalho.
export function addUsageRow(current, { title, date, role, file = null, tokens, tools = null, seconds = null, agent = null, model = null, effort = null }) {
  if (!role || !String(role).trim()) throw new Error(`diga o papel do subagente (${ROLES.join(', ')})`);
  if (!Number.isInteger(tokens) || tokens <= 0) throw new Error('os tokens precisam ser um número inteiro positivo');
  const row = `| ${date} | ${normalizeRole(role)} | ${file ?? '—'} | ${tokens} | ${tools ?? '—'} | ${formatDuration(seconds)} | ${agent ?? '—'} | ${model ?? '—'} | ${effort ?? '—'} |`;
  if (current === null || current === undefined || !current.trim()) {
    return [`# Consumo: ${title}`, '', 'Uma linha por chamada de subagente, anotada pelo tech lead quando ele volta. Veja `harness usage`.', '', ...HEADER, row, ''].join('\n');
  }
  // Um arquivo de antes das últimas colunas as ganha no cabeçalho; as linhas antigas ficam sem elas.
  const text = current.replace(/\s*$/, '').replace(OLD_HEADER, HEADER.join('\n'));
  if (!/^\|\s*Data\s*\|/im.test(text)) return `${text}\n\n${HEADER.join('\n')}\n${row}\n`;
  return `${text}\n${row}\n`;
}

// Um subagente continuado (SendMessage) devolve, a cada chamada, o contexto inteiro dele, não só o
// que a chamada acrescentou: somar as linhas contaria a mesma leitura várias vezes (no primeiro épico
// planejado com um autor só, 2,1 milhões somados para um contexto que chegou a 353 mil). Para as
// linhas com o mesmo Agente, em qualquer fatia, conta só o que cresceu desde a chamada anterior dele;
// o contexto fica em `context`. Muda as linhas que recebe e as devolve.
export function countContinuations(rows) {
  const byAgent = new Map();
  for (const row of rows) {
    if (!row.agent) continue;
    if (!byAgent.has(row.agent)) byAgent.set(row.agent, []);
    byAgent.get(row.agent).push(row);
  }
  for (const calls of byAgent.values()) {
    if (calls.length < 2) continue;
    // O contexto só cresce: a ordem das chamadas é a dos tokens, mesmo em arquivos diferentes.
    const ordered = [...calls].sort((a, b) => a.tokens - b.tokens);
    let previous = 0;
    for (const row of ordered) {
      row.context = row.tokens;
      row.tokens = Math.max(0, row.context - previous);
      previous = row.context;
    }
  }
  return rows;
}

// Totais da fatia: por papel e no total.
export function summarizeUsage(rows) {
  const byRole = {};
  let tokens = 0;
  let seconds = 0;
  for (const row of rows) {
    const entry = (byRole[row.role] ??= { calls: 0, tokens: 0, seconds: 0 });
    entry.calls += 1;
    entry.tokens += row.tokens;
    entry.seconds += row.seconds ?? 0;
    tokens += row.tokens;
    seconds += row.seconds ?? 0;
  }
  return { calls: rows.length, tokens, seconds, byRole };
}

// Para comparar versões e esforços: por papel, a média de cada chamada com o mesmo modelo e esforço. Só
// as linhas que dizem o modelo. Recebe as linhas de cada fatia.
export function compareModels(slices) {
  const groups = new Map();
  slices.forEach((rows, slice) => {
    for (const row of rows) {
      if (!row.model) continue;
      const role = row.role.replace(/ \(\w+\)$/, '');
      const key = [role, row.model, row.effort ?? ''].join('|');
      if (!groups.has(key)) groups.set(key, { role, model: row.model, effort: row.effort, slices: new Set(), calls: 0, tokens: 0, seconds: 0 });
      const group = groups.get(key);
      group.slices.add(slice);
      group.calls += 1;
      group.tokens += row.tokens;
      group.seconds += row.seconds ?? 0;
    }
  });
  return [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, { slices: seen, tokens, seconds, calls, ...group }]) => ({ ...group, slices: seen.size, calls, tokensPerCall: Math.round(tokens / calls), secondsPerCall: Math.round(seconds / calls) }));
}

// Para comparar fatias: a média por fatia, no total e por papel, só das que têm consumo.
export function compareUsage(slices) {
  const measured = slices.filter((slice) => slice.summary.calls > 0);
  if (measured.length === 0) return { slices: 0, averageTokens: null, byRole: {} };
  const byRole = {};
  for (const slice of measured) {
    for (const [role, entry] of Object.entries(slice.summary.byRole)) {
      const total = (byRole[role] ??= { slices: 0, calls: 0, tokens: 0 });
      total.slices += 1;
      total.calls += entry.calls;
      total.tokens += entry.tokens;
    }
  }
  return {
    slices: measured.length,
    averageTokens: Math.round(measured.reduce((sum, slice) => sum + slice.summary.tokens, 0) / measured.length),
    byRole: Object.fromEntries(Object.entries(byRole).map(([role, entry]) => [
        role,
        {
          slices: entry.slices,
          averageTokens: Math.round(entry.tokens / entry.slices),
          averageCalls: Math.round((entry.calls / entry.slices) * 10) / 10,
          tokensPerCall: Math.round(entry.tokens / entry.calls),
        },
      ])),
  };
}

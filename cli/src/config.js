import fs from 'node:fs';
import path from 'node:path';
import { parseFlatYaml } from './frontmatter.js';
import { layoutOf } from './layout.js';
import { normalize, section } from './markdown.js';

export const CONFIG_FILE = 'harness.yml';

// Cada chave do harness.yml: o nome no código, o padrão e como validar.
const KEYS = {
  integration_branch: { name: 'integration', fallback: 'dev', kind: 'text' },
  stable_branch: { name: 'stable', fallback: 'main', kind: 'text' },
  slice_prefix: { name: 'slicePrefix', fallback: 'slice/', kind: 'text' },
  fix_prefix: { name: 'fixPrefix', fallback: 'fix/', kind: 'text' },
  worktrees_dir: { name: 'worktreesDir', fallback: '.worktrees', kind: 'text' },
  tracks: { name: 'tracks', fallback: 1, kind: 'count' },
  open_plans: { name: 'openPlans', fallback: 2, kind: 'count' },
  owner_queue: { name: 'ownerQueue', fallback: 3, kind: 'count' },
  critique_rounds: { name: 'critiqueRounds', fallback: 4, kind: 'count' },
  verification_rounds: { name: 'verificationRounds', fallback: 3, kind: 'count' },
  first_card_id: { name: 'firstCardId', fallback: 1, kind: 'count' },
  owner: { name: 'owner', fallback: null, kind: 'text' },
  fix_model: { name: 'fixModel', fallback: 'haiku', kind: 'alias' },
  // O modelo de cada papel, que o tech lead passa ao chamar o subagente. Vazio: o do arquivo do agente.
  // Só apelido: a chamada de subagente do Claude Code não aceita o ID completo.
  plan_model: { name: 'planModel', fallback: null, kind: 'alias' },
  critic_model: { name: 'criticModel', fallback: null, kind: 'alias' },
  implementer_model: { name: 'implementerModel', fallback: null, kind: 'alias' },
  verifier_model: { name: 'verifierModel', fallback: null, kind: 'alias' },
  // O tech lead no `harness run` (uma sessão nova por card): vai no `--model`, que aceita apelido ou ID.
  lead_model: { name: 'leadModel', fallback: 'sonnet', kind: 'model' },
  // O esforço de cada papel, como o modelo. Vazio: o do arquivo do agente (no tech lead, o do Claude Code).
  plan_effort: { name: 'planEffort', fallback: null, kind: 'effort' },
  critic_effort: { name: 'criticEffort', fallback: null, kind: 'effort' },
  implementer_effort: { name: 'implementerEffort', fallback: null, kind: 'effort' },
  verifier_effort: { name: 'verifierEffort', fallback: null, kind: 'effort' },
  fix_effort: { name: 'fixEffort', fallback: null, kind: 'effort' },
  lead_effort: { name: 'leadEffort', fallback: null, kind: 'effort' },
  // Quanto o agente anda sem o dono: `guiado` (o dono aprova, testa e mergeia cada card) ou
  // `piloto` (o plano se aprova sem bloqueante, o agente mergeia na integração e o teste do
  // dono fica para o release). Um card pode trocar pelo campo `autonomia`.
  autonomy: { name: 'autonomy', fallback: 'guiado', kind: 'choice', choices: ['guiado', 'piloto'] },
  // Piloto: quantos cards feitos fora da estável abrem um release (o teste do dono não cresce sem fim).
  release_batch: { name: 'releaseBatch', fallback: 5, kind: 'count' },
  // Piloto: quantos testes o dono recebe num release; com mais itens M, eles viram um roteiro.
  release_tests: { name: 'releaseTests', fallback: 7, kind: 'count' },
  repos: { name: 'repos', fallback: [], kind: 'list' },
  // O board do time (Jira, Kanbanize...): só nos projetos que usam um. O nome que o quadro
  // mostra ao lado do `ticket` do card e o link dele, com `{ticket}` no lugar do id.
  ticket_label: { name: 'ticketLabel', fallback: null, kind: 'text' },
  ticket_url: { name: 'ticketUrl', fallback: null, kind: 'ticket-url' },
};

// Os apelidos do Claude Code: cada um aponta para a versão atual do modelo.
export const MODEL_ALIASES = ['haiku', 'sonnet', 'opus', 'fable'];

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];

export const DEFAULT_PARAMS = Object.fromEntries(Object.values(KEYS).map(({ name, fallback }) => [name, fallback]));

// Projetos de antes do harness.yml guardavam parte disto na tabela *Parâmetros do fluxo* do AGENTS.md.
const LEGACY_ROWS = {
  'branch de integracao': ['integration', firstCode],
  'branch estavel': ['stable', firstCode],
  'prefixo de fatia': ['slicePrefix', prefixOf],
  'prefixo de correcao': ['fixPrefix', prefixOf],
  'pasta dos worktrees': ['worktreesDir', (cell) => firstCode(cell)?.replace(/\/$/, '') ?? null],
  trilhas: ['tracks', firstNumber],
  'planos abertos': ['openPlans', firstNumber],
  'rodadas de critica': ['critiqueRounds', firstNumber],
  'rodadas de verificacao': ['verificationRounds', firstNumber],
  dono: ['owner', (cell) => (cell && !cell.includes('<') ? cell.replace(/`/g, '') : null)],
};

// Lê a configuração do projeto: o harness.yml; sem ele, a tabela antiga do AGENTS.md; sem
// nada, os padrões. `sources` diz de onde veio cada valor.
export function loadConfig(root) {
  const layout = layoutOf(root);
  const file = path.join(root, layout.config);
  if (fs.existsSync(file)) return fromYaml(fs.readFileSync(file, 'utf8'));
  const agents = layout.legacy ? readText(path.join(root, 'AGENTS.md')) : null;
  const legacy = agents ? section(agents, 'Parâmetros do fluxo') : null;
  if (legacy) return fromLegacyTable(legacy);
  return {
    params: { ...DEFAULT_PARAMS },
    sources: sourcesFor({}),
    warnings: [`sem ${CONFIG_FILE}: valem os padrões do Harness`],
  };
}

export function fromYaml(text) {
  const data = parseFlatYaml(text);
  const params = { ...DEFAULT_PARAMS };
  const given = {};
  const warnings = [];
  for (const [key, value] of Object.entries(data)) {
    const spec = KEYS[key];
    if (!spec) {
      warnings.push(`${CONFIG_FILE}: chave desconhecida "${key}" (ignorada)`);
      continue;
    }
    const problem = invalid(spec, value);
    if (problem) {
      warnings.push(`${CONFIG_FILE}: "${key}" ${problem}; vale o padrão (${spec.fallback ?? 'vazio'})`);
      continue;
    }
    params[spec.name] = value;
    given[spec.name] = CONFIG_FILE;
  }
  if (typeof params.owner === 'string' && params.owner.includes('<')) {
    params.owner = null;
    delete given.owner;
    warnings.push(`${CONFIG_FILE}: "owner" ainda com o texto do modelo`);
  }
  return { params, sources: sourcesFor(given), warnings };
}

export function fromLegacyTable(table) {
  const params = { ...DEFAULT_PARAMS };
  const given = {};
  for (const line of table.split(/\r?\n/)) {
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length < 3) continue;
    const label = normalize(cells[1]);
    const row = Object.entries(LEGACY_ROWS).find(([prefix]) => label.startsWith(prefix));
    if (!row) continue;
    const [name, parse] = row[1];
    const value = parse(cells[2]);
    if (value === null) continue;
    params[name] = value;
    given[name] = 'AGENTS.md';
  }
  return {
    params,
    sources: sourcesFor(given),
    warnings: [`sem ${CONFIG_FILE}: usando a tabela *Parâmetros do fluxo* do AGENTS.md (formato antigo)`],
  };
}

// Os nomes das chaves do arquivo, para mostrar ao usuário.
export function configKeys() {
  return Object.entries(KEYS).map(([key, { name }]) => ({ key, name }));
}

function sourcesFor(given) {
  return Object.fromEntries(Object.values(KEYS).map(({ name }) => [name, given[name] ?? 'padrão']));
}

function invalid(spec, value) {
  if (spec.kind === 'count' && !(Number.isInteger(value) && value >= 1)) return 'precisa ser um número inteiro a partir de 1';
  if (spec.kind === 'text' && (typeof value !== 'string' || value === '')) return 'não pode ficar vazio';
  if (spec.kind === 'choice' && !spec.choices.includes(value)) return `precisa ser ${spec.choices.join(' ou ')}`;
  if (spec.kind === 'list' && !(value === null || (Array.isArray(value) && value.every((item) => typeof item === 'string' && item)))) {
    return 'precisa ser uma lista de pastas, como [app, api]';
  }
  if (spec.kind === 'ticket-url' && !(typeof value === 'string' && /^https?:\/\/\S+$/.test(value) && value.includes('{ticket}'))) {
    return 'precisa ser um endereço http(s) com {ticket} no lugar do id';
  }
  if (spec.kind === 'alias' && value !== null && !MODEL_ALIASES.includes(value)) {
    return `precisa ser um apelido (${MODEL_ALIASES.join(', ')}) ou vazio: a chamada de subagente não aceita o ID completo. Para fixar uma versão, use ANTHROPIC_DEFAULT_OPUS_MODEL (ou _SONNET_, _HAIKU_) no env do settings do Claude Code`;
  }
  if (spec.kind === 'effort' && value !== null && !EFFORTS.includes(value)) return `precisa ser ${EFFORTS.join(', ')} ou vazio`;
  if (spec.kind === 'model' && value !== null && !(typeof value === 'string' && /^[\w.-]+$/.test(value))) return 'precisa ser o nome de um modelo (haiku, sonnet, opus) ou vazio';
  return null;
}

function firstCode(cell) {
  return /`([^`]+)`/.exec(cell)?.[1] ?? null;
}

// `slice/<id>-<slug>` vira `slice/`.
function prefixOf(cell) {
  const code = firstCode(cell);
  return code ? code.replace(/<id>.*$/, '') : null;
}

function firstNumber(cell) {
  const match = /\d+/.exec(cell);
  return match ? Number(match[0]) : null;
}

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

import { normalize, section } from './markdown.js';

export const DEFAULT_PARAMS = {
  integration: 'dev',
  stable: 'main',
  slicePrefix: 'slice/',
  fixPrefix: 'fix/',
  tracks: 1,
  openPlans: 2,
};

const ROWS = {
  'branch de integracao': ['integration', firstCode],
  'branch estavel': ['stable', firstCode],
  'prefixo de fatia': ['slicePrefix', prefixOf],
  'prefixo de correcao': ['fixPrefix', prefixOf],
  trilhas: ['tracks', firstNumber],
  'planos abertos': ['openPlans', firstNumber],
};

// Lê a tabela *Parâmetros do fluxo* do AGENTS.md. O que faltar ou não der para ler fica no padrão.
export function readFlowParams(agentsMarkdown) {
  const params = { ...DEFAULT_PARAMS };
  const table = agentsMarkdown ? section(agentsMarkdown, 'Parâmetros do fluxo') : null;
  if (!table) return params;
  for (const line of table.split(/\r?\n/)) {
    const cells = line.split('|').map((cell) => cell.trim());
    if (cells.length < 3) continue;
    const name = normalize(cells[1]);
    const row = Object.entries(ROWS).find(([label]) => name.startsWith(label));
    if (!row) continue;
    const [key, parse] = row[1];
    const value = parse(cells[2]);
    if (value !== null) params[key] = value;
  }
  return params;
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

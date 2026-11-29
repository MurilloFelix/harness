import os from 'node:os';
import path from 'node:path';

// A memória de erros, uma só para todos os projetos desta máquina: problemas de ambiente,
// ferramenta e SO se repetem de um projeto para outro. Cada entrada tem uma "assinatura", um
// trecho literal e estável da mensagem de erro, que é o que se procura quando o erro volta.
// Ninguém lê o arquivo inteiro: `harness issues search` devolve só as entradas que batem.

export function issuesFile() {
  return path.join(process.env.HARNESS_HOME ?? path.join(os.homedir(), '.harness'), 'issues.md');
}

const FIELDS = [
  ['date', 'Data'],
  ['project', 'Projeto'],
  ['tags', 'Tags'],
  ['signature', 'Assinatura'],
  ['cause', 'Causa'],
  ['solution', 'Solução'],
];

const HEAD = `# Problemas já resolvidos

Erros que custaram investigação, em qualquer projeto desta máquina, com a causa e a solução. Consulte antes da primeira tentativa de corrigir um erro: \`harness issues search <trechos da mensagem>\`. Não leia este arquivo inteiro.

A **Assinatura** é um trecho literal e estável da mensagem de erro, sem caminhos, números ou valores que mudam a cada execução: é ela que acha a entrada quando o erro voltar.
`;

export function parseIssues(text) {
  const entries = [];
  let current = null;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const heading = /^## (ISS-\d+):\s*(.*)$/.exec(line);
    if (heading) {
      current = { id: heading[1], title: heading[2].trim(), date: '', project: '', tags: [], signature: '', cause: '', solution: '' };
      entries.push(current);
      continue;
    }
    const field = current && /^- \*\*(.+?):\*\*\s*(.*)$/.exec(line);
    if (!field) continue;
    const key = FIELDS.find(([, label]) => label === field[1])?.[0];
    if (!key) continue;
    current[key] = key === 'tags' ? splitTags(field[2]) : field[2].trim();
  }
  return entries;
}

function splitTags(text) {
  return String(text ?? '')
    .split(',')
    .map((tag) => tag.trim())
    .filter(Boolean);
}

function fold(text) {
  return String(text ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// Cada termo vale mais onde ele mais diz: na assinatura, depois no título e nas tags, depois no
// resto. Um termo longo (a linha do erro colada inteira) que contém a assinatura vale mais que
// tudo: é o mesmo erro.
export function searchIssues(entries, terms) {
  const words = terms.map(fold).filter(Boolean);
  if (words.length === 0) return [];
  return entries
    .map((entry) => {
      const signature = fold(entry.signature);
      const title = fold(entry.title);
      const tags = fold(entry.tags.join(' '));
      const rest = fold([entry.cause, entry.solution, entry.project].join(' '));
      let score = 0;
      for (const word of words) {
        if (signature && word.length > signature.length && word.includes(signature)) score += 10;
        if (signature.includes(word)) score += 3;
        if (title.includes(word)) score += 2;
        if (tags.includes(word)) score += 2;
        if (rest.includes(word)) score += 1;
      }
      return { entry, score };
    })
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || b.entry.id.localeCompare(a.entry.id))
    .map(({ entry, score }) => ({ ...entry, score }));
}

export function formatIssue(entry) {
  return [
    `## ${entry.id}: ${entry.title}`,
    '',
    ...FIELDS.filter(([key]) => (key === 'tags' ? entry.tags.length > 0 : entry[key])).map(
      ([key, label]) => `- **${label}:** ${key === 'tags' ? entry.tags.join(', ') : entry[key]}`,
    ),
  ].join('\n');
}

// Acrescenta uma entrada com o próximo id. Assinatura, causa e solução são obrigatórias: sem
// elas a entrada não ajuda ninguém da próxima vez.
export function addIssue(current, { title, signature, cause, solution, tags = [], project = '', date }) {
  const missing = [
    ['título', title],
    ['assinatura (--signature)', signature],
    ['causa (--cause)', cause],
    ['solução (--solution)', solution],
  ]
    .filter(([, value]) => !String(value ?? '').trim())
    .map(([label]) => label);
  if (missing.length > 0) throw new Error(`falta: ${missing.join(', ')}`);
  const entries = parseIssues(current);
  const next = Math.max(0, ...entries.map((entry) => Number(entry.id.slice(4)))) + 1;
  const entry = {
    id: `ISS-${String(next).padStart(3, '0')}`,
    title: oneLine(title),
    date,
    project: oneLine(project),
    tags: (Array.isArray(tags) ? tags : splitTags(tags)).map(oneLine).filter(Boolean),
    signature: oneLine(signature),
    cause: oneLine(cause),
    solution: oneLine(solution),
  };
  const base = current && current.trim() ? current.replace(/\s*$/, '\n') : HEAD;
  return { entry, text: `${base}\n${formatIssue(entry)}\n` };
}

function oneLine(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}
